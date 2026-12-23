// @req FR-299 — the pure rules of the phone two-step new order: what a line still
//   needs, what the order adds up to, how a product is added, and whether a
//   failed create may have been saved anyway.
// @req FR-166 — the same create body for the desktop form and the phone flow.
// @spec ADR-125 D5 — presentation only; the totals reuse the server's own
//   calculators and every rule stays on the server.
// @tested tests/unit/commerce-new-order.test.js

import { fromSatang, lineTotalSatang, orderTotals } from '@/modules/commerce/domain/commerce'

export const emptyLine = () => ({ productId: '', description: '', qty: '1', unitPrice: '', discount: '' })

/** A line nobody has touched and nobody asked for: the form's starting row. */
export const isBlankLine = (line) =>
  !line.manual && !line.productId && !line.description && line.unitPrice === '' && !line.discount && String(line.qty) === '1'

/** The phone hides the untouched starting row; each kept line remembers its index in the shared form. */
export function phoneLines(lines) {
  return lines.map((line, index) => ({ line, index })).filter(({ line }) => !(lines.length === 1 && isBlankLine(line)))
}

const appendLine = (lines, line) => (phoneLines(lines).length === 0 ? [line] : [...lines, line])

export function addManualLine(lines) {
  return appendLine(lines, { ...emptyLine(), manual: true })
}

/** Picking a product that is already on the order raises its quantity instead. */
export function addProductLine(lines, productId) {
  const at = lines.findIndex((line) => line.productId === productId)
  if (at === -1) return appendLine(lines, { ...emptyLine(), productId })
  return lines.map((line, i) => (i === at ? { ...line, qty: String(Math.max(0, Math.floor(Number(line.qty) || 0)) + 1) } : line))
}

/** Removing the last line returns the form to its starting row. */
export function removeLine(lines, index) {
  const next = lines.filter((_, i) => i !== index)
  return next.length ? next : [emptyLine()]
}

const MONEY = /^\d*(\.\d{0,2})?$/
const isMoney = (value) => MONEY.test(String(value)) && Number.isFinite(Number(value)) && String(value) !== '.'

/** What each field of a line must say when it cannot be sent; {} when it can. */
export function lineCorrections(line) {
  const out = {}
  if (!line.productId && !line.description.trim()) out.description = 'ใส่ชื่อรายการก่อน'
  const qty = Number(line.qty)
  if (!Number.isInteger(qty) || qty < 1) out.qty = 'จำนวนต้องเป็นเลขเต็มตั้งแต่ 1 ขึ้นไป'
  if (String(line.unitPrice).trim() === '') out.unitPrice = 'ใส่ราคาต่อหน่วยของรายการนี้ก่อน'
  else if (!isMoney(line.unitPrice)) out.unitPrice = 'ราคาต้องไม่ติดลบ และมีทศนิยมไม่เกิน 2 ตำแหน่ง'
  if (line.discount) {
    if (!isMoney(line.discount)) out.discount = 'ส่วนลดต้องไม่ติดลบ และมีทศนิยมไม่เกิน 2 ตำแหน่ง'
    else if (!out.qty && !out.unitPrice && Number(line.discount) > qty * Number(line.unitPrice)) out.discount = 'ส่วนลดมากกว่ายอดของรายการ ลดตัวเลขส่วนลดลง'
  }
  return out
}

export const orderDiscountCorrection = (value) =>
  (value && !isMoney(value) ? 'ส่วนลดต้องไม่ติดลบ และมีทศนิยมไม่เกิน 2 ตำแหน่ง' : '')

/** True when step 1 may move on: at least one line, and no line needs a correction. */
export function linesReady(lines) {
  const shown = phoneLines(lines)
  return shown.length > 0 && shown.every(({ line }) => Object.keys(lineCorrections(line)).length === 0)
}

const amount = (value) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0
}
const toRow = (line) => ({ qty: amount(line.qty) / 100, unitPriceSatang: amount(line.unitPrice), discountSatang: amount(line.discount) })

/** One line's total in baht, with the server's calculator. */
export const lineTotal = (line) => fromSatang(lineTotalSatang(toRow(line)))

/** The whole order's total in baht, with the server's calculator. */
export const draftTotal = (lines, discount) =>
  fromSatang(orderTotals(phoneLines(lines).map(({ line }) => toRow(line)), amount(discount)).total)

/** The body of POST /api/commerce/orders, the same for desktop and phone. */
export function orderPayload(businessId, form, lines) {
  return {
    businessId, origin: form.origin, ...(form.conversationId ? { conversationId: form.conversationId } : {}),
    ...(form.discount ? { discount: Number(form.discount) } : {}), ...(form.notes ? { notes: form.notes } : {}),
    lines: lines.filter((l) => l.productId || l.description).map((l) => ({
      ...(l.productId ? { productId: l.productId } : {}), ...(l.description ? { description: l.description } : {}),
      qty: Number(l.qty || 1), unitPrice: Number(l.unitPrice || 0), ...(l.discount ? { discount: Number(l.discount) } : {}),
    })),
  }
}

/** One key per draft, kept until it saves. randomUUID exists only on https and localhost. */
export const newDraftKey = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

/** A refusal (4xx) saved nothing. No answer, an unreadable one or a 5xx might have saved the order. */
export const mayHaveSaved = (error) => !(error?.status >= 400 && error.status < 500)
