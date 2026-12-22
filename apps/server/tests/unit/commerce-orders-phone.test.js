// @req FR-299 — the phone presentation of the orders console: cards, the next
//   step per card, the full-screen order, the payment sheet and the error states.
// @req FR-166, FR-163, FR-196
// @spec ADR-125 D4, D5, D6
// @tested tests/unit/commerce-orders-phone.test.js
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import OrderList from '@/modules/commerce/components/phone/OrderList'
import OrderDetail, { PaymentSheet } from '@/modules/commerce/components/phone/OrderDetail'
import { Feedback, LoadFailure } from '@/components/phone/PhoneNotices'
import { amountCorrection, customerLine, failureDetail, nextStep, ordersForCell } from '@/lib/commerce-orders-view'

globalThis.React = React

vi.mock('next/link', async () => {
  const { createElement } = await import('react')
  return { default: ({ href, children, ...rest }) => createElement('a', { href, ...rest }, children) }
})
vi.mock('next/navigation', () => ({ usePathname: () => '/commerce/orders' }))

const payment = (extra = {}) => ({ id: 'p1', code: 'PAY-20261222-001', kind: 'PAYMENT', method: 'TRANSFER', amount: 100, status: 'PENDING', bankReference: null, version: 1, ...extra })
const order = (extra = {}) => ({
  id: 'o1', code: 'ORD-20261222-001', origin: 'WALK_IN', status: 'CONFIRMED', customer: null,
  total: 305, net: 0, pending: 0, balanceDue: 305, discount: 0, paymentState: 'UNPAID',
  lines: [{ id: 'l1', description: 'คุกกี้เนย', qty: 1, unitPrice: 305, discount: 0, lineTotal: 305 }], payments: [], ...extra,
})
const html = (component, props) => renderToStaticMarkup(createElement(component, props))
const noop = () => {}
const list = (orders, extra = {}) => html(OrderList, {
  data: { orders, summary: { open: orders.length, unpaid: orders.length, pendingPayments: 0 } },
  hasBusiness: true, includeClosed: false, busy: false, notices: null,
  onToggleClosed: noop, onReload: noop, onOpen: noop, onStep: noop, onNew: noop, ...extra,
})
const detail = (value, extra = {}) => html(OrderDetail, {
  order: value, busy: false, notices: null, sheet: null, setSheet: noop, issueStock: false, setIssueStock: noop,
  onClose: noop, onAct: noop, onPay: noop, isAttested: () => false, onAttest: noop, onVerify: noop, ...extra,
})

describe('order card rules', () => {
  it('offers exactly one next step, following the order state', () => {
    expect(nextStep(order({ status: 'DRAFT' })).key).toBe('CONFIRM')
    expect(nextStep(order()).key).toBe('PAY')
    expect(nextStep(order({ balanceDue: 0 })).key).toBe('COMPLETE')
    expect(nextStep(order({ payments: [payment()] })).key).toBe('VERIFY')
    expect(nextStep(order({ status: 'COMPLETED', balanceDue: 0 }))).toBeNull()
    expect(nextStep(order({ status: 'CANCELLED' }))).toBeNull()
  })

  it('filters the loaded rows the way the summary counts them', () => {
    const rows = [
      order({ id: 'a', paymentState: 'PAID' }),
      order({ id: 'b' }),
      order({ id: 'c', status: 'COMPLETED' }),
      order({ id: 'd', paymentState: 'PAID', payments: [payment()] }),
    ]
    expect(ordersForCell(rows, 'open').map((o) => o.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(ordersForCell(rows, 'unpaid').map((o) => o.id)).toEqual(['b'])
    expect(ordersForCell(rows, 'pending').map((o) => o.id)).toEqual(['d'])
  })

  it('names a customer-less order by where it was sold', () => {
    expect(customerLine(order())).toBe('ลูกค้าหน้าร้าน')
    expect(customerLine(order({ origin: 'ONLINE' }))).toBe('ไม่ระบุลูกค้า · ออนไลน์')
    expect(customerLine(order({ origin: 'CHAT', customer: { displayName: 'คุณมะลิ' } }))).toBe('คุณมะลิ · แชท')
  })

  it('says how to correct an amount', () => {
    expect(amountCorrection('')).toContain('ใส่จำนวนเงิน')
    expect(amountCorrection('0')).toContain('มากกว่า 0')
    expect(amountCorrection('1.005')).toContain('2 ตำแหน่ง')
    expect(amountCorrection('305.50')).toBe('')
    expect(amountCorrection('.5')).toBe('')
  })

  it('never answers a failed write with a bare server code', () => {
    expect(failureDetail('PAYMENT_VERSION_CONFLICT')).toContain('อีกเครื่องหนึ่ง')
    expect(failureDetail('PAYMENT_REFERENCE_TAKEN')).toContain('อ้างอิง')
    expect(failureDetail('Failed to fetch')).toContain('อินเทอร์เน็ต')
    expect(failureDetail('SALES_ORDER_STATUS_INVALID')).toMatch(/^ระบบไม่รับรายการนี้/)
    expect(failureDetail('สต๊อกไม่พอ')).toBe('สต๊อกไม่พอ')
  })
})

describe('phone order list', () => {
  it('renders cards, filtering summary cells, folded tabs and one floating action', () => {
    const out = list([order()])
    expect(out).toContain('data-testid="order-card"')
    expect(out).not.toContain('<table')
    expect(out).toContain('ยังชำระไม่ครบ')
    expect(out).toContain('เพิ่มเติม')
    expect(out).toContain('รวมออเดอร์ที่ปิดแล้ว')
    expect(out).toContain('ออเดอร์ใหม่')
  })

  it('shows the empty state without the three zero counters', () => {
    const out = list([], { includeClosed: true })
    expect(out).toContain('ยังไม่มีออเดอร์')
    expect(out).toContain('สร้างออเดอร์แรก')
    expect(out).not.toContain('aria-label="ตัวกรอง"')
    expect(list([])).toContain('ยังไม่มีออเดอร์ที่เปิดอยู่')
  })
})

describe('phone order detail and payment', () => {
  it('puts the self-attestation and both decisions on a pending payment', () => {
    const out = detail(order({ payments: [payment()], pending: 100 }))
    expect(out).toContain('aria-label="ยืนยันตรวจการชำระ PAY-20261222-001 ด้วยตนเอง"')
    expect(out).toContain('ปฏิเสธ')
    expect(out).toContain('ตรวจแล้ว')
    // the pending check owns the only primary action
    expect(out.match(/btn-primary/g)).toHaveLength(1)
  })

  it('offers no money action on a cancelled order', () => {
    const out = detail(order({ status: 'CANCELLED' }))
    expect(out).not.toContain('รับชำระ')
    expect(out).not.toContain('aria-label="เพิ่มเติม"')
  })

  it('asks about stock at the moment of closing', () => {
    expect(detail(order({ balanceDue: 0 }))).not.toContain('ตัดสต๊อก')
    expect(detail(order({ balanceDue: 0 }), { sheet: 'close' })).toContain('ตัดสต๊อกเมื่อเสร็จสิ้น')
  })

  it('records with a filled 48px amount and says the amount on the button', () => {
    const sheet = (amount) => html(PaymentSheet, { order: order(), pay: { kind: 'PAYMENT', method: 'TRANSFER', amount, bankReference: '' }, setPay: noop, busy: false, notices: null, onRecord: noop, onClose: noop })
    expect(sheet('305')).toContain('บันทึกการชำระ ฿305.00')
    expect(sheet('305')).toContain('h-[48px]')
    expect(sheet('305')).toContain('text-[16px]')
    expect(sheet('')).toContain('ใส่จำนวนเงินก่อน')
    expect(sheet('')).toMatch(/disabled=""[^>]*>บันทึกการชำระ</)
  })
})

describe('phone error states', () => {
  it('offers a retry for a failed load and a way home without permission', () => {
    expect(html(LoadFailure, { deniedTitle: "คุณยังไม่มีสิทธิ์ดูคำสั่งซื้อของธุรกิจนี้", failedTitle: "โหลดออเดอร์ไม่สำเร็จ", status: 500, onRetry: noop })).toContain('ลองใหม่')
    const denied = html(LoadFailure, { deniedTitle: "คุณยังไม่มีสิทธิ์ดูคำสั่งซื้อของธุรกิจนี้", failedTitle: "โหลดออเดอร์ไม่สำเร็จ", status: 404, onRetry: noop })
    expect(denied).toContain('ยังไม่มีสิทธิ์')
    expect(denied).toContain('href="/overview"')
  })

  it('keeps the failed save and its correction together', () => {
    const out = html(Feedback, { error: 'PAYMENT_VERSION_CONFLICT', errorTitle: 'บันทึกการชำระไม่สำเร็จ', message: '', onReload: noop })
    expect(out).toContain('บันทึกการชำระไม่สำเร็จ')
    expect(out).toContain('โหลดข้อมูลล่าสุด')
  })
})
