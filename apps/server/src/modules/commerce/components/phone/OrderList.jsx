'use client'

// @req FR-299 — below 768px the order list is cards: a compact summary row that
//   filters them, one next step per card and one floating primary action.
// @req FR-166 — the same orders, totals and actions as the desktop table.
// @spec ADR-125 D4, D5 — presentation only.
// @tested tests/unit/commerce-orders-phone.test.js, tests/e2e/fr299-mobile-orders.spec.js

import { useState } from 'react'
import Link from 'next/link'
import { ListFilter, Plus, RefreshCw, ShoppingCart } from 'lucide-react'
import { sectionNavItems } from '@/components/layouts/MobileSectionNav'
import { COMMERCE_TABS } from '@/lib/module-tabs'
import { PAY_STATE_LABEL, STATUS_LABEL, baht, customerLine, nextStep, ordersForCell } from '@/lib/commerce-orders-view'

const PATH = '/commerce/orders'

export const PAY_STATE_TONE = {
  UNPAID: 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]',
  PARTIAL: 'bg-[var(--warning-bg)] text-[var(--text)]',
  PAID: 'bg-[var(--status-success-bg)] text-[var(--status-success)]',
  OVERPAID: 'bg-[var(--warning-bg)] text-[var(--text)]',
  REFUNDED: 'bg-[var(--surface-mid)] text-muted',
}
export const pill = 'inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11.5px] font-bold'

/** The Commerce tabs, with the sidebar-only destinations folded into "เพิ่มเติม". */
function OrderTabs() {
  const [open, setOpen] = useState(false)
  const extra = sectionNavItems(PATH)
  const tab = 'flex h-[44px] shrink-0 items-center whitespace-nowrap border-b-[3px] px-1 text-[13px]'
  return (
    <div className="mb-3">
      <nav aria-label="Views" className="flex justify-between border-b border-[var(--border)]">
        {COMMERCE_TABS.map((item) => {
          const active = item.path === PATH
          return (
            <Link key={item.key} href={item.path} aria-current={active ? 'page' : undefined} className={`${tab} ${active ? 'border-[var(--brand)] font-extrabold text-[var(--text)]' : 'border-transparent font-semibold text-muted'}`}>
              {item.label}
            </Link>
          )
        })}
        {extra.length > 0 && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`${tab} border-transparent font-semibold text-muted`}>เพิ่มเติม</button>
        )}
      </nav>
      {open && (
        <div className="mt-1.5 flex flex-wrap justify-end gap-1.5">
          {extra.map((item) => <Link key={item.path} href={item.path} className="btn flex items-center">{item.label}</Link>)}
        </div>
      )}
    </div>
  )
}

function OrderCard({ order, busy, onOpen, onStep }) {
  const step = nextStep(order)
  return (
    <li data-testid="order-card" className="relative rounded-2xl border border-[var(--border)] bg-white p-3">
      {/* The whole card opens the order; the next-step button sits above it. */}
      <button type="button" onClick={() => onOpen(order)} aria-label={`เปิดออเดอร์ ${order.code}`} className="absolute inset-0 rounded-2xl" />
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted">{order.code}</span>
        <span className="font-extrabold tabular-nums">฿{baht(order.total)}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{customerLine(order)}</span>
        <span className={`${pill} ${PAY_STATE_TONE[order.paymentState]}`}>{PAY_STATE_LABEL[order.paymentState]}</span>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="min-w-0 flex-1 text-[12px] text-muted">
          {STATUS_LABEL[order.status] || order.status}
          {order.balanceDue > 0 && ` · คงค้าง ฿${baht(order.balanceDue)}`}
          {order.pending ? ` · รอตรวจ ฿${baht(order.pending)}` : ''}
        </span>
        {step && (
          <button type="button" disabled={busy} onClick={() => onStep(order, step.key)} className={`btn relative shrink-0 ${step.key === 'PAY' ? 'btn-primary' : ''}`}>{step.label}</button>
        )}
      </div>
    </li>
  )
}

function EmptyOrders({ includeClosed, onNew, onShowClosed }) {
  return (
    <div className="px-4 pt-10 text-center">
      <span className="mx-auto grid h-[72px] w-[72px] place-items-center rounded-3xl bg-[var(--brand-surface)] text-[var(--brand-dark)]"><ShoppingCart size={34} aria-hidden /></span>
      <p className="mt-4 text-[18px] font-extrabold">{includeClosed ? 'ยังไม่มีออเดอร์' : 'ยังไม่มีออเดอร์ที่เปิดอยู่'}</p>
      <p className="mt-1.5 text-[14px] text-muted">สร้างออเดอร์เพื่อเริ่มรับชำระและติดตามยอดคงค้างของร้านนี้</p>
      <button type="button" className="btn btn-primary mt-4 inline-flex h-[48px] items-center gap-2" onClick={onNew}>
        <Plus size={18} aria-hidden /> {includeClosed ? 'สร้างออเดอร์แรก' : 'สร้างออเดอร์'}
      </button>
      {!includeClosed && <button type="button" className="btn mx-auto mt-2 block" onClick={onShowClosed}>ดูออเดอร์ที่ปิดแล้ว</button>}
    </div>
  )
}

export default function OrderList({ data, hasBusiness, includeClosed, busy, notices, onToggleClosed, onReload, onOpen, onStep, onNew }) {
  const [cell, setCell] = useState('open')
  const empty = Boolean(data) && data.orders.length === 0
  const rows = data ? ordersForCell(data.orders, cell) : []
  const cells = data ? [
    ['open', data.summary.open, 'ที่เปิดอยู่', false],
    ['unpaid', data.summary.unpaid, 'ยังชำระไม่ครบ', data.summary.unpaid > 0],
    ['pending', data.summary.pendingPayments, 'รอตรวจ', data.summary.pendingPayments > 0],
  ] : []
  const icon = 'grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl'

  return (
    <div className={data && !empty ? 'pb-20' : ''}>
      <div className="flex items-center gap-1">
        <h1 className="min-w-0 flex-1 text-[20px] font-extrabold">คำสั่งซื้อ</h1>
        {hasBusiness && (
          <>
            <button type="button" className={icon} aria-label="โหลดใหม่" disabled={busy} onClick={onReload}><RefreshCw size={18} aria-hidden /></button>
            <button type="button" className={`${icon} ${includeClosed ? 'bg-[var(--brand-tint)] text-[var(--brand-dark)]' : ''}`} aria-label="รวมออเดอร์ที่ปิดแล้ว" aria-pressed={includeClosed} onClick={onToggleClosed}><ListFilter size={20} aria-hidden /></button>
          </>
        )}
      </div>
      <OrderTabs />
      {notices}
      {!hasBusiness && <p className="rounded-2xl border border-[var(--border)] bg-white p-4 text-[14px] text-muted">เลือกธุรกิจก่อนเพื่อดูออเดอร์</p>}
      {empty && <EmptyOrders includeClosed={includeClosed} onNew={onNew} onShowClosed={onToggleClosed} />}
      {data && !empty && (
        <>
          <div role="group" aria-label="ตัวกรอง" className="grid grid-cols-3 overflow-hidden rounded-2xl border border-[var(--border)] bg-white">
            {cells.map(([key, value, label, warn]) => (
              <button key={key} type="button" aria-pressed={cell === key} onClick={() => setCell(key)} className={`min-h-[52px] border-l border-[var(--border)] px-1 py-1 first:border-l-0 ${cell === key ? 'bg-[var(--brand-surface)] shadow-[inset_0_-3px_0_var(--brand)]' : ''}`}>
                <span className="block text-[18px] font-extrabold leading-tight tabular-nums" style={warn ? { color: 'var(--warning)' } : undefined}>{value}</span>
                <span className="block text-[12px] text-muted">{label}</span>
              </button>
            ))}
          </div>
          {includeClosed && <p className="mt-2 text-[12px] text-muted">แสดงออเดอร์ที่ปิดแล้วด้วย</p>}
          <ul aria-label="รายการออเดอร์" className="mt-2.5 grid gap-2.5">
            {rows.map((order) => <OrderCard key={order.id} order={order} busy={busy} onOpen={onOpen} onStep={onStep} />)}
          </ul>
          {rows.length === 0 && <p className="mt-6 text-center text-[14px] text-muted">ไม่มีออเดอร์ในตัวกรองนี้</p>}
          <button type="button" onClick={onNew} className="btn btn-primary fixed bottom-[calc(78px+env(safe-area-inset-bottom))] right-3.5 z-30 flex h-[52px] items-center gap-2 !rounded-full px-5 font-extrabold shadow-lg">
            <Plus size={20} aria-hidden /> ออเดอร์ใหม่
          </button>
        </>
      )}
    </div>
  )
}
