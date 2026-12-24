// @req FR-299 — one goods receipt as a card.
// @req FR-165 — the persisted receipt registry.
// @spec ADR-125 D4
// @tested tests/e2e/fr299-mobile-procurement.spec.js

import { card } from './phone-ui'

const day = (value) => new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit' }).format(new Date(value))

export default function GrnCard({ receipt, onClick }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block break-all text-[14px] font-bold">{receipt.code}</span>
        <span className="block break-words text-[12px] text-muted">{receipt.purchaseOrder.code} · {receipt.purchaseOrder.supplier.name}{receipt.supplierReference ? ` · ${receipt.supplierReference}` : ''}</span>
      </span>
      <span className="shrink-0 text-[12px] text-muted">{day(receipt.receivedAt)}</span>
    </>
  )
  const shape = `${card} flex min-h-[64px] w-full items-center gap-2 text-left`
  return (
    <li data-testid="grn-card">
      {onClick ? <button type="button" className={shape} onClick={onClick}>{body}</button> : <div className={shape}>{body}</div>}
    </li>
  )
}
