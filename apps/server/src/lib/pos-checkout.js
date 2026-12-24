// @req FR-183 — the POS checkout body, totals and "may this be sent" rule, shared
//   by the desktop console and the phone steps so the two cannot drift. The
//   server still decides every rule.
// @req FR-299 — the quick cash amounts of the phone payment step.
// @spec ADR-065; ADR-125 D7
// @tested tests/unit/commerce-pos-checkout.test.js

export const lineTotal = (line) => Math.max(0, (Number(line.qty) || 0) * (Number(line.unitPrice) || 0) - (Number(line.discount) || 0))
export const totalOf = (lines) => lines.reduce((sum, line) => sum + lineTotal(line), 0)

export const validUnitPrice = (value) => {
  const text = String(value ?? '').trim()
  const amount = Number(text)
  return text !== '' && Number.isFinite(amount) && amount >= 0 && Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-9
}

export function checkoutBlocked({ busy, lines, branchId, warehouseLocationId, paymentMethod, receivedAmount }) {
  const total = totalOf(lines)
  return busy || lines.length === 0 || !branchId || !warehouseLocationId || total <= 0
    || lines.some((line) => !validUnitPrice(line.unitPrice))
    || (paymentMethod === 'CASH' && Number(receivedAmount) < total)
}

/** The body of POST /api/commerce/pos/checkout. */
export function checkoutPayload({ businessId, branchId, warehouseLocationId, terminalLabel, lines, paymentMethod, receivedAmount, bankReference, note }) {
  const amount = totalOf(lines)
  return {
    businessId, branchId, warehouseLocationId, ...(terminalLabel.trim() ? { terminalLabel: terminalLabel.trim() } : {}),
    lines: lines.map((line) => ({ ...(line.productId ? { productId: line.productId } : {}), ...(line.description.trim() ? { description: line.description.trim() } : {}), qty: Number(line.qty), unitPrice: Number(line.unitPrice), ...(line.discount ? { discount: Number(line.discount) } : {}) })),
    payment: { method: paymentMethod, ...(paymentMethod === 'CASH' ? { receivedAmount: Number(receivedAmount) } : { amount, receivedAmount: amount }), ...(bankReference.trim() ? { bankReference: bankReference.trim() } : {}), ...(note.trim() ? { note: note.trim() } : {}) },
  }
}

/** Round amounts above the total; "exact" is offered separately. */
export function quickCashAmounts(total) {
  if (!(total > 0)) return []
  const rounded = [10, 100, 500, 1000].map((step) => Math.ceil(total / step) * step)
  return [...new Set(rounded)].filter((amount) => amount > total).slice(0, 3)
}
