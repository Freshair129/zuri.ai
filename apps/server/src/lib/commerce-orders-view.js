// @req FR-166, FR-163 — the Thai labels of the orders console, shared by the
//   desktop table and the phone cards so the two presentations cannot drift.
// @req FR-299 — the pure presentation rules of the phone cards: which one next
//   step a card offers, which rows a summary cell shows, and how a refusal reads.
// @spec ADR-125 D4, D5 — presentation only; every rule stays on the server.
// @tested tests/unit/commerce-orders-phone.test.js

export const STATUS_LABEL = { DRAFT: 'ร่าง', CONFIRMED: 'ยืนยันแล้ว', COMPLETED: 'เสร็จสิ้น', CANCELLED: 'ยกเลิก' }
export const ORIGIN_LABEL = { CHAT: 'แชท', WALK_IN: 'หน้าร้าน', ONLINE: 'ออนไลน์' }
export const PAY_STATE_LABEL = { UNPAID: 'ยังไม่ชำระ', PARTIAL: 'ชำระบางส่วน', PAID: 'ชำระครบ', OVERPAID: 'ชำระเกิน', REFUNDED: 'คืนเงินแล้ว' }
export const PAY_STATUS_LABEL = { PENDING: 'รอตรวจ', VERIFIED: 'ตรวจแล้ว', REJECTED: 'ปฏิเสธ' }
export const KIND_LABEL = { PAYMENT: 'ชำระ', REFUND: 'คืนเงิน' }
export const METHOD_LABEL = { TRANSFER: 'โอน', CASH: 'เงินสด', QR: 'QR', CARD: 'บัตร', OTHER: 'อื่น ๆ' }
export const baht = (n) => new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n ?? 0)
export const isOpenOrder = (status) => status === 'DRAFT' || status === 'CONFIRMED'
export const hasPendingPayment = (order) => order.payments.some((p) => p.status === 'PENDING')

export function customerLine(order) {
  const origin = ORIGIN_LABEL[order.origin] || order.origin
  const name = order.customer?.displayName
  if (name) return `${name} · ${origin}`
  return order.origin === 'WALK_IN' ? 'ลูกค้าหน้าร้าน' : `ไม่ระบุลูกค้า · ${origin}`
}

/** The single next step an order offers on its card, or null. */
export function nextStep(order) {
  if (hasPendingPayment(order)) return { key: 'VERIFY', label: 'ตรวจการชำระ' }
  if (order.status === 'DRAFT') return { key: 'CONFIRM', label: 'ยืนยัน' }
  if (order.status !== 'CONFIRMED') return null
  return order.balanceDue > 0 ? { key: 'PAY', label: 'รับชำระ' } : { key: 'COMPLETE', label: 'ปิดออเดอร์' }
}

/** The summary cells filter the already loaded rows; `unpaid` matches the server's count. */
export function ordersForCell(orders, cell) {
  if (cell === 'unpaid') return orders.filter((o) => isOpenOrder(o.status) && o.paymentState !== 'PAID' && o.paymentState !== 'OVERPAID')
  if (cell === 'pending') return orders.filter(hasPendingPayment)
  return orders
}

/** What the amount field must say when it cannot be sent, or '' when it can. */
export function amountCorrection(value) {
  const text = String(value ?? '').trim()
  if (!text) return 'ใส่จำนวนเงินก่อน'
  if (!(Number(text) > 0)) return 'จำนวนเงินต้องมากกว่า 0'
  if (!/^\d*(\.\d{0,2})?$/.test(text)) return 'ใส่ทศนิยมได้ไม่เกิน 2 ตำแหน่ง'
  return ''
}

/** A failed write in Thai: what happened and what to do, never only a server code. */
export function failureDetail(message) {
  if (/VERSION_CONFLICT/.test(message)) return 'รายการนี้ถูกแก้ไขจากอีกเครื่องหนึ่ง โหลดข้อมูลล่าสุดแล้วทำอีกครั้ง'
  if (message === 'PAYMENT_REFERENCE_TAKEN') return 'เลขอ้างอิงธนาคารนี้ถูกใช้แล้ว ตรวจเลขบนสลิปอีกครั้ง'
  if (/[\u0E00-\u0E7F]/.test(message)) return message
  if (/fetch|network|Request failed/i.test(message)) return 'ติดต่อระบบไม่ได้ ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง'
  return `ระบบไม่รับรายการนี้ โหลดข้อมูลล่าสุดแล้วลองอีกครั้ง (${message})`
}
