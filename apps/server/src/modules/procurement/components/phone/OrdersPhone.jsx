'use client'

// @req FR-299 — purchase orders below 768px: filter chips and cards, and
//   full-screen create, detail and receive views.
// @req FR-164 — the same create, send, close and cancel; every order figure is
//   the server's. A new order's total is shown from what was typed, in satang.
// @req FR-165 — receiving opens the shared phone receive form.
// @spec ADR-125 D4, D5, D7 — presentation only: state and writes stay in the page.
// @tested tests/e2e/fr299-mobile-procurement.spec.js

import { useState } from 'react'
import { ChevronDown, Plus, RefreshCw } from 'lucide-react'
import PhoneScreen from '@/components/phone/PhoneScreen'
import PhoneTabs from '@/components/phone/PhoneTabs'
import { Feedback, LoadFailure } from '@/components/phone/PhoneNotices'
import { PROCUREMENT_TABS } from '@/lib/module-tabs'
import { PO_STATUS_LABEL, RECEIPT_STATE_LABEL, baht, orderLineProblem, orderReady, orderTotal, procurementFailureDetail, receivableLines } from '@/lib/procurement-view'
import { PendingWrite, UnsureOrder, UnsureReceipt } from '../UnsureWrite'
import ReceiveForm from './ReceiveForm'
import { PHONE_TAB_KEYS } from './SuppliersPhone'
import { badge, card, fab, input, link, primary } from './phone-ui'

const PATH = '/procurement/purchase-orders'
const chip = (on) => `min-h-[44px] rounded-full border px-3.5 text-[13px] font-bold ${on ? 'border-[#1F2937] bg-[#1F2937] text-white' : 'border-[var(--border)] bg-white'}`

const matches = (stage) => (order) => stage === ''
  || (order.status === 'SENT' && order.receiptState === (stage === 'awaiting' ? 'NONE' : 'PARTIAL'))

function orderBadge(order) {
  if (order.status === 'DRAFT') return ['ร่าง', 'bg-[var(--surface-mid)]']
  if (order.status === 'SENT') return [order.receiptState === 'NONE' ? 'รอรับของ' : RECEIPT_STATE_LABEL[order.receiptState], 'bg-[var(--warning-bg)]']
  return [PO_STATUS_LABEL[order.status], order.status === 'RECEIVED' ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]' : 'bg-[var(--surface-mid)]']
}

const day = (value) => value ? new Date(value).toLocaleDateString('th-TH') : '—'

function CreateScreen({ suppliers, products, form, bindForm, lines, setLine, addLine, removeLine, busy, unsure, waiting, refusal, onSaved, onNotSaved, onCreate, onClose }) {
  const known = suppliers.some((s) => s.id === form.supplierId)
  const total = orderTotal(lines)
  const ready = known && orderReady(lines)
  return (
    <PhoneScreen
      title="ใบสั่งซื้อใหม่"
      onClose={onClose}
      bar={<div className="grid w-full gap-1.5">
        {waiting && <PendingWrite />}
        {unsure && <UnsureOrder onSaved={onSaved} onNotSaved={onNotSaved} />}
        {refusal}
        <button type="button" className={primary} disabled={busy || unsure || waiting || !ready} onClick={onCreate}>{busy ? 'กำลังบันทึก…' : `สร้างใบสั่งซื้อ · ฿${baht(total)}`}</button>
      </div>}
    >
      <fieldset disabled={busy} className="grid min-w-0 gap-3">
        <label className="grid gap-1 text-[12px] font-bold">ผู้ขาย
          <select className={input} aria-label="ผู้ขาย" {...bindForm('supplierId')}>
            <option value="">— เลือกผู้ขาย —</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-[12px] font-bold">กำหนดส่ง<input className={input} aria-label="กำหนดส่ง" type="date" {...bindForm('expectedAt')} /></label>
        {lines.map((line, i) => {
          const set = (name) => (event) => setLine(i, name, event.target.value)
          const problem = orderLineProblem(line)
          return (
            <div key={i} className={`${card} grid gap-2`}>
              <label className="grid gap-1 text-[12px] font-bold">สินค้า (SKU)
                <select className={input} aria-label={`สินค้า ${i + 1}`} value={line.productId} onChange={set('productId')}>
                  <option value="">— ระบุเอง —</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.code}{p.name ? ` · ${p.name}` : ''}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-[12px] font-bold">รายการ<input className={input} aria-label={`รายการ ${i + 1}`} maxLength={300} placeholder={line.productId ? 'ใช้ชื่อสินค้า' : 'ชื่อรายการ'} value={line.description} onChange={set('description')} /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 text-[12px] font-bold">จำนวน<input className={input} aria-label={`จำนวน ${i + 1}`} type="number" inputMode="numeric" min="1" step="1" value={line.qty} onChange={set('qty')} /></label>
                <label className="grid gap-1 text-[12px] font-bold">ต้นทุน/หน่วย<input className={input} aria-label={`ต้นทุน ${i + 1}`} type="number" inputMode="decimal" min="0" step="0.01" value={line.unitCost} onChange={set('unitCost')} /></label>
              </div>
              {problem && <p className="text-[12px] font-semibold text-[var(--status-danger)]">{problem}</p>}
              {lines.length > 1 && <button type="button" className={`${link} text-[var(--status-danger)]`} aria-label={`ลบรายการ ${i + 1}`} onClick={() => removeLine(i)}>ลบรายการ</button>}
            </div>
          )
        })}
        <button type="button" className={link} onClick={addLine}>+ เพิ่มรายการ</button>
        <label className="grid gap-1 text-[12px] font-bold">หมายเหตุ<input className={input} aria-label="หมายเหตุ" maxLength={2000} {...bindForm('notes')} /></label>
      </fieldset>
    </PhoneScreen>
  )
}

function Detail({ order, actions, busy, unsure, onSaved, onNotSaved, refusal, message, onAct, onReceive, onClose }) {
  const [grns, setGrns] = useState(false)
  const receivable = order.status === 'SENT' && receivableLines(order).length > 0
  const offered = actions(order)
  const main = offered.find((a) => a.primary)
  const nameOf = (id) => order.lines.find((l) => l.id === id)?.description ?? id
  return (
    <PhoneScreen
      title={order.code}
      onClose={onClose}
      bar={(main || receivable) && (main
        ? <button type="button" className={primary} disabled={busy} onClick={() => onAct(order, main.action)}>{main.label}</button>
        : <button type="button" className={primary} disabled={busy} onClick={onReceive}>รับของ</button>)}
    >
      <div className="grid gap-2.5">
        {unsure && <UnsureReceipt code={order.code} onSaved={onSaved} onNotSaved={onNotSaved} />}
        {refusal}
        {message && <p role="status" className="rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">{message}</p>}
        <div className={card}>
          <p className="break-words font-bold">{order.supplier?.name}</p>
          <p className="text-[12px] text-muted">{PO_STATUS_LABEL[order.status]} · กำหนดส่ง {day(order.expectedAt)}</p>
          <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[14px]"><span>ยอดรวม ฿{baht(order.total)}</span><span>ค้างรับ ฿{baht(order.outstandingValue)}</span></div>
        </div>
        <ul className="grid gap-2.5">
          {order.lines.map((l) => (
            <li key={l.id} className={`${card} flex items-start gap-2`}>
              <div className="min-w-0 flex-1">
                <p className="break-words text-[14px] font-bold">{l.description}</p>
                <p className="text-[12px] text-muted">{l.qty} × ฿{baht(l.unitCost)} · รับแล้ว {l.receivedQty}</p>
                {l.product && <p className="break-all text-[12px] text-muted">{l.product.code}{l.product.counted ? '' : ' · ไม่นับสต๊อก'}</p>}
              </div>
              <p className="shrink-0 font-extrabold tabular-nums">฿{baht(l.lineTotal)}</p>
            </li>
          ))}
        </ul>
        <button type="button" aria-expanded={grns} className={`${link} gap-1`} onClick={() => setGrns((value) => !value)}>ใบรับของ ({order.receipts.length})<ChevronDown size={16} aria-hidden className={grns ? 'rotate-180' : ''} /></button>
        {grns && order.receipts.map((r) => (
          <div key={r.id} className={card}>
            <p className="break-all font-mono text-[13px] font-bold">{r.code}</p>
            <p className="text-[12px] text-muted">{new Date(r.receivedAt).toLocaleString('th-TH')} · ใบส่งของ {r.supplierReference || '—'}</p>
            {r.lines.map((l) => <p key={l.purchaseOrderLineId} className="break-words text-[13px]">{nameOf(l.purchaseOrderLineId)} × {l.qty}{l.lotCode ? ` (Lot ${l.lotCode})` : ''}</p>)}
          </div>
        ))}
        {offered.filter((a) => !a.primary).map((a) => (
          <button key={a.action} type="button" className={`${link} text-[var(--status-danger)]`} disabled={busy} onClick={() => onAct(order, a.action)}>{a.label}</button>
        ))}
      </div>
    </PhoneScreen>
  )
}

export default function OrdersPhone({
  business, data, loadError, onReload, filter, setFilter, stage, setStage, busy, error, message,
  open, onOpen, onCloseOrder, actions, onAct, creating, setCreating, create, receiving, setReceiving, receive,
}) {
  const writeError = <Feedback error={error} errorTitle="ทำรายการไม่สำเร็จ" onReload={onReload} detail={procurementFailureDetail} />
  const shown = (data?.orders || []).filter(matches(stage))
  const chips = data ? [
    ['open', '', `ที่เปิดอยู่ ${data.summary.open}`],
    ['open', 'awaiting', `รอรับ ${data.summary.awaitingDelivery}`],
    ['open', 'partial', `รับบางส่วน ${data.summary.partiallyReceived}`],
    ['all', '', 'ทั้งหมด'],
  ] : []
  const inReceive = Boolean(receiving && open && open.status === 'SENT')
  return (
    <div className={business ? 'pb-16' : ''}>
      <div className="flex items-center gap-1">
        <h1 className="min-w-0 flex-1 text-[20px] font-extrabold">ใบสั่งซื้อ</h1>
        {business && <button type="button" className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl" aria-label="โหลดใหม่" disabled={busy} onClick={onReload}><RefreshCw size={18} aria-hidden /></button>}
      </div>
      <PhoneTabs path={PATH} tabs={PROCUREMENT_TABS} visible={PHONE_TAB_KEYS} />
      {!business && <p className={`${card} text-[14px] text-muted`}>เลือก Business ก่อนเพื่อดูใบสั่งซื้อ</p>}
      {business && !data && (loadError
        ? <LoadFailure status={loadError.status} deniedTitle="คุณยังไม่มีสิทธิ์ดูใบสั่งซื้อของธุรกิจนี้" failedTitle="โหลดใบสั่งซื้อไม่สำเร็จ" onRetry={onReload} />
        : <p className="text-[14px] text-muted">กำลังโหลด…</p>)}
      {business && data && (
        <div className="grid gap-2.5">
          {create.unsure && !creating && <UnsureOrder onSaved={create.onSaved} onNotSaved={create.onNotSaved} />}
          {!open && !creating && writeError}
          {loadError && <Feedback error={loadError.message} errorTitle="โหลดข้อมูลล่าสุดไม่สำเร็จ" onReload={onReload} />}
          {!open && message && <p role="status" className="rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">{message}</p>}
          <div role="group" aria-label="ตัวกรอง" className="flex flex-wrap gap-1.5">
            {chips.map(([next, nextStage, label]) => {
              const on = filter === next && stage === nextStage
              return <button key={label} type="button" aria-pressed={on} className={chip(on)} onClick={() => { setFilter(next); setStage(nextStage) }}>{label}</button>
            })}
          </div>
          <p className="text-[12px] text-muted">มูลค่าที่ยังไม่ได้รับ ฿{baht(data.summary.outstandingValue)}</p>
          {shown.length === 0 && <p className={`${card} text-[14px] text-muted`}>ไม่มีใบสั่งซื้อในตัวกรองนี้</p>}
          <ul className="grid gap-2.5">
            {shown.map((order) => {
              const [label, tone] = orderBadge(order)
              return (
                <li key={order.id}>
                  <button type="button" data-testid="po-card" className={`${card} flex min-h-[64px] w-full items-start gap-2 text-left`} onClick={() => onOpen(order.id)}>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-[14px] font-bold">{order.supplier?.name || '—'}</span>
                      <span className="block break-all text-[12px] text-muted">{order.code} · ค้างรับ ฿{baht(order.outstandingValue)}</span>
                    </span>
                    <span className="grid shrink-0 justify-items-end gap-1">
                      <span className="font-extrabold tabular-nums">฿{baht(order.total)}</span>
                      <span className={`${badge} ${tone}`}>{label}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {business && data && <button type="button" className={fab} onClick={() => setCreating(true)}><Plus size={18} aria-hidden />สร้างใบสั่งซื้อ</button>}
      {creating && <CreateScreen {...create} busy={busy} refusal={create.unsure ? null : writeError} onClose={() => setCreating(false)} />}
      {open && !creating && (
        <Detail key={open.id} order={open} actions={actions} busy={busy} unsure={receive.unsure} onSaved={receive.onSaved} onNotSaved={receive.onNotSaved}
          refusal={!inReceive && writeError} message={message} onAct={onAct} onReceive={() => setReceiving(true)} onClose={onCloseOrder} />
      )}
      {inReceive && !creating && <ReceiveForm {...receive} code={open.code} busy={busy} error={error} onReload={onReload} onClose={() => setReceiving(false)} />}
    </div>
  )
}
