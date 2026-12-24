// @req FR-299 — what the phone Procurement forms may send, and what a refusal reads as.
// @req FR-164, FR-165 — a started order line is complete; a received quantity stays within what is outstanding.
// @spec ADR-125 D5, D7
// @tested tests/unit/procurement-view.test.js
import { describe, expect, it } from 'vitest'
import { orderLineProblem, orderReady, orderTotal, procurementFailureDetail, receivableLines, receiveQtyProblem } from '@/lib/procurement-view'

const line = (extra) => ({ productId: '', description: '', qty: '1', unitCost: '', ...extra })

describe('procurement order form', () => {
  it('ignores an untouched line and never assumes a cost for a named one', () => {
    expect(orderReady([line()])).toBe(false)
    expect(orderReady([line({ description: 'กล่อง' })])).toBe(false)
    expect(orderLineProblem(line({ description: 'กล่อง' }))).toBe('กรอกต้นทุนต่อหน่วย')
    expect(orderReady([line({ description: 'กล่อง', unitCost: '0' }), line()])).toBe(true)
    expect(orderLineProblem(line({ unitCost: '5' }))).toBe('เลือกสินค้าหรือกรอกชื่อรายการ')
    expect(orderLineProblem(line({ productId: 'p', qty: '1.5', unitCost: '5' }))).toContain('จำนวน')
    expect(orderLineProblem(line({ productId: 'p', unitCost: '1.005' }))).toContain('ทศนิยม')
  })

  it('adds money in satang', () => {
    expect(orderTotal([line({ description: 'a', unitCost: '1.10' }), line({ description: 'b', unitCost: '2.20' })])).toBe(3.3)
  })
})

describe('procurement receive form', () => {
  it('takes an empty quantity as not received and bounds the rest', () => {
    expect(receiveQtyProblem('', 5)).toBe('')
    expect(receiveQtyProblem('5', 5)).toBe('')
    expect(receiveQtyProblem('6', 5)).toBe('รับได้ไม่เกิน 5')
    expect(receiveQtyProblem('1.5', 5)).toContain('จำนวนเต็ม')
    expect(receiveQtyProblem('-1', 5)).toContain('จำนวนเต็ม')
  })

  it('receives only lines with something outstanding that can physically arrive', () => {
    const lines = [
      { id: 'a', outstandingQty: 1 }, { id: 'b', outstandingQty: 0 },
      { id: 'c', outstandingQty: 2, product: { stockPolicy: 'SERVICE' } },
    ]
    expect(receivableLines({ lines }).map((l) => l.id)).toEqual(['a'])
    expect(receivableLines(undefined)).toEqual([])
  })

  it('reads refusal codes in Thai', () => {
    expect(procurementFailureDetail('SUPPLIER_CODE_TAKEN')).toContain('มีอยู่แล้ว')
    expect(procurementFailureDetail('INVENTORY_LOT_REQUIRED')).toContain('Lot')
    expect(procurementFailureDetail('Failed to fetch')).toContain('อินเทอร์เน็ต')
  })
})
