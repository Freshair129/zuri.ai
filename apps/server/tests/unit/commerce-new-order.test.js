// @req FR-299 — the phone two-step new order: line corrections, totals, adding
//   and removing lines, and telling a refusal from an unknown outcome.
// @req FR-166 — the create body; the price is what the user typed.
// @spec ADR-125 D5
// @tested tests/unit/commerce-new-order.test.js
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import {
  addManualLine, addProductLine, draftTotal, emptyLine, lineCorrections, lineTotal, linesReady,
  mayHaveSaved, newDraftKey, orderDiscountCorrection, orderPayload, phoneLines, removeLine,
} from '@/lib/commerce-new-order'
import NewOrder from '@/modules/commerce/components/phone/NewOrder'

globalThis.React = React

const line = (extra = {}) => ({ ...emptyLine(), description: 'คุกกี้', unitPrice: '85', ...extra })

describe('phone new-order lines', () => {
  it('hides only the untouched starting row', () => {
    expect(phoneLines([emptyLine()])).toEqual([])
    expect(phoneLines(addManualLine([emptyLine()]))).toHaveLength(1)
    expect(phoneLines([line(), emptyLine()])).toHaveLength(2)
  })

  it('replaces the starting row, appends, and raises the quantity of a picked product', () => {
    let lines = addProductLine([emptyLine()], 'p1')
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ productId: 'p1', qty: '1', unitPrice: '' })
    lines = addProductLine(addProductLine(lines, 'p2'), 'p1')
    expect(lines.map((l) => [l.productId, l.qty])).toEqual([['p1', '2'], ['p2', '1']])
  })

  it('returns to the starting row when the last line goes', () => {
    expect(removeLine([line()], 0)).toEqual([emptyLine()])
    expect(removeLine([line(), line({ description: 'b' })], 0).map((l) => l.description)).toEqual(['b'])
  })

  it('asks for a price the user typed, and accepts a typed zero', () => {
    expect(lineCorrections(line({ unitPrice: '' })).unitPrice).toBe('ใส่ราคาต่อหน่วยของรายการนี้ก่อน')
    expect(lineCorrections(line({ unitPrice: '0' }))).toEqual({})
    expect(lineCorrections(line({ unitPrice: '1.234' })).unitPrice).toContain('2 ตำแหน่ง')
    expect(lineCorrections(line({ unitPrice: '-1' })).unitPrice).toBeTruthy()
    expect(lineCorrections(line({ description: '  ' })).description).toBeTruthy()
    expect(lineCorrections(line({ description: '', productId: 'p1' }))).toEqual({})
    expect(lineCorrections(line({ qty: '1.5' })).qty).toBeTruthy()
    expect(lineCorrections(line({ qty: '0' })).qty).toBeTruthy()
    expect(lineCorrections(line({ discount: '86' })).discount).toContain('มากกว่า')
    expect(orderDiscountCorrection('1.001')).toBeTruthy()
    expect(orderDiscountCorrection('')).toBe('')
  })

  it('is ready only with at least one complete line', () => {
    expect(linesReady([emptyLine()])).toBe(false)
    expect(linesReady([line()])).toBe(true)
    expect(linesReady([line(), line({ unitPrice: '' })])).toBe(false)
  })

  it('totals like the server: line discounts, then a clamped order discount', () => {
    const lines = [line({ qty: '3' }), line({ unitPrice: '50', discount: '0.10' })]
    expect(lineTotal(lines[0])).toBe(255)
    expect(draftTotal(lines, '')).toBe(304.9)
    expect(draftTotal(lines, '4.90')).toBe(300)
    expect(draftTotal(lines, '999')).toBe(0)
    expect(draftTotal([emptyLine()], '5')).toBe(0)
  })

  it('builds the same create body as the desktop form, without phone-only marks', () => {
    const form = { origin: 'WALK_IN', conversationId: '', discount: '5', notes: 'n' }
    const lines = addManualLine([emptyLine()]).map((l) => ({ ...l, description: 'x', unitPrice: '10' }))
    expect(orderPayload('b1', form, lines)).toEqual({ businessId: 'b1', origin: 'WALK_IN', discount: 5, notes: 'n', lines: [{ description: 'x', qty: 1, unitPrice: 10 }] })
  })

  it('gives every draft its own key, long enough for the create contract', () => {
    const keys = [newDraftKey(), newDraftKey()]
    expect(new Set(keys).size).toBe(2)
    for (const key of keys) expect(key.length).toBeGreaterThanOrEqual(8)
  })

  it('treats only a 4xx answer as certainly not saved', () => {
    expect(mayHaveSaved({ status: 422 })).toBe(false)
    expect(mayHaveSaved({ status: 500 })).toBe(true)
    expect(mayHaveSaved(new TypeError('Failed to fetch'))).toBe(true)
  })
})

describe('phone new-order screen', () => {
  const noop = () => {}
  const html = (props) => renderToStaticMarkup(createElement(NewOrder, {
    step: 1, onStep: noop, form: { origin: 'WALK_IN', conversationId: '', discount: '', notes: '' }, setForm: noop,
    lines: [emptyLine()], setLines: noop, products: [], conversations: [], busy: false, notices: null,
    picking: false, setPicking: noop, unsure: false, onSureNotSaved: noop, onClose: noop, onCreate: noop, ...props,
  }))

  it('step 1 shows the empty state, no scan button and no stock figure', () => {
    const out = html({ products: [{ id: 'p1', code: 'SKU-1', name: 'คุกกี้' }] })
    expect(out).toContain('ขั้น 1 จาก 2')
    expect(out).toContain('ยังไม่มีรายการ')
    expect(out).not.toContain('สแกน')
    expect(out).not.toContain('คงเหลือ')
  })

  it('says the missing price at the product card', () => {
    const out = html({ lines: addProductLine([emptyLine()], 'p1'), products: [{ id: 'p1', code: 'SKU-1', name: 'คุกกี้' }] })
    expect(out).toContain('ใส่ราคาต่อหน่วยของรายการนี้ก่อน')
    expect(out).toContain('SKU-1')
  })

  it('step 2 offers pay or draft, and neither while a save is unknown', () => {
    const out = html({ step: 2, lines: [line()] })
    expect(out).toContain('สร้างออเดอร์และรับชำระ')
    expect(out).toContain('สร้างเป็นร่างไว้ก่อน')
    const unsure = html({ step: 2, lines: [line()], unsure: true })
    expect(unsure).toContain('ยังไม่ทราบว่าออเดอร์ถูกบันทึกแล้วหรือไม่')
    expect(unsure).toMatch(/disabled=""[^>]*>สร้างออเดอร์และรับชำระ/)
  })
})
