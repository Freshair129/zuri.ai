// @req FR-164, FR-165 — the words and pure rules both Procurement presentations
//   share: the request body of a new order, what a form may send and the Thai
//   text of a refusal. The server still decides every rule.
// @req FR-299 — money is added in whole satang: 1.10 + 2.20 is not 3.30 in binary.
// @spec ADR-066; ADR-125 D5, D7
// @tested tests/unit/procurement-view.test.js

import { failureDetail } from '@/lib/phone-failure'
import { validUnitPrice } from '@/lib/pos-checkout'
import { stockFailureDetail } from '@/modules/inventory/ui/stock-phone-view'

export const PO_STATUS_LABEL = { DRAFT: 'ร่าง', SENT: 'ส่งผู้ขายแล้ว', RECEIVED: 'รับของครบแล้ว', SHORT_CLOSED: 'ปิดแล้ว', CANCELLED: 'ยกเลิก' }
export const RECEIPT_STATE_LABEL = { NONE: 'ยังไม่รับ', PARTIAL: 'รับบางส่วน', COMPLETE: 'รับครบ' }
export const LOT_EXPIRY_CONFLICT_MESSAGE = 'Lot นี้มีวันหมดอายุเป็นวันอื่นอยู่แล้ว ยังไม่ได้บันทึกรับเข้า ตรวจเลข Lot และวันที่บนฉลาก'

export const baht = (n) => new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n ?? 0)

/** What a receipt may name: something outstanding that can physically arrive (a service never does). */
export const receivableLines = (order) => order?.lines.filter((line) => line.outstandingQty > 0 && line.product?.stockPolicy !== 'SERVICE') ?? []

const validQty = (value) => Number.isInteger(Number(value)) && Number(value) >= 1
const lineStarted = (line) => Boolean(line.productId || line.description.trim() || line.unitCost !== '')

/** A line the user has started needs a name, a whole quantity and a typed cost. */
export function orderLineProblem(line) {
  if (!lineStarted(line)) return ''
  if (!line.productId && !line.description.trim()) return 'เลือกสินค้าหรือกรอกชื่อรายการ'
  if (!validQty(line.qty)) return 'จำนวนต้องเป็นเลขเต็มตั้งแต่ 1 ขึ้นไป'
  if (!validUnitPrice(line.unitCost)) return line.unitCost === '' ? 'กรอกต้นทุนต่อหน่วย' : 'ต้นทุนต้องไม่ติดลบ และมีทศนิยมไม่เกิน 2 ตำแหน่ง'
  return ''
}

export const orderReady = (lines) => lines.some(lineStarted) && lines.every((line) => !orderLineProblem(line))

export const orderTotal = (lines) => lines.reduce((sum, line) => (
  lineStarted(line) && !orderLineProblem(line) ? sum + Number(line.qty) * Math.round(Number(line.unitCost) * 100) : sum
), 0) / 100

/** Empty is "not received"; anything else is a whole number within what is outstanding. */
export function receiveQtyProblem(value, outstanding) {
  if (value === undefined || value === '') return ''
  const qty = Number(value)
  if (!Number.isInteger(qty) || qty < 0) return 'จำนวนรับต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป'
  return qty > outstanding ? `รับได้ไม่เกิน ${outstanding}` : ''
}

export function procurementFailureDetail(message) {
  if (/SUPPLIER_CODE_TAKEN/.test(message)) return 'รหัสผู้ขายนี้มีอยู่แล้ว ใช้รหัสอื่น'
  if (/PROCUREMENT_RECEIPT_EXCEEDS_ORDERED/.test(message)) return 'จำนวนรับมากกว่าที่ค้างรับ โหลดข้อมูลล่าสุดแล้วตรวจจำนวน'
  // A counted line is refused by the ledger's own codes; say them as Inventory does.
  if (/^(INVENTORY|PRODUCT)_[A-Z_]+$/.test(message)) return stockFailureDetail(message)
  return failureDetail(message)
}
