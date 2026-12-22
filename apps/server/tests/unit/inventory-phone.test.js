// @req FR-299 — the phone presentation of the Inventory dashboard: cards, search
//   and chips, the receipt form and what it says before and after sending.
// @req FR-154, FR-155, FR-204, FR-205
// @spec ADR-125 D4, D5, D6
// @tested tests/unit/inventory-phone.test.js
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import MovementScreen, { emptyDraft } from '@/modules/inventory/components/phone/MovementScreen'
import ProductList from '@/modules/inventory/components/phone/ProductList'
import { LoadFailure } from '@/components/phone/PhoneNotices'
import { sectionNavItems } from '@/components/layouts/MobileSectionNav'
import { filterProducts, movableProducts, movementCheck, stockFailureDetail } from '@/modules/inventory/ui/stock-phone-view'

globalThis.React = React

vi.mock('next/link', async () => {
  const { createElement } = await import('react')
  return { default: ({ href, children, ...rest }) => createElement('a', { href, ...rest }, children) }
})
vi.mock('next/navigation', () => ({ usePathname: () => '/inventory' }))

const product = (extra = {}) => ({ productId: 'p1', code: 'SKU-MLK', name: 'นมสด', stockPolicy: 'TRACKED', trackingMode: 'LOT', status: 'ACTIVE', unit: 'EA', safetyStock: 10, onHand: 6, belowSafetyStock: true, ...extra })
const box = [{ unit: 'BOX12', factor: 12, status: 'ACTIVE', usage: 'ANY' }]
const noop = () => {}
const html = (component, props) => renderToStaticMarkup(createElement(component, props))
const list = (products, extra = {}) => html(ProductList, {
  summary: { products, counts: { products: products.length, belowSafetyStock: products.filter((p) => p.belowSafetyStock).length } },
  hasBusiness: true, busy: false, notices: null, canReceive: true, lookup: '', lookupResult: '',
  onLookupChange: noop, onLookup: noop, onReload: noop, onMore: noop, onReceive: noop, onCreate: noop, ...extra,
})
const screen = (draft, products = [product()], conversions = box) => html(MovementScreen, {
  draft: { ...emptyDraft(), ...draft }, setDraft: noop, products, conversions, busy: false, notices: null,
  picking: false, onPicking: noop, onSave: noop, onClose: noop,
})

describe('product list rules', () => {
  const rows = [product(), product({ productId: 'p2', code: 'SKU-FLOUR', name: null, belowSafetyStock: false })]

  it('searches code and name and narrows to the below-minimum chip', () => {
    expect(filterProducts(rows, { query: 'flour' }).map((p) => p.productId)).toEqual(['p2'])
    expect(filterProducts(rows, { query: 'นม' }).map((p) => p.productId)).toEqual(['p1'])
    expect(filterProducts(rows, { chip: 'low' }).map((p) => p.productId)).toEqual(['p1'])
  })

  it('offers only SKUs the ledger accepts for each kind', () => {
    const all = [
      product({ productId: 'ok' }),
      product({ productId: 'out', status: 'PHASE_OUT' }),
      product({ productId: 'serial', trackingMode: 'SERIAL' }),
      product({ productId: 'svc', stockPolicy: 'SERVICE', onHand: null }),
    ]
    expect(movableProducts(all, 'RECEIPT').map((p) => p.productId)).toEqual(['ok', 'serial'])
    expect(movableProducts(all, 'ISSUE').map((p) => p.productId)).toEqual(['ok', 'out', 'serial'])
    expect(movableProducts(all, 'ADJUSTMENT').map((p) => p.productId)).toEqual(['ok', 'out'])
  })

  it('renders cards with the on-hand figure, a warning only when due, and — for an uncounted SKU', () => {
    const out = list([product(), product({ productId: 'p3', code: 'SVC', stockPolicy: 'SERVICE', onHand: null, belowSafetyStock: false })])
    expect(out).toContain('ต่ำกว่าขั้นต่ำ (10)')
    expect(out).toContain('—')
    expect(out).toContain('ไม่นับสต๊อก')
    expect(out).toContain('href="/inventory/products/p1"')
    expect(out).toContain('รับเข้า')
    expect(out).not.toContain('<table')
  })

  it('keeps one tab row and folds the rest, with no floating chips', () => {
    const out = list(rows)
    for (const label of ['ภาพรวม', 'สถานที่เก็บ', 'ตรวจนับสต็อก', 'เพิ่มเติม']) expect(out).toContain(label)
    expect(out).not.toContain('ใบสั่งงาน')
    expect(sectionNavItems('/inventory').every((item) => item.path !== '/inventory')).toBe(true)
  })

  it('shows an empty state with one starting action and no floating button', () => {
    const out = list([], { canReceive: false })
    expect(out).toContain('ยังไม่มีสินค้า')
    expect(out).toContain('สร้างสินค้าแรก')
    expect(out).not.toContain('ทั้งหมด 0')
  })
})

describe('movement rules', () => {
  const check = (extra) => movementCheck({ product: product(), kind: 'RECEIPT', quantity: '2', unit: 'EA', conversions: box, lotCode: 'LOT-1', ...extra })

  it('converts the unit and signs the change', () => {
    expect(check({ unit: 'BOX12' })).toMatchObject({ problems: {}, base: 24, delta: 24 })
    expect(check({ kind: 'ISSUE' }).delta).toBe(-2)
    expect(check({ kind: 'ADJUSTMENT', quantity: '-3' }).delta).toBe(-3)
  })

  it('says how to correct each field', () => {
    expect(check({ quantity: '' }).problems.quantity).toBe('ใส่จำนวนก่อน')
    expect(check({ quantity: '1.5' }).problems.quantity).toContain('เลขเต็ม')
    expect(check({ quantity: '0' }).problems.quantity).toContain('มากกว่า 0')
    expect(check({ kind: 'ADJUSTMENT', quantity: '0' }).problems.quantity).toContain('ไม่เป็น 0')
    expect(check({ lotCode: '' }).problems.lotCode).toContain('Lot')
    expect(check({ lotCode: 'มี ช่องว่าง' }).problems.lotCode).toContain('ตัวอักษรอังกฤษ')
    expect(check({ kind: 'ISSUE', lotCode: '' }).problems).toEqual({})
  })

  it('wants one distinct serial per unit', () => {
    const serial = { product: product({ trackingMode: 'SERIAL' }), lotCode: '' }
    expect(check({ ...serial, serialText: 'A' }).problems.serials).toContain('ให้ครบ 2 ตัว')
    expect(check({ ...serial, serialText: 'A, A' }).problems.serials).toContain('ซ้ำ')
    expect(check({ ...serial, serialText: 'A B' }).problems).toEqual({})
  })

  it('reads refusals in Thai', () => {
    expect(stockFailureDetail('INVENTORY_INSUFFICIENT_STOCK', 409)).toContain('สต๊อกไม่พอ')
    expect(stockFailureDetail('Business not found', 404)).toContain('ไม่มีสิทธิ์')
    expect(stockFailureDetail('Failed to fetch')).toContain('ข้อมูลที่กรอกยังอยู่')
  })
})

describe('receipt screen', () => {
  it('shows before → after, the unit choice and a button that names the base quantity', () => {
    const out = screen({ productId: 'p1', quantity: '2', unit: 'BOX12', lotCode: 'LOT-1' })
    expect(out).toContain('คงเหลือ 6 → 30')
    expect(out).toContain('บันทึกรับเข้า 24')
    expect(out).toContain('h-[48px]')
    expect(out).toContain('text-[16px]')
  })

  it('does not paint a shortfall as a good result', () => {
    const out = html(MovementScreen, {
      draft: { ...emptyDraft('ISSUE'), productId: 'p1', quantity: '100' }, setDraft: noop, products: [product()], conversions: box,
      busy: false, notices: null, picking: false, onPicking: noop, onSave: noop, onClose: noop,
    })
    expect(out).toContain('(ไม่พอ)')
    expect(out).toContain('status-danger-bg')
  })

  it('asks for a lot and its expiry only where the SKU takes a lot, on a receipt', () => {
    expect(screen({ productId: 'p1' })).toContain('movement-lot')
    expect(screen({ productId: 'p1' })).toContain('movement-expiry')
    expect(screen({ productId: 'p1' })).toContain('จะไม่รับเข้า')
    expect(screen({ kind: 'ISSUE', productId: 'p1' })).not.toContain('movement-expiry')
    const counted = screen({ productId: 'p1' }, [product({ trackingMode: 'NONE' })])
    expect(counted).not.toContain('movement-lot')
    expect(counted).not.toContain('movement-expiry')
  })

  it('needs a lot code for a date, and reads the expiry refusals in Thai', () => {
    const serial = movementCheck({ product: product({ trackingMode: 'SERIAL' }), kind: 'RECEIPT', quantity: '1', unit: 'EA', serialText: 'A', expiresAt: '2027-01-05' })
    expect(serial.problems.lotCode).toContain('ใส่เลข Lot ก่อน')
    expect(stockFailureDetail('PRODUCT_LOT_EXPIRY_CONFLICT', 409)).toContain('ยังไม่ได้บันทึกรับเข้า')
    expect(stockFailureDetail('expiresAt: expiresAt is accepted only on a RECEIPT that names a lotCode', 400)).toContain('วันหมดอายุ')
  })

  it('puts the correction under the field once a save was attempted', () => {
    expect(screen({ productId: 'p1' })).not.toContain('ใส่จำนวนก่อน')
    expect(screen({ productId: 'p1', attempted: true })).toContain('ใส่จำนวนก่อน')
  })

  it('starts with the SKU picker when nothing is chosen', () => {
    const out = screen({})
    expect(out).toContain('เลือกสินค้า')
    expect(out).not.toContain('บันทึกรับเข้า')
  })
})

describe('load failure copy', () => {
  it('names the stock permission refusal', () => {
    const out = html(LoadFailure, { status: 404, deniedTitle: 'คุณยังไม่มีสิทธิ์ดูสินค้าคงคลังของธุรกิจนี้', failedTitle: 'x', onRetry: noop })
    expect(out).toContain('ดูสินค้าคงคลัง')
    expect(out).toContain('href="/overview"')
  })
})
