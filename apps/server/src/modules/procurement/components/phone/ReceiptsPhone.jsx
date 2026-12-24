'use client'

// @req FR-299 — the receipts tab below 768px: orders waiting for goods and past
//   receipts as cards, the shared receive form and the voucher as a screen.
// @req FR-165 — the persisted, printable GRN.
// @spec ADR-125 D4, D5, D7 — presentation only: state and the write stay in the page.
// @tested tests/e2e/fr299-mobile-procurement.spec.js

import PhoneScreen from '@/components/phone/PhoneScreen'
import { Feedback } from '@/components/phone/PhoneNotices'
import { procurementFailureDetail } from '@/lib/procurement-view'
import { receiptWriteKey, useUnsureStatuses } from '@/lib/unsure-write'
import GrnCard from './GrnCard'
import ReceiveForm from './ReceiveForm'
import { badge, card, primary } from './phone-ui'

export default function ReceiptsPhone({
  businessId, orders, registry, offset, setOffset, loading, busy, error, message, onReload,
  onPick, form, receiving, setReceiving, receipt, onShow, onHideReceipt, voucher,
}) {
  const inReceive = Boolean(receiving && form.order)
  const statuses = useUnsureStatuses(orders.map((order) => receiptWriteKey(businessId, order.id)))
  const loadFailure = <Feedback error={inReceive ? '' : error} errorTitle="ทำรายการไม่สำเร็จ" onReload={onReload} detail={procurementFailureDetail} />
  return (
    <div className="grid gap-2.5">
      {!receipt && loadFailure}
      {message && !receipt && <p role="status" className="rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">{message}</p>}
      {loading && <p className="text-[14px] text-muted">กำลังโหลด…</p>}
      <h2 className="text-[14px] font-extrabold">รอรับของ</h2>
      {!loading && orders.length === 0 && <p className={`${card} text-[14px] text-muted`}>ไม่มีใบสั่งซื้อที่รอรับของ</p>}
      <ul className="grid gap-2.5">
        {orders.map((order, index) => (
          <li key={order.id}>
            <button type="button" data-testid="receivable-card" disabled={busy} className={`${card} flex min-h-[64px] w-full items-center gap-2 text-left`} onClick={() => onPick(order.id)}>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[14px] font-bold">{order.supplier.name}</span>
                <span className="block break-all text-[12px] text-muted">{order.code}</span>
              </span>
              {statuses[index] === 'unsure'
                ? <span className={`${badge} bg-[var(--status-danger-bg)] text-[var(--status-danger)]`}>ยังไม่ทราบผล</span>
                : <span className={`${badge} bg-[var(--warning-bg)]`}>{statuses[index] === 'sending' ? 'กำลังบันทึก' : 'รับของ'}</span>}
            </button>
          </li>
        ))}
      </ul>
      <h2 className="text-[14px] font-extrabold">ประวัติใบรับสินค้า</h2>
      {!loading && registry.receipts.length === 0 && <p className={`${card} text-[14px] text-muted`}>ยังไม่มีใบรับสินค้าในหน้านี้</p>}
      <ul className="grid gap-2.5">{registry.receipts.map((row) => <GrnCard key={row.id} receipt={row} onClick={() => onShow(row.id)} />)}</ul>
      {(offset > 0 || registry.hasMore) && (
        <div className="flex gap-2">
          <button type="button" className="btn h-[48px] flex-1 justify-center" disabled={offset === 0 || loading || busy} onClick={() => setOffset((value) => Math.max(0, value - 50))}>ก่อนหน้า</button>
          <button type="button" className="btn h-[48px] flex-1 justify-center" disabled={!registry.hasMore || loading || busy} onClick={() => setOffset((value) => value + 50)}>ถัดไป</button>
        </div>
      )}
      {inReceive && <ReceiveForm {...form} code={form.order.code} busy={busy} error={error} onReload={onReload} onClose={() => setReceiving(false)} />}
      {receipt && (
        <PhoneScreen title={`ใบรับสินค้า ${receipt.code}`} onClose={onHideReceipt} bar={<button type="button" className={primary} onClick={() => window.print()}>พิมพ์ใบรับสินค้า</button>}>
          {message && <p role="status" className="mb-2.5 rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">{message}</p>}
          {voucher}
        </PhoneScreen>
      )}
    </div>
  )
}
