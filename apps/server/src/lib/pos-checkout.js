// @req FR-183 — the POS checkout body, totals and "may this be sent" rule, shared
//   by the desktop console and the phone steps so the two cannot drift. The
//   server still decides every rule.
// @req FR-299 — the quick cash amounts of the phone payment step.
// @req FR-300 — the on-screen cash keypad of the tablet payment panel.
// @spec ADR-065; ADR-125 D7, D8
// @tested tests/unit/commerce-pos-checkout.test.js

// Money is added and compared in whole satang: 1.10 + 2.20 is not 3.30 in binary.
const satang = (value) => Math.round((Number(value) || 0) * 100)
const grossSatang = (line) => Math.round((Number(line.qty) || 0) * satang(line.unitPrice))
const lineSatang = (line) => Math.max(0, grossSatang(line) - satang(line.discount))
const totalSatang = (lines) => lines.reduce((sum, line) => sum + lineSatang(line), 0)

export const lineTotal = (line) => lineSatang(line) / 100
export const totalOf = (lines) => totalSatang(lines) / 100
export const discountTooBig = (line) => satang(line.discount) > grossSatang(line)
/** Cash received minus the total, in satang; negative means short. */
export const changeSatang = (lines, receivedAmount) => satang(receivedAmount) - totalSatang(lines)

export const validUnitPrice = (value) => {
  const text = String(value ?? '').trim()
  const amount = Number(text)
  return text !== '' && Number.isFinite(amount) && amount >= 0 && Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-9
}

export function checkoutBlocked({ busy, lines, branchId, warehouseLocationId, paymentMethod, receivedAmount }) {
  return busy || lines.length === 0 || !branchId || !warehouseLocationId || totalSatang(lines) <= 0
    || lines.some((line) => !validUnitPrice(line.unitPrice))
    || (paymentMethod === 'CASH' && changeSatang(lines, receivedAmount) < 0)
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

/** The next cash amount after one keypad key: digits, '.' or 'back'. */
export function keypadInput(value, key) {
  const text = String(value ?? '')
  if (key === 'back') return text.slice(0, -1)
  if (key === '.') return text.includes('.') ? text : `${text || '0'}.`
  const next = text === '0' ? key : `${text}${key}`
  return isCashEntry(next) ? next : text
}

/** What the cash field accepts while it is being typed. */
export const isCashEntry = (text) => /^\d{0,9}(\.\d{0,2})?$/.test(text)

/** Round amounts above the total; "exact" is offered separately. */
export function quickCashAmounts(total) {
  if (!(total > 0)) return []
  const rounded = [10, 100, 500, 1000].map((step) => Math.ceil(total / step) * step)
  return [...new Set(rounded)].filter((amount) => amount > total).slice(0, 3)
}
