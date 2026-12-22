// @req FR-299 — a failed write below 768px reads in Thai: what happened and what
//   to do, never only a server code.
// @spec ADR-125 D5 — presentation only.
// @tested tests/unit/commerce-orders-phone.test.js, tests/unit/inventory-phone.test.js

export function failureDetail(message) {
  if (/VERSION_CONFLICT/.test(message)) return 'รายการนี้ถูกแก้ไขจากอีกเครื่องหนึ่ง โหลดข้อมูลล่าสุดแล้วทำอีกครั้ง'
  if (/[\u0E00-\u0E7F]/.test(message)) return message
  if (/fetch|network|Request failed/i.test(message)) return 'ติดต่อระบบไม่ได้ ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง'
  return `ระบบไม่รับรายการนี้ โหลดข้อมูลล่าสุดแล้วลองอีกครั้ง (${message})`
}
