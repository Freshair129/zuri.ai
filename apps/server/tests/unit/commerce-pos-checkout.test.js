// @req FR-183 — the one checkout body and the one "may this be sent" rule both
//   POS presentations use.
// @req FR-299 — the phone quick-cash amounts.
// @spec ADR-125 D7; ADR-126
// @tested tests/unit/commerce-pos-checkout.test.js
import { describe, expect, it } from 'vitest'
import { changeSatang, checkoutBlocked, checkoutPayload, discountTooBig, quickCashAmounts, totalOf, validUnitPrice } from '@/lib/pos-checkout'

const line = { productId: 'p1', description: '', qty: '2', unitPrice: '45', discount: '' }
const sale = { busy: false, lines: [line], branchId: 'b', warehouseLocationId: 'w', paymentMethod: 'CASH', receivedAmount: '100' }

describe('POS checkout rules', () => {
  it('offers round amounts above the total, at most three', () => {
    expect(quickCashAmounts(135)).toEqual([140, 200, 500])
    expect(quickCashAmounts(100)).toEqual([500, 1000])
    expect(quickCashAmounts(99.5)).toEqual([100, 500, 1000])
    expect(quickCashAmounts(0)).toEqual([])
  })

  it('refuses an unpriced line, short cash, or a missing place', () => {
    expect(checkoutBlocked(sale)).toBe(false)
    expect(checkoutBlocked({ ...sale, busy: true })).toBe(true)
    expect(checkoutBlocked({ ...sale, lines: [] })).toBe(true)
    expect(checkoutBlocked({ ...sale, branchId: '' })).toBe(true)
    expect(checkoutBlocked({ ...sale, warehouseLocationId: '' })).toBe(true)
    expect(checkoutBlocked({ ...sale, lines: [line, { ...line, unitPrice: '' }] })).toBe(true)
    expect(checkoutBlocked({ ...sale, receivedAmount: '89' })).toBe(true)
    expect(checkoutBlocked({ ...sale, paymentMethod: 'TRANSFER', receivedAmount: '' })).toBe(false)
    expect(validUnitPrice('1.234')).toBe(false)
    expect(totalOf([{ ...line, discount: '5' }])).toBe(85)
  })

  it('adds money in whole satang, so exact cash is exact', () => {
    const lines = [{ ...line, qty: '1', unitPrice: '1.10' }, { ...line, qty: '1', unitPrice: '2.20' }]
    expect(totalOf(lines)).toBe(3.3)
    expect(checkoutBlocked({ ...sale, lines, receivedAmount: '3.30' })).toBe(false)
    expect(checkoutBlocked({ ...sale, lines, receivedAmount: '3.29' })).toBe(true)
    expect(changeSatang(lines, '3.30')).toBe(0)
    expect(changeSatang(lines, '5')).toBe(170)
    expect(discountTooBig({ ...line, qty: '3', unitPrice: '0.70', discount: '2.10' })).toBe(false)
    expect(discountTooBig({ ...line, qty: '3', unitPrice: '0.70', discount: '2.11' })).toBe(true)
  })

  it('sends typed prices, and the order total for a non-cash method', () => {
    const fields = { businessId: 'B', branchId: 'b', warehouseLocationId: 'w', terminalLabel: ' ', lines: [{ ...line, discount: '5' }], receivedAmount: '100', bankReference: ' REF ', note: '' }
    expect(checkoutPayload({ ...fields, paymentMethod: 'CASH' })).toEqual({
      businessId: 'B', branchId: 'b', warehouseLocationId: 'w',
      lines: [{ productId: 'p1', qty: 2, unitPrice: 45, discount: 5 }],
      payment: { method: 'CASH', receivedAmount: 100, bankReference: 'REF' },
    })
    expect(checkoutPayload({ ...fields, paymentMethod: 'QR' }).payment).toEqual({ method: 'QR', amount: 85, receivedAmount: 85, bankReference: 'REF' })
  })
})
