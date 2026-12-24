'use client'

// @req FR-183 — a checkout whose answer never arrived may have been saved, and
//   checkout takes no idempotency key. Both POS presentations say so, send the
//   cashier to the order list and offer the two truthful ways out.
// @req FR-299 — the same block survives a rotation between phone and desktop.
// @spec ADR-125 D7
// @tested tests/e2e/fr299-mobile-pos.spec.js

export default function UnsureSale({ onSaved, onNotSaved }) {
  return (
    <div role="alert" className="text-[12px]">
      <p className="font-semibold text-[var(--status-danger)]">ยังไม่ทราบว่าการขายถูกบันทึกแล้วหรือไม่ ดูรายการคำสั่งซื้อ (เปิด “รวมออเดอร์ที่ปิดแล้ว”) ก่อน ตะกร้ายังอยู่</p>
      <div className="mt-1.5 grid gap-1.5">
        <a href="/commerce/orders" target="_blank" rel="noopener" className="btn flex min-h-[44px] items-center justify-center">ดูรายการคำสั่งซื้อ</a>
        <button type="button" className="btn min-h-[44px] w-full justify-center" onClick={onSaved}>การขายถูกบันทึกแล้ว ล้างตะกร้า</button>
        <button type="button" className="btn min-h-[44px] w-full justify-center" onClick={onNotSaved}>ตรวจแล้วไม่มีการขายนี้ ให้บันทึกอีกครั้ง</button>
      </div>
    </div>
  )
}
