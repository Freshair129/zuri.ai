'use client'

// @req FR-299 — the Procurement overview below 768px: supplier and recent-receipt
//   cards, with adding a supplier on its own screen.
// @req FR-164 — the same supplier list, create and archive; the numbers are the
//   server's.
// @spec ADR-125 D4, D5, D7 — presentation only: state and writes stay in the page.
// @tested tests/e2e/fr299-mobile-procurement.spec.js

import Link from 'next/link'
import { MoreHorizontal, Plus } from 'lucide-react'
import BottomSheet from '@/components/layouts/BottomSheet'
import PhoneScreen from '@/components/phone/PhoneScreen'
import PhoneTabs from '@/components/phone/PhoneTabs'
import { Feedback, LoadFailure } from '@/components/phone/PhoneNotices'
import { PROCUREMENT_TABS } from '@/lib/module-tabs'
import { baht, procurementFailureDetail } from '@/lib/procurement-view'
import { PendingWrite, UnsureSupplier } from '../UnsureWrite'
import GrnCard from './GrnCard'
import { badge, card, fab, input, link, primary } from './phone-ui'

const PATH = '/procurement'
const FIELDS = [
  ['code', 'รหัสผู้ขาย', { placeholder: 'SUP-001', autoCapitalize: 'characters' }],
  ['name', 'ชื่อผู้ขาย', {}],
  ['contactName', 'ผู้ติดต่อ', {}],
  ['phone', 'โทรศัพท์', { type: 'tel', inputMode: 'tel' }],
  ['email', 'อีเมล', { type: 'email', inputMode: 'email' }],
  ['paymentTerms', 'เงื่อนไขชำระเงิน', { placeholder: 'เครดิต 30 วัน' }],
  ['leadTimeDays', 'Lead time (วัน)', { type: 'number', inputMode: 'numeric', min: '0' }],
]
export const PHONE_TAB_KEYS = ['dashboard', 'purchase-orders', 'receipts']

const facts = (s) => [s.code, s.phone, s.paymentTerms, (s.leadTimeDays ?? null) === null ? '' : `ส่งใน ${s.leadTimeDays} วัน`].filter(Boolean).join(' · ')

export default function SuppliersPhone({
  business, orders, suppliers, receipts, loadError, onReload, form, bind, busy, error, message, unsure, waiting,
  creating, setCreating, onCreate, onSaved, onNotSaved, selected, onSelect, actions, onAct,
}) {
  const supplier = suppliers.find((row) => row.id === selected)
  const lead = form.leadTimeDays === '' ? 0 : Number(form.leadTimeDays)
  const leadProblem = Number.isInteger(lead) && lead >= 0 ? '' : 'Lead time ต้องเป็นเลขเต็มตั้งแต่ 0 ขึ้นไป'
  const writeError = <Feedback error={unsure ? '' : error} errorTitle="บันทึกไม่สำเร็จ" onReload={onReload} detail={procurementFailureDetail} />
  const unsureBox = unsure && <UnsureSupplier onSaved={onSaved} onNotSaved={onNotSaved} />
  return (
    <div className={business ? 'pb-16' : ''}>
      <h1 className="text-[20px] font-extrabold">จัดซื้อและผู้ขาย</h1>
      <PhoneTabs path={PATH} tabs={PROCUREMENT_TABS} visible={PHONE_TAB_KEYS} />
      {!business && <p className={`${card} text-[14px] text-muted`}>เลือก Business ก่อนเพื่อดูงานจัดซื้อ</p>}
      {business && !orders && (loadError
        ? <LoadFailure status={loadError.status} deniedTitle="คุณยังไม่มีสิทธิ์ใช้จัดซื้อของธุรกิจนี้" failedTitle="โหลดข้อมูลจัดซื้อไม่สำเร็จ" onRetry={onReload} />
        : <p className="text-[14px] text-muted">กำลังโหลด…</p>)}
      {business && orders && (
        <div className="grid gap-2.5">
          {!creating && !supplier && <>{unsureBox}{writeError}</>}
          {loadError && <Feedback error={loadError.message} errorTitle="โหลดข้อมูลล่าสุดไม่สำเร็จ" onReload={onReload} />}
          {message && <p role="status" className="rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">{message}</p>}
          <Link href="/procurement/purchase-orders" className={`${card} block min-h-[44px] text-[13px]`}>
            <span className="block font-bold">ใบสั่งซื้อที่เปิดอยู่ {orders.summary.open} · รอรับ {orders.summary.awaitingDelivery} · รับบางส่วน {orders.summary.partiallyReceived}</span>
            <span className="block text-muted">มูลค่าที่ยังไม่ได้รับ ฿{baht(orders.summary.outstandingValue)}</span>
          </Link>
          <h2 className="text-[14px] font-extrabold">ผู้ขาย</h2>
          {suppliers.length === 0 && <p className={`${card} text-[14px] text-muted`}>ยังไม่มีผู้ขาย กด “เพิ่มผู้ขาย”</p>}
          <ul className="grid gap-2.5">
            {suppliers.map((row) => (
              <li key={row.id} data-testid="supplier-card" className={`${card} flex items-center gap-2`}>
                <div className="min-w-0 flex-1">
                  <p className="break-words text-[14px] font-bold">{row.name}</p>
                  <p className="break-words text-[12px] text-muted">{facts(row)}</p>
                  {row.status !== 'ACTIVE' && <span className={`${badge} bg-[var(--surface-mid)]`}>เก็บถาวร</span>}
                </div>
                <button type="button" className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl" aria-label={`ตัวเลือกผู้ขาย ${row.code}`} onClick={() => onSelect(row.id)}><MoreHorizontal size={20} aria-hidden /></button>
              </li>
            ))}
          </ul>
          {receipts.length > 0 && <>
            <h2 className="text-[14px] font-extrabold">รับของล่าสุด</h2>
            <ul className="grid gap-2.5">{receipts.map((receipt) => <GrnCard key={receipt.id} receipt={receipt} />)}</ul>
            <Link href="/procurement/receipts" className={link}>ดูใบรับสินค้าทั้งหมด</Link>
          </>}
        </div>
      )}
      {business && orders && <button type="button" className={fab} onClick={() => setCreating(true)}><Plus size={18} aria-hidden />เพิ่มผู้ขาย</button>}
      {creating && (
        <PhoneScreen
          title="ผู้ขายใหม่"
          onClose={() => setCreating(false)}
          bar={<div className="grid w-full gap-1.5">
            {waiting && <PendingWrite />}
            {unsureBox}
            {writeError}
            <button type="button" className={primary} disabled={busy || unsure || waiting || !form.code || !form.name || Boolean(leadProblem)} onClick={onCreate}>{busy ? 'กำลังบันทึก…' : 'สร้างผู้ขาย'}</button>
          </div>}
        >
          <fieldset disabled={busy} className="grid min-w-0 gap-3">
            {FIELDS.map(([name, label, props]) => (
              <label key={name} className="grid gap-1 text-[12px] font-bold">{label}<input className={input} aria-label={label} {...props} {...bind(name)} /></label>
            ))}
            {leadProblem && <p className="text-[12px] font-semibold text-[var(--status-danger)]">{leadProblem}</p>}
          </fieldset>
        </PhoneScreen>
      )}
      {supplier && (
        <BottomSheet title={supplier.name} onClose={() => onSelect(null)}>
          <div className="grid gap-2 pb-2 text-[14px]">
            <p className="break-words text-muted">{facts(supplier)}</p>
            {supplier.contactName && <p>ผู้ติดต่อ {supplier.contactName}</p>}
            {supplier.email && <p className="break-all">{supplier.email}</p>}
            <p>ใบสั่งซื้อ {supplier.purchaseOrders} ใบ</p>
            {writeError}
            {actions(supplier).map(({ action, label }) => (
              <button key={action} type="button" className="btn flex h-[48px] w-full items-center justify-center" disabled={busy} onClick={() => onAct(supplier, action)}>{label}</button>
            ))}
          </div>
        </BottomSheet>
      )}
    </div>
  )
}
