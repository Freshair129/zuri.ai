'use client'

// @req FR-300 — the point of sale from 768px to 1279px: product tiles beside a
//   cart panel whose total and primary button stay on screen; payment (with a
//   cash keypad) and result replace the panel.
// @req FR-183 — every unit price is typed by the cashier; the payment status
//   shown is the server's. An unanswered sale is checked before it is resent.
// @spec ADR-125 D5, D8; ADR-126 — presentation only: state and the write stay in
//   PosWorkspace. Its `step` is shared with the phone, so rotating keeps the place.
// @tested tests/e2e/fr300-tablet-pos.spec.js

import { useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, Check, ChevronDown, Delete, Plus, RefreshCw, Search } from 'lucide-react'
import BottomSheet from '@/components/layouts/BottomSheet'
import { TabletHeaderSlot } from '@/components/layouts/TabletShell'
import { Feedback, LoadFailure } from '@/components/phone/PhoneNotices'
import { ModuleTabs } from '@/components/ui'
import { COMMERCE_TABS } from '@/lib/module-tabs'
import { useSettled } from '@/lib/use-settled'
import { METHOD_LABEL, baht } from '@/lib/commerce-orders-view'
import { changeSatang, checkoutBlocked, isCashEntry, keypadInput, quickCashAmounts, totalOf } from '@/lib/pos-checkout'
import PaymentQR from '../PaymentQR'
import UnsureSale from '../UnsureSale'
import { CartLine, Field, Fold, METHODS, lineReady } from '../phone/PosPhone'

const input = 'h-[48px] w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-3 text-[16px]'
const chip = (on) => `min-h-[44px] rounded-full border px-3.5 text-[14px] font-bold ${on ? 'border-[#1F2937] bg-[#1F2937] text-white' : 'border-[var(--border)] bg-white'}`
const primary = 'btn btn-primary flex h-[56px] w-full items-center justify-center gap-2 text-[17px] font-extrabold'
const badge = 'inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[12px] font-bold'
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back']
const KEY_NAME = { '.': 'ทศนิยม', back: 'ลบตัวเลข' }

function Panel({ head, footer, children }) {
  return (
    <aside aria-label="แผงการขาย" className="flex min-h-0 w-[340px] shrink-0 flex-col border-l border-[var(--border)] bg-white min-[1024px]:w-[380px] [&_.btn]:min-h-[44px]">
      <div className="flex h-[56px] shrink-0 items-center gap-2 border-b border-[var(--border)] px-3.5 text-[16px] font-extrabold">{head}</div>
      <div data-testid="pos-panel-body" className="min-h-0 flex-1 overflow-y-auto px-3.5 py-2.5">{children}</div>
      <div className="grid shrink-0 gap-2 border-t border-[var(--border)] px-3.5 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2.5">{footer}</div>
    </aside>
  )
}

function Amount({ label, value, testId, danger }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="font-extrabold">{label}</span>
      <span data-testid={testId} className={`min-w-0 break-words text-[30px] font-extrabold leading-tight tabular-nums ${danger ? 'text-[var(--status-danger)]' : ''}`}>{value}</span>
    </div>
  )
}

function ResultPanel({ result, onNext }) {
  const cash = result.paymentMethod === 'CASH'
  const verified = result.paymentStatus === 'VERIFIED'
  const qr = result.promptPay?.payload
  return (
    <Panel head="บันทึกการขายแล้ว" footer={<button type="button" className={primary} onClick={onNext}>ขายบิลต่อไป</button>}>
      <div className="flex min-h-full flex-col items-center justify-center text-center">
        {verified && <span className="grid h-[84px] w-[84px] place-items-center rounded-full bg-[var(--status-success-bg)] text-[var(--status-success)]"><Check size={44} aria-hidden /></span>}
        <p className="mt-2 text-muted">{cash ? 'เงินทอน' : qr ? 'ให้ลูกค้าสแกน' : `ยอดชำระ · ${METHOD_LABEL[result.paymentMethod]}`}</p>
        <p data-testid={cash ? 'pos-change' : undefined} className="max-w-full break-words text-[48px] font-black leading-tight tabular-nums">฿{baht(cash ? result.changeAmount : result.totalAmount)}</p>
        {qr && <div className="w-full"><PaymentQR large payload={qr} amount={(result.promptPay.amountSatang ?? 0) / 100} /></div>}
        <p role="status" className={`${badge} mt-2 ${verified ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]' : 'bg-[var(--warning-bg)] text-[var(--text)]'}`}>{verified ? 'ยืนยันแล้ว' : 'รอตรวจสอบ'}</p>
        <p className="mt-3 break-all font-mono font-extrabold">{result.orderCode}</p>
        {cash && <p className="text-[12px] text-muted">รับมา ฿{baht(result.receivedAmount)} · ยอด ฿{baht(result.totalAmount)}</p>}
        <p className="break-all text-[12px] text-muted">การชำระ {result.paymentCode}</p>
      </div>
    </Panel>
  )
}

export default function PosTablet({ business, catalogue, loadError, onReload, step, onStep, contextOpen, setContextOpen, result, onNext, sale }) {
  const {
    branchId, setBranchId, warehouseLocationId, setWarehouseLocationId, terminalLabel, setTerminalLabel,
    lines, setLine, removeLine, addProduct, paymentMethod, setPaymentMethod, receivedAmount, setReceivedAmount,
    bankReference, setBankReference, note, setNote, busy, error, unsure, onSaleSaved, onSureNotSaved, checkout,
  } = sale
  const headerSlot = useContext(TabletHeaderSlot)
  const [query, setQuery] = useState('')
  const [extra, setExtra] = useState(false)
  const items = catalogue?.items || []
  const needle = query.trim().toLowerCase()
  const found = items.filter((item) => !needle || `${item.code} ${item.name ?? ''}`.toLowerCase().includes(needle))
  const branch = catalogue?.branches?.find((row) => row.id === branchId)
  const location = catalogue?.warehouseLocations?.find((row) => row.id === warehouseLocationId)
  const total = totalOf(lines)
  const priced = lines.every(lineReady)
  const cartReady = lines.length > 0 && priced && total > 0
  const paying = step === 'pay' && lines.length > 0
  const cash = paymentMethod === 'CASH'
  const change = changeSatang(lines, receivedAmount)
  const short = change < 0 && receivedAmount !== ''
  const settled = useSettled(paying && !result)

  // A new line has no price yet, and only the cart view can take one.
  const add = (item) => {
    addProduct(item)
    if (paying && !lines.some((line) => line.productId === item.productId)) onStep('cart')
  }

  // A refusal keeps its own title, apart from a failed load.
  const notices = (
    <>
      {unsure && <UnsureSale onSaved={onSaleSaved} onNotSaved={onSureNotSaved} />}
      {!unsure && error && <div className="[&>div]:mb-0"><Feedback error={error} errorTitle="บันทึกการขายไม่สำเร็จ" onReload={onReload} /></div>}
    </>
  )

  const cartPanel = (
    <Panel
      head={`ตะกร้า (${lines.length} รายการ)`}
      footer={<>
        {notices}
        <Amount label="ยอดรวม" value={`฿${baht(total)}`} />
        <button type="button" className={primary} disabled={busy || !cartReady} onClick={() => onStep('pay')}>
          {cartReady ? <>รับเงิน <ArrowRight size={18} aria-hidden /></> : lines.length === 0 ? 'ตะกร้าว่าง' : priced ? 'ยอดรวมต้องมากกว่าศูนย์' : 'กรอกราคาให้ครบ'}
        </button>
      </>}
    >
      {lines.length === 0 && <p className="text-[13px] text-muted">ตะกร้าว่าง — แตะสินค้าแล้วกรอกราคาเอง</p>}
      <fieldset disabled={busy} className="min-w-0">
        <ul className="grid gap-2.5">
          {lines.map((line, index) => (
            <CartLine key={line.productId || index} line={line} number={index + 1} item={items.find((item) => item.productId === line.productId)} onChange={(name, value) => setLine(index, name, value)} onRemove={() => removeLine(index)} />
          ))}
        </ul>
      </fieldset>
    </Panel>
  )

  const payPanel = (
    <Panel
      head={<>
        <button type="button" className="-ml-2 grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl" aria-label="กลับไปตะกร้า" disabled={busy} onClick={() => onStep('cart')}><ArrowLeft size={20} aria-hidden /></button>
        <span className="flex-1">รับเงิน</span>
        <span className="text-[22px] tabular-nums">฿{baht(total)}</span>
      </>}
      footer={<>
        {notices}
        {(!branchId || !warehouseLocationId) && <p className="text-[12px] text-[var(--status-danger)]">เลือกสาขาและคลังที่หัวจอก่อน</p>}
        {!priced && <p className="text-[12px] text-[var(--status-danger)]">กลับไปกรอกราคาให้ครบ</p>}
        {cash && <Amount label={short ? 'ยังขาด' : 'เงินทอน'} testId="pos-change" danger={short} value={receivedAmount === '' ? '—' : `฿${baht(Math.abs(change) / 100)}`} />}
        <button type="button" className={primary} disabled={!settled || unsure || !priced || checkoutBlocked({ busy, lines, branchId, warehouseLocationId, paymentMethod, receivedAmount })} onClick={checkout}>
          {busy ? 'กำลังบันทึก…' : `บันทึกการขาย · ฿${baht(total)}`}
        </button>
      </>}
    >
      <fieldset disabled={busy} className="grid min-w-0 gap-2.5">
        <div role="group" aria-label="ช่องทางชำระ" className="flex flex-wrap gap-1.5">
          {METHODS.map((method) => <button key={method} type="button" aria-pressed={paymentMethod === method} className={chip(paymentMethod === method)} onClick={() => setPaymentMethod(method)}>{METHOD_LABEL[method]}</button>)}
        </div>
        {cash ? (
          <>
            {/* inputMode none: the keypad below is the on-screen keyboard. */}
            <label className="grid gap-1 text-[12px] font-bold">รับเงินสด
              <input className={`${input} !h-[52px] !text-[24px] font-extrabold tabular-nums`} aria-label="รับเงินสด" inputMode="none" autoComplete="off" value={receivedAmount} onChange={(e) => { if (isCashEntry(e.target.value)) setReceivedAmount(e.target.value) }} />
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={chip(false)} onClick={() => setReceivedAmount(String(total))}>พอดี</button>
              {quickCashAmounts(total).map((amount) => <button key={amount} type="button" className={chip(receivedAmount === String(amount))} onClick={() => setReceivedAmount(String(amount))}>฿{amount.toLocaleString('th-TH')}</button>)}
            </div>
            <div role="group" aria-label="แป้นตัวเลข" className="grid grid-cols-3 gap-1.5">
              {KEYS.map((key) => (
                <button key={key} type="button" aria-label={KEY_NAME[key] || key} className="grid h-[48px] place-items-center rounded-xl border border-[var(--border)] text-[20px] font-extrabold portrait:h-[56px]" onClick={() => setReceivedAmount((value) => keypadInput(value, key))}>
                  {key === 'back' ? <Delete size={22} aria-hidden /> : key}
                </button>
              ))}
            </div>
          </>
        ) : (
          <p className="rounded-xl bg-[var(--brand-surface)] p-3 text-[13px]">ระบบจะบันทึกยอดชำระเท่ากับยอดออเดอร์ สถานะรอตรวจสอบตามขั้นตอนการเงิน{paymentMethod === 'QR' ? ' · ผู้รับ QR ต้องตั้งค่าและยืนยันใน Billing' : ''}</p>
        )}
        <Fold label="อ้างอิงธนาคาร / หมายเหตุ / ป้าย terminal" open={extra} onToggle={() => setExtra((value) => !value)}>
          <Field label="อ้างอิงธนาคาร (ถ้ามี)" maxLength={100} value={bankReference} onChange={(e) => setBankReference(e.target.value)} />
          <Field label="หมายเหตุ (ถ้ามี)" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          <Field label="ป้าย terminal (ถ้ามี)" maxLength={100} value={terminalLabel} onChange={(e) => setTerminalLabel(e.target.value)} />
        </Fold>
      </fieldset>
    </Panel>
  )

  return (
    <div className="flex h-full min-h-0">
      {headerSlot && business && createPortal(
        <>
          {catalogue && (
            <button type="button" aria-haspopup="dialog" onClick={() => setContextOpen(true)} className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-full border border-white/20 px-4 text-[13px]">
              <span className="max-w-[260px] truncate">{branch?.name || 'ยังไม่ได้เลือกสาขา'} · {location?.name || 'ยังไม่ได้เลือกคลัง'}</span>
              <ChevronDown size={14} aria-hidden className="shrink-0" />
            </button>
          )}
          <button type="button" className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl disabled:opacity-40" aria-label="โหลดสต๊อก" disabled={busy} onClick={onReload}><RefreshCw size={18} aria-hidden /></button>
        </>,
        headerSlot,
      )}
      <div className="min-w-0 flex-1 overflow-y-auto p-3">
        <div className="[&_a]:content-center [&_a]:min-h-[44px] [&_nav]:mb-2.5"><ModuleTabs tabs={COMMERCE_TABS} /></div>
        {!business && <p className="text-[14px] text-muted">เลือก Business ก่อนเพื่อเปิด POS</p>}
        {business && !catalogue && (loadError
          ? <LoadFailure status={loadError.status} deniedTitle="คุณยังไม่มีสิทธิ์ใช้ POS ของธุรกิจนี้" failedTitle="โหลดสินค้าไม่สำเร็จ" onRetry={onReload} />
          : <p className="text-[14px] text-muted">กำลังโหลด…</p>)}
        {business && catalogue && (
          <div className="grid gap-2.5">
            <Feedback error={loadError?.message || ''} errorTitle="โหลดข้อมูลล่าสุดไม่สำเร็จ" onReload={onReload} />
            <div className="relative">
              <Search size={18} aria-hidden className="pointer-events-none absolute left-3 top-[15px] text-muted" />
              <input className={`${input} !pl-10`} type="search" aria-label="ค้นหาสินค้า / SKU" placeholder="ค้นหาสินค้า / SKU" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {items.length === 0 && <p className="text-[14px] text-muted">ยังไม่มีสินค้า active — เพิ่ม Product ใน Inventory ก่อนใช้ POS</p>}
            {items.length > 0 && found.length === 0 && <p className="text-[13px] text-muted">ไม่พบสินค้า ลองคำค้นอื่น</p>}
            <ul aria-label="สินค้า" className="grid grid-cols-3 gap-2.5 portrait:grid-cols-2">
              {found.map((item) => {
                const out = item.stockPolicy === 'TRACKED' && item.onHand <= 0
                const inCart = lines.find((line) => line.productId === item.productId)
                return (
                  <li key={item.productId} data-testid="pos-product" className="min-w-0">
                    <button type="button" disabled={out || busy} onClick={() => add(item)} className={`flex h-full min-h-[116px] w-full flex-col rounded-2xl bg-white p-3 text-left ${inCart ? 'border-2 border-[var(--brand)]' : 'border border-[var(--border)]'} ${out ? 'opacity-60' : ''}`}>
                      <span className="block max-w-full break-words text-[15px] font-bold leading-snug">{item.name || item.code}</span>
                      <span className="block max-w-full break-all text-[12px] text-muted">{item.code}{item.stockPolicy === 'TRACKED' && !out ? ` · เหลือ ${item.onHand}` : ''}</span>
                      <span className="mt-auto flex w-full items-center justify-between gap-1 pt-2">
                        {out ? <span className={`${badge} bg-[var(--status-danger-bg)] text-[var(--status-danger)]`}>หมด</span>
                          : inCart ? <span className={`${badge} bg-[var(--status-success-bg)] text-[var(--status-success)]`}>ในตะกร้า {inCart.qty}</span>
                            : <span />}
                        {!out && <span className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl border border-[var(--border)]"><Plus size={20} aria-hidden /></span>}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </div>
      {business && catalogue && (result ? <ResultPanel result={result} onNext={onNext} /> : paying ? payPanel : cartPanel)}
      {contextOpen && (
        <BottomSheet title="สาขาและคลัง" placement="center" onClose={() => setContextOpen(false)}>
          <div className="grid gap-3 pb-2">
            <label className="grid gap-1 text-[12px] font-bold">สาขา
              <select className={input} aria-label="สาขา" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                <option value="">— เลือกสาขา —</option>
                {(catalogue?.branches || []).map((row) => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-[12px] font-bold">คลังสินค้า
              <select className={input} aria-label="WarehouseLocation" value={warehouseLocationId} onChange={(e) => setWarehouseLocationId(e.target.value)}>
                <option value="">— เลือกคลัง —</option>
                {(catalogue?.warehouseLocations || []).map((row) => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}
              </select>
            </label>
            <button type="button" className={`${primary} !h-[48px]`} onClick={() => setContextOpen(false)}>เสร็จ</button>
          </div>
        </BottomSheet>
      )}
    </div>
  )
}
