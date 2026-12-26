// @req FR-307 — the place-first rows of the Warehouse console, the unlocated
// remainder, the move checks and the opened slot.
// @spec ADR-129; BR-026
// @tested tests/unit/warehouse-console.test.js
import { describe, expect, it } from 'vitest'
import { DOMAINS } from '@/config/domains'
import { buildWarehouseView, matchPlaces, moveCheck, transferErrorText } from '@/modules/inventory/ui/warehouse-view'

const locations = [
  { id: 'a', code: 'FG-01', name: 'สินค้าสำเร็จรูป', type: 'TH_FINISHED_GOODS', isVirtual: false, status: 'ACTIVE' },
  { id: 'b', code: 'QC-01', name: 'กักกัน', type: 'TH_QUARANTINE_SCRAP', isVirtual: false, status: 'ACTIVE' },
  { id: 'c', code: 'OLD-01', name: 'เลิกใช้', type: 'TH_CENTRAL_RAW', isVirtual: false, status: 'ARCHIVED' },
]
const products = [
  { productId: 'p1', code: 'TUM-BLK', name: 'แก้วดำ', stockPolicy: 'TRACKED', trackingMode: 'NONE', unit: 'ชิ้น', onHand: 30 },
  { productId: 'p2', code: 'PEN', name: 'ปากกา', stockPolicy: 'TRACKED', trackingMode: 'SERIAL', unit: 'ด้าม', onHand: 5 },
  { productId: 'p3', code: 'SVC', name: 'ค่าสกรีน', stockPolicy: 'SERVICE', trackingMode: 'NONE', onHand: null },
]
const located = [
  { productId: 'p1', unlocated: 4, located: [{ locationId: 'a', onHand: 26 }, { locationId: 'b', onHand: 0 }] },
]

describe('buildWarehouseView', () => {
  const view = buildWarehouseView({ locations, products, located })

  it('lists every active location, including an empty one, and hides an empty archived one', () => {
    expect(view.places.map((p) => [p.code, p.onHand, p.skuCount])).toEqual([['FG-01', 26, 1], ['QC-01', 0, 0]])
  })

  it('keeps stock that names no location as its own entry, from Business-wide on-hand', () => {
    // p2 has no located movement at all: all of it is unlocated.
    expect(view.unlocated.items.map((i) => [i.code, i.onHand])).toEqual([['PEN', 5], ['TUM-BLK', 4]])
    expect(view.unlocated.onHand).toBe(9)
    expect(view.locatedOnHand).toBe(26)
  })

  it('still shows an archived location that holds stock', () => {
    const rows = buildWarehouseView({ locations, products, located: [{ productId: 'p1', located: [{ locationId: 'c', onHand: 2 }] }] })
    expect(rows.places.map((p) => p.code)).toContain('OLD-01')
  })

  it('searches by place or by the goods in it', () => {
    expect(matchPlaces(view.places, 'qc').map((p) => p.code)).toEqual(['QC-01'])
    expect(matchPlaces(view.places, 'แก้ว').map((p) => p.code)).toEqual(['FG-01'])
    expect(matchPlaces(view.places, '  ')).toHaveLength(2)
  })
})

describe('moveCheck', () => {
  const item = { productId: 'p1', onHand: 26, trackingMode: 'NONE' }
  const draft = { item, sourceId: 'a', targetId: 'b', quantity: '10' }

  it('builds the transfer body when the draft is complete', () => {
    expect(moveCheck(draft)).toEqual({ problems: {}, body: { productId: 'p1', sourceLocationId: 'a', targetLocationId: 'b', quantity: 10 } })
  })

  it.each([
    [{ quantity: '' }, 'quantity'],
    [{ quantity: '1.5' }, 'quantity'],
    [{ quantity: '0' }, 'quantity'],
    [{ quantity: '27' }, 'quantity'],
    [{ targetId: '' }, 'targetId'],
    [{ targetId: 'a' }, 'targetId'],
    [{ item: null }, 'item'],
  ])('refuses %j', (change, field) => {
    const result = moveCheck({ ...draft, ...change })
    expect(result.problems[field]).toBeTruthy()
    expect(result.body).toBeNull()
  })

  it('asks a SERIAL SKU for exactly one serial per unit', () => {
    const serial = { ...draft, item: { ...item, trackingMode: 'SERIAL' }, quantity: '2' }
    expect(moveCheck({ ...serial, serialText: 'S1' }).problems.serials).toBeTruthy()
    expect(moveCheck({ ...serial, serialText: 'S1 S1' }).problems.serials).toBeTruthy()
    expect(moveCheck({ ...serial, serialText: 'S1, S2' }).body.serialNos).toEqual(['S1', 'S2'])
  })

  it('names a lot only when one is typed', () => {
    const lot = { ...draft, item: { ...item, trackingMode: 'LOT' } }
    expect(moveCheck(lot).body).not.toHaveProperty('lotCode')
    expect(moveCheck({ ...lot, lotCode: ' LOT-1 ' }).body.lotCode).toBe('LOT-1')
  })
})

describe('transferErrorText', () => {
  it('says in Thai why a move was refused', () => {
    expect(transferErrorText('Business not found', 404)).toContain('สิทธิ์')
    expect(transferErrorText('INVENTORY_INSUFFICIENT_STOCK', 409)).toContain('ไม่พอ')
    expect(transferErrorText('INVENTORY_LOCATION_INSUFFICIENT_STOCK', 409)).toContain('จุดต้นทางมีของไม่พอ')
    expect(transferErrorText('SOMETHING_ELSE', 409)).toContain('SOMETHING_ELSE')
  })
})

describe('the warehouse slot', () => {
  it('is open, still gated by physicalStock, and roots at /warehouse', () => {
    const slot = DOMAINS.find((d) => d.key === 'warehouse')
    expect(slot.soon).toBeFalsy()
    expect(slot.capability).toBe('physicalStock')
    expect(slot.sub[0].path).toBe('/warehouse')
  })
})
