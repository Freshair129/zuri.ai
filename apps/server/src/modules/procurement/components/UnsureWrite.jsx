'use client'

// @req FR-299 — what a user sees when a Procurement write got no answer: check
//   first, then one of the two truthful ways out.
// @req FR-164, FR-165 — these writes take no idempotency key.
// @spec ADR-125 D7
// @tested tests/e2e/fr299-mobile-procurement.spec.js

export default function UnsureWrite({ hint, href, linkLabel, savedLabel, notSavedLabel, onSaved, onNotSaved }) {
  return (
    <div role="alert" className="w-full text-[12px]">
      <p className="font-semibold text-[var(--status-danger)]">ยังไม่ทราบว่าบันทึกแล้วหรือไม่ {hint}</p>
      <div className="mt-1.5 grid gap-1.5 md:flex md:flex-wrap">
        <a href={href} target="_blank" rel="noopener" className="btn flex min-h-[44px] items-center justify-center">{linkLabel}</a>
        <button type="button" className="btn min-h-[44px] justify-center" onClick={onSaved}>{savedLabel}</button>
        <button type="button" className="btn min-h-[44px] justify-center" onClick={onNotSaved}>{notSavedLabel}</button>
      </div>
    </div>
  )
}

/** An earlier send of the same thing has not answered yet (another page or tab). */
export function PendingWrite() {
  return <p role="status" className="w-full text-[12px] font-semibold">กำลังบันทึกรายการก่อนหน้าอยู่ รอผล แล้วตรวจรายการก่อนบันทึกใหม่</p>
}

export function UnsureSupplier(props) {
  return <UnsureWrite {...props} hint="ดูรายชื่อผู้ขายก่อน" href="/procurement" linkLabel="ดูรายชื่อผู้ขาย" savedLabel="บันทึกแล้ว ล้างฟอร์ม" notSavedLabel="ตรวจแล้วไม่มีผู้ขายนี้ ให้บันทึกอีกครั้ง" />
}

export function UnsureOrder(props) {
  return <UnsureWrite {...props} hint="ดูรายการใบสั่งซื้อก่อน" href="/procurement/purchase-orders" linkLabel="ดูรายการใบสั่งซื้อ" savedLabel="บันทึกแล้ว ล้างฟอร์ม" notSavedLabel="ตรวจแล้วไม่มีใบสั่งซื้อนี้ ให้บันทึกอีกครั้ง" />
}

export function UnsureReceipt({ code, ...props }) {
  return <UnsureWrite {...props} hint={`ดูใบรับสินค้าของ${code ? ` ${code}` : 'ใบสั่งซื้อนี้'} ก่อน`} href="/procurement/receipts" linkLabel="ดูใบรับสินค้า" savedLabel="บันทึกแล้ว ล้างฟอร์ม" notSavedLabel="ตรวจแล้วไม่มีใบรับนี้ ให้บันทึกอีกครั้ง" />
}
