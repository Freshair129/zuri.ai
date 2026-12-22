'use client'

// @req FR-299 — below 768px an order is a full-screen view with a sticky action
//   bar; receiving money is a bottom sheet with 48px, 16px-text inputs.
// @req FR-163, FR-196 — verify or reject in the payment's own card; the
//   one-person self-verification stays an explicit per-payment tick.
// @req FR-166 — confirm, complete (asking about stock at that moment) and cancel.
// @spec ADR-125 D5, D6; ADR-065 — the server still decides every refusal.
// @tested tests/unit/commerce-orders-phone.test.js, tests/e2e/fr299-mobile-orders.spec.js

import { useState } from 'react'
import { ArrowLeftRight, Banknote, Check, ChevronDown, Clock, CreditCard, Info, MoreHorizontal, QrCode, Wallet, X } from 'lucide-react'
import BottomSheet from '@/components/layouts/BottomSheet'
import { PAYMENT_KINDS, PAYMENT_METHODS } from '@/lib/validation/enums'
import {
  KIND_LABEL, METHOD_LABEL, PAY_STATE_LABEL, PAY_STATUS_LABEL, STATUS_LABEL,
  amountCorrection, baht, customerLine, hasPendingPayment, isOpenOrder,
} from '@/lib/commerce-orders-view'
import PhoneScreen from '@/components/phone/PhoneScreen'
import { PAY_STATE_TONE, pill } from './OrderList'

const METHOD_ICON = { TRANSFER: ArrowLeftRight, QR: QrCode, CASH: Banknote, CARD: CreditCard, OTHER: Wallet }
const card = 'rounded-2xl border border-[var(--border)] bg-white p-3'
const input = 'h-[48px] w-full min-w-0 rounded-xl border bg-white px-3 text-[16px]'
const big = 'btn flex h-[48px] min-w-0 flex-1 items-center justify-center gap-1.5'

export function PaymentSheet({ order, pay, setPay, busy, notices, onRecord, onClose }) {
  const correction = amountCorrection(pay.amount)
  const set = (name) => (value) => setPay((current) => ({ ...current, [name]: value }))
  const refund = pay.kind === 'REFUND'
  return (
    <BottomSheet title={refund ? 'คืนเงิน' : 'รับชำระ'} onClose={onClose}>
      <p className="text-[12px] text-muted">ยอดคงค้าง · {order.code}</p>
      <p className="text-[30px] font-extrabold tabular-nums">฿{baht(order.balanceDue)}</p>
      <div className="mt-2">{notices}</div>
      <fieldset disabled={busy} className="grid min-w-0 gap-3">
        <div role="group" aria-label="ประเภทการชำระ" className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-mid)] p-1">
          {PAYMENT_KINDS.map((kind) => (
            <button key={kind} type="button" aria-pressed={pay.kind === kind} onClick={() => set('kind')(kind)} className={`h-[44px] rounded-lg text-[14px] font-bold ${pay.kind === kind ? 'bg-white shadow-sm' : 'text-muted'}`}>{KIND_LABEL[kind]}</button>
          ))}
        </div>
        <div>
          <p className="mb-1 text-[12px] font-bold">ช่องทาง</p>
          <div role="group" aria-label="ช่องทาง" className="grid grid-cols-5 gap-1">
            {PAYMENT_METHODS.map((method) => {
              const Icon = METHOD_ICON[method] || Wallet
              const active = pay.method === method
              return (
                <button key={method} type="button" aria-pressed={active} onClick={() => set('method')(method)} className={`flex min-h-[64px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border text-[12px] font-semibold ${active ? 'border-[var(--brand)] bg-[var(--brand-surface)] ring-1 ring-[var(--brand)]' : 'border-[var(--border)]'}`}>
                  <Icon size={22} aria-hidden />{METHOD_LABEL[method] || method}
                </button>
              )
            })}
          </div>
        </div>
        <div>
          <label htmlFor="phone-pay-amount" className="mb-1 block text-[12px] font-bold">จำนวนเงิน</label>
          <div className="flex gap-2">
            <input id="phone-pay-amount" className={`${input} ${correction ? 'border-[var(--status-danger)]' : 'border-[var(--border)]'}`} type="number" inputMode="decimal" min="0" step="0.01" aria-invalid={Boolean(correction)} aria-describedby={correction ? 'phone-pay-amount-error' : undefined} value={pay.amount} onChange={(e) => set('amount')(e.target.value)} />
            {order.balanceDue > 0 && <button type="button" className="btn h-[48px] shrink-0" onClick={() => set('amount')(String(order.balanceDue))}>เต็มจำนวน</button>}
          </div>
          {correction && <p id="phone-pay-amount-error" className="mt-1 text-[12px] font-semibold text-[var(--status-danger)]">{correction}</p>}
        </div>
        <div>
          <label htmlFor="phone-pay-reference" className="mb-1 block text-[12px] font-bold">อ้างอิงธนาคาร</label>
          <input id="phone-pay-reference" className={`${input} border-[var(--border)]`} placeholder="เลขอ้างอิงบนสลิป" value={pay.bankReference} onChange={(e) => set('bankReference')(e.target.value)} />
        </div>
        <p className="flex gap-2 text-[12px] text-muted"><Info size={16} aria-hidden className="shrink-0" />บันทึกแล้วสถานะเป็น “รอตรวจ” ยอดชำระนับเมื่อตรวจแล้วเท่านั้น</p>
      </fieldset>
      <div className="sticky -bottom-4 -mx-4 -mb-4 mt-3 border-t border-[var(--border)] bg-white px-4 py-3">
        <button type="button" className="btn btn-primary h-[48px] w-full" disabled={busy || Boolean(correction)} onClick={() => onRecord(order)}>
          {refund ? 'บันทึกการคืนเงิน' : 'บันทึกการชำระ'}{correction ? '' : ` ฿${baht(Number(pay.amount))}`}
        </button>
      </div>
    </BottomSheet>
  )
}

function PaymentCard({ payment, busy, attested, onAttest, onVerify }) {
  const pending = payment.status === 'PENDING'
  return (
    <li data-testid="payment-card" className="border-t border-[var(--border)] py-3 first:border-t-0">
      <div className="flex items-center gap-2.5">
        <span className={`grid h-[40px] w-[40px] shrink-0 place-items-center rounded-xl ${pending ? 'bg-[var(--warning-bg)]' : 'bg-[var(--surface-mid)] text-muted'}`}>
          {pending ? <Clock size={20} aria-hidden /> : payment.status === 'VERIFIED' ? <Check size={20} aria-hidden /> : <X size={20} aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-bold">{payment.kind === 'REFUND' ? 'คืนเงิน · ' : ''}{METHOD_LABEL[payment.method] || payment.method} · ฿{baht(payment.amount)}</span>
          <span className="block truncate font-mono text-[12px] text-muted">{payment.code}</span>
          {payment.bankReference && <span className="block break-all text-[12px] text-muted">อ้างอิง {payment.bankReference}</span>}
        </span>
        <span className={`${pill} ${pending ? 'bg-[var(--warning-bg)]' : payment.status === 'VERIFIED' ? PAY_STATE_TONE.PAID : PAY_STATE_TONE.REFUNDED}`}>{PAY_STATUS_LABEL[payment.status]}</span>
      </div>
      {pending && (
        <>
          <label className="mt-2 flex min-h-[44px] items-start gap-2.5 text-[12px] text-muted">
            <input type="checkbox" className="mt-0.5 h-[22px] w-[22px] shrink-0" aria-label={`ยืนยันตรวจการชำระ ${payment.code} ด้วยตนเอง`} checked={attested} onChange={(e) => onAttest(payment, e.target.checked)} />
            <span>ฉันเป็นผู้บันทึกรายการนี้และยืนยันตรวจด้วยตนเอง (ใช้ครั้งเดียว บันทึกไว้ในประวัติ)</span>
          </label>
          <div className="mt-2 flex gap-2">
            <button type="button" className={big} disabled={busy} onClick={() => onVerify(payment, 'REJECT')}>ปฏิเสธ</button>
            <button type="button" className={`${big} btn-primary`} disabled={busy} onClick={() => onVerify(payment, 'VERIFY')}><Check size={16} aria-hidden />ตรวจแล้ว</button>
          </div>
        </>
      )}
    </li>
  )
}

export default function OrderDetail({
  order, busy, notices, sheet, setSheet, issueStock, setIssueStock,
  onClose, onAct, onPay, isAttested, onAttest, onVerify,
}) {
  const [showLines, setShowLines] = useState(false)
  const open = isOpenOrder(order.status)
  const canPay = order.status !== 'CANCELLED'
  // One primary action per screen: a payment waiting for a check owns it.
  const primary = hasPendingPayment(order) ? null
    : order.status === 'DRAFT' ? 'CONFIRM'
      : order.status === 'CONFIRMED' ? (order.balanceDue > 0 ? 'PAY' : 'COMPLETE') : null
  const barButton = (key, label, onClick) => (
    <button key={key} type="button" className={`${big} ${primary === key ? 'btn-primary' : ''}`} disabled={busy} onClick={onClick}>{label}</button>
  )
  const bar = canPay ? [
    barButton('PAY', order.payments.length === 0 ? 'รับชำระ' : 'รับชำระเพิ่ม', () => onPay(order)),
    order.status === 'DRAFT' && barButton('CONFIRM', 'ยืนยันออเดอร์', () => onAct(order, 'CONFIRM')),
    order.status === 'CONFIRMED' && barButton('COMPLETE', 'ปิดออเดอร์', () => setSheet('close')),
  ].filter(Boolean) : null

  return (
    <PhoneScreen
      title={order.code}
      subtitle={customerLine(order)}
      onClose={onClose}
      bar={bar}
      action={open && (
        <button type="button" aria-label="เพิ่มเติม" onClick={() => setSheet('more')} className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl"><MoreHorizontal size={22} aria-hidden /></button>
      )}
    >
      {!sheet && notices}
      <div className="grid gap-2.5">
        <section className={card} aria-label="สรุปออเดอร์">
          <div className="flex flex-wrap gap-1.5">
            <span className={`${pill} bg-[var(--surface-mid)]`}>{STATUS_LABEL[order.status] || order.status}</span>
            <span className={`${pill} ${PAY_STATE_TONE[order.paymentState]}`}>{PAY_STATE_LABEL[order.paymentState]}</span>
            {order.pending > 0 && <span className={`${pill} bg-[var(--warning-bg)]`}>รอตรวจ ฿{baht(order.pending)}</span>}
          </div>
          <dl className="mt-2 grid grid-cols-3 divide-x divide-[var(--border)] text-center">
            {[['ยอดรวม', order.total], ['ชำระแล้ว', order.net], ['คงค้าง', order.balanceDue]].map(([label, value]) => (
              <div key={label} className="min-w-0 px-1">
                <dt className="text-[12px] text-muted">{label}</dt>
                <dd className={`break-words text-[16px] font-extrabold tabular-nums ${label === 'คงค้าง' && value > 0 ? 'text-[var(--status-danger)]' : ''}`}>{baht(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className={card} aria-label="การชำระเงิน">
          <h3 className="text-[14px] font-extrabold">การชำระเงิน</h3>
          {order.payments.length === 0 ? <p className="mt-1 text-[12px] text-muted">ยังไม่มีการชำระ</p> : (
            <ul>
              {order.payments.map((payment) => (
                <PaymentCard key={payment.id} payment={payment} busy={busy} attested={isAttested(payment)} onAttest={onAttest} onVerify={onVerify} />
              ))}
            </ul>
          )}
        </section>
        <section className={card}>
          <button type="button" aria-expanded={showLines} onClick={() => setShowLines((value) => !value)} className="flex min-h-[44px] w-full items-center gap-2 text-left">
            <span className="min-w-0 flex-1 text-[14px] font-bold">รายการสินค้า ({order.lines.length})</span>
            <span className="font-extrabold tabular-nums">฿{baht(order.total)}</span>
            <ChevronDown size={16} aria-hidden className={showLines ? 'rotate-180' : ''} />
          </button>
          {showLines && (
            <ul>
              {order.lines.map((line) => (
                <li key={line.id} className="flex items-start gap-2 border-t border-[var(--border)] py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[14px]">{line.description}</span>
                    <span className="block text-[12px] text-muted">{line.qty} × ฿{baht(line.unitPrice)}{line.discount ? ` · ส่วนลด ฿${baht(line.discount)}` : ''}</span>
                  </span>
                  <span className="text-[14px] font-bold tabular-nums">฿{baht(line.lineTotal)}</span>
                </li>
              ))}
              {order.discount > 0 && <li className="flex justify-between border-t border-[var(--border)] py-2 text-[12px] text-muted"><span>ส่วนลดทั้งออเดอร์</span><span>฿{baht(order.discount)}</span></li>}
            </ul>
          )}
        </section>
      </div>

      {sheet === 'close' && (
        <BottomSheet title="ปิดออเดอร์" onClose={() => setSheet(null)}>
          {notices}
          <label className="flex min-h-[52px] items-center gap-3 text-[14px]">
            <input type="checkbox" className="h-[22px] w-[22px] shrink-0" checked={issueStock} onChange={(e) => setIssueStock(e.target.checked)} />
            ตัดสต๊อกเมื่อเสร็จสิ้น (ต้องมีสิทธิ์คลังสินค้า)
          </label>
          <button type="button" className="btn btn-primary mt-3 h-[48px] w-full" disabled={busy} onClick={() => onAct(order, 'COMPLETE')}>ยืนยันปิดออเดอร์</button>
        </BottomSheet>
      )}
      {sheet === 'more' && (
        <BottomSheet title="จัดการออเดอร์" onClose={() => setSheet(null)}>
          {notices}
          <p className="text-[14px] text-muted">ออเดอร์ที่ยกเลิกแล้วจะรับชำระเพิ่มไม่ได้</p>
          <button type="button" className="btn btn-danger mt-3 h-[48px] w-full" disabled={busy} onClick={() => onAct(order, 'CANCEL')}>ยกเลิกออเดอร์</button>
        </BottomSheet>
      )}
    </PhoneScreen>
  )
}
