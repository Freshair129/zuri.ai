// @req FR-166 — order refusals read as Thai guidance, not as server codes.
// @tested tests/unit/demo-walkthrough-findings.test.js
const REFUSAL_MESSAGES = Object.freeze({
  COMMERCE_SETTLEMENT_NOT_VERIFIED: 'ยังปิดออเดอร์ไม่ได้ ยอดชำระที่ตรวจแล้วยังไม่ครบ ให้บันทึกการชำระแล้วกด “ตรวจแล้ว” ก่อน',
  COMMERCE_STOCK_SHORTAGE: 'สต๊อกไม่พอสำหรับออเดอร์นี้ ให้รับสินค้าเข้าคลังก่อน หรือปิดตัวเลือกตัดสต๊อก',
  COMMERCE_STOCK_ISSUE_REQUIRES_INVENTORY_AUTHORITY: 'บัญชีนี้ไม่มีสิทธิ์คลังสินค้า จึงตัดสต๊อกไม่ได้',
  COMMERCE_SERIAL_LINE_UNSUPPORTED: 'สินค้าที่นับตามเลข Serial ยังตัดสต๊อกจากออเดอร์ไม่ได้',
})

export function commerceRefusalMessage(code) {
  return REFUSAL_MESSAGES[code] ?? null
}
