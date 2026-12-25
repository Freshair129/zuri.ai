'use client'

// @req FR-299 — below 768px POS is four steps: products as cards with a sticky
//   cart, the cart, the payment with method buttons and quick cash, and the
//   result on its own screen so the change due is what the cashier sees.
// @req FR-183 — every unit price is typed by the cashier; the payment status
//   shown is the server's. A sale whose answer never arrived is checked in the
//   order list before it can be sent again (checkout takes no idempotency key).
// @req FR-300 — the tablet panel reuses the cart line, fields and method list.
// @spec ADR-125 D4, D5, D7, D8; ADR-126 — presentation only: state and the write
//   stay in PosWorkspace, shared with the desktop console.
// @tested tests/e2e/fr299-mobile-pos.spec.js

import { useState } from 'react'
import { ArrowRight, Check, ChevronDown, Minus, Plus, RefreshCw, Search, ShoppingCart } from 'lucide-react'
import BottomSheet from '@/components/layouts/BottomSheet'
import PhoneScreen from '@/components/phone/PhoneScreen'
import PhoneTabs from '@/components/phone/PhoneTabs'
import { Feedback, LoadFailure } from '@/components/phone/PhoneNotices'
import { COMMERCE_TABS } from '@/lib/module-tabs'
import { useSettled } from '@/lib/use-settled'
import { PAYMENT_METHODS } from '@/lib/validation/enums'
import { METHOD_LABEL, baht } from '@/lib/commerce-orders-view'
import { changeSatang, checkoutBlocked, discountTooBig, lineTotal, quickCashAmounts, totalOf, validUnitPrice } from '@/lib/pos-checkout'
import PaymentQR from '../PaymentQR'
import UnsureSale from '../UnsureSale'

const PATH = '/commerce/pos'
// Cash is the counter's usual method; the rest follow the registry.
export const METHODS = ['CASH', ...PAYMENT_METHODS.filter((method) => method !== 'CASH')]
const card = 'rounded-2xl border border-[var(--border)] bg-white p-3'
const input = 'h-[48px] w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-3 text-[16px]'
const noSpin = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none'
const chip = (on) => `min-h-[44px] rounded-full border px-4 text-[14px] font-bold ${on ? 'border-[#1F2937] bg-[#1F2937] text-white' : 'border-[var(--border)] bg-white'}`
const primary = 'btn btn-primary flex h-[48px] w-full items-center justify-center gap-2 text-[16px]'
const badge = 'inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[12px] font-bold'

const validQty = (value) => Number.isInteger(Number(value)) && Number(value) >= 1
export const lineReady = (line) => validUnitPrice(line.unitPrice) && validQty(line.qty) && !discountTooBig(line)

export function Fold({ label, open, onToggle, children, name }) {
  return (
    <div>
      <button type="button" aria-expanded={open} aria-label={name} onClick={onToggle} className="flex min-h-[44px] w-full items-center gap-1 text-left text-[13px] font-bold text-muted">
        {label}<ChevronDown size={16} aria-hidden className={open ? 'rotate-180' : ''} />
      </button>
      {open && <div className="grid gap-2 pb-1">{children}</div>}
    </div>
  )
}

export function Field({ label, ...props }) {
  return <label className="grid gap-1 text-[12px] font-bold">{label}<input className={input} aria-label={label} {...props} /></label>
}

export function CartLine({ line, number, item, onChange, onRemove }) {
  const [open, setOpen] = useState(false)
  const qty = Math.floor(Number(line.qty) || 0)
  const priced = validUnitPrice(line.unitPrice)
  const qtySaid = validQty(line.qty) ? '' : 'จำนวนต้องเป็นเลขเต็มตั้งแต่ 1 ขึ้นไป'
  const priceSaid = priced ? '' : line.unitPrice === '' ? 'กรอกราคาก่อนรับเงิน' : 'ราคาต้องไม่ติดลบ และมีทศนิยมไม่เกิน 2 ตำแหน่ง'
  const discountSaid = priced && !qtySaid && discountTooBig(line) ? 'ส่วนลดมากกว่ายอดของรายการ' : ''
  const set = (name) => (event) => onChange(name, event.target.value)
  const step = 'grid h-[48px] w-[44px] shrink-0 place-items-center'
  return (
    <li className={card}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words text-[14px] font-bold">{item?.name || item?.code || 'สินค้า'}</p>
          <p className="break-all text-[12px] text-muted">{item?.code}</p>
        </div>
        <p className="shrink-0 font-extrabold tabular-nums">{priced ? `฿${baht(lineTotal(line))}` : '—'}</p>
      </div>
      <div className="mt-2 flex items-end gap-2">
        <label className="grid min-w-0 flex-1 gap-1 text-[12px] font-bold">
          ราคา/หน่วย
          <input className={`${input} tabular-nums ${noSpin} ${priceSaid ? '!border-[var(--status-danger)]' : ''}`} aria-label={`ราคา/หน่วย ${number}`} aria-invalid={Boolean(priceSaid)} type="number" inputMode="decimal" min="0" step="0.01" placeholder="ยังไม่ได้กรอก" value={line.unitPrice} onChange={set('unitPrice')} />
        </label>
        <div className="flex shrink-0 items-center rounded-xl border border-[var(--border)]">
          <button type="button" className={step} aria-label={`ลดจำนวน ${number}`} disabled={qty <= 1} onClick={() => onChange('qty', String(qty - 1))}><Minus size={18} aria-hidden /></button>
          <input className={`h-[46px] w-[44px] bg-transparent text-center text-[16px] font-bold tabular-nums ${noSpin}`} aria-label={`จำนวน ${number}`} aria-invalid={Boolean(qtySaid)} type="number" inputMode="numeric" min="1" step="1" value={line.qty} onChange={set('qty')} />
          <button type="button" className={step} aria-label={`เพิ่มจำนวน ${number}`} onClick={() => onChange('qty', String(Math.max(0, qty) + 1))}><Plus size={18} aria-hidden /></button>
        </div>
      </div>
      {[priceSaid, qtySaid, discountSaid].filter(Boolean).map((text) => <p key={text} className="mt-1 text-[12px] font-semibold text-[var(--status-danger)]">{text}</p>)}
      <Fold label="ส่วนลด / รายละเอียด" name={`ส่วนลด / รายละเอียด ${number}`} open={open || Boolean(discountSaid)} onToggle={() => setOpen((value) => !value)}>
        <Field label={`ส่วนลด ${number}`} type="number" inputMode="decimal" min="0" step="0.01" value={line.discount} onChange={set('discount')} />
        <Field label={`รายละเอียด ${number}`} placeholder={item?.name || ''} maxLength={300} value={line.description} onChange={set('description')} />
      </Fold>
      <button type="button" className="min-h-[44px] text-[13px] font-bold text-[var(--status-danger)]" aria-label={`ลบรายการ ${number}`} onClick={onRemove}>ลบรายการ</button>
    </li>
  )
}

function Result({ result, onNext }) {
  const cash = result.paymentMethod === 'CASH'
  const verified = result.paymentStatus === 'VERIFIED'
  const qr = result.promptPay?.payload
  return (
    <PhoneScreen title="บันทึกการขายแล้ว" onClose={onNext} bar={<button type="button" className={primary} onClick={onNext}>ขายบิลต่อไป</button>}>
      <div className="text-center">
        {verified && <span className="mx-auto mt-2 grid h-[64px] w-[64px] place-items-center rounded-full bg-[var(--status-success-bg)] text-[var(--status-success)]"><Check size={34} aria-hidden /></span>}
        <p className="mt-2 text-[13px] text-muted">{cash ? 'เงินทอน' : qr ? 'ให้ลูกค้าสแกน' : `ยอดชำระ · ${METHOD_LABEL[result.paymentMethod]}`}</p>
        <p data-testid={cash ? 'pos-change' : undefined} className="break-words text-[40px] font-extrabold leading-tight tabular-nums">฿{baht(cash ? result.changeAmount : result.totalAmount)}</p>
        {qr && <PaymentQR large payload={qr} amount={(result.promptPay.amountSatang ?? 0) / 100} />}
        <p role="status" className={`${badge} mt-2 ${verified ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]' : 'bg-[var(--warning-bg)] text-[var(--text)]'}`}>{verified ? 'ยืนยันแล้ว' : 'รอตรวจสอบ'}</p>
      </div>
      <div className={`${card} mt-3`}>
        <p className="break-all font-mono text-[14px] font-bold">{result.orderCode}</p>
        {cash && <p className="text-[12px] text-muted">รับมา ฿{baht(result.receivedAmount)} · ยอด ฿{baht(result.totalAmount)}</p>}
        <p className="break-all text-[12px] text-muted">การชำระ {result.paymentCode}</p>
      </div>
    </PhoneScreen>
  )
}

export default function PosPhone({ business, catalogue, loadError, onReload, step, onStep, contextOpen, setContextOpen, result, onNext, sale }) {
  const {
    branchId, setBranchId, warehouseLocationId, setWarehouseLocationId, terminalLabel, setTerminalLabel,
    lines, setLine, removeLine, addProduct, paymentMethod, setPaymentMethod, receivedAmount, setReceivedAmount,
    bankReference, setBankReference, note, setNote, busy, error, unsure, onSaleSaved, onSureNotSaved, checkout,
  } = sale
  const [query, setQuery] = useState('')
  const [extra, setExtra] = useState(false)
  const settled = useSettled(step === 'pay' && !result)
  const items = catalogue?.items || []
  const itemOf = (line) => items.find((item) => item.productId === line.productId)
  const total = totalOf(lines)
  const pieces = lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0)
  const needle = query.trim().toLowerCase()
  const found = items.filter((item) => !needle || `${item.code} ${item.name ?? ''}`.toLowerCase().includes(needle))
  const branch = catalogue?.branches?.find((row) => row.id === branchId)
  const location = catalogue?.warehouseLocations?.find((row) => row.id === warehouseLocationId)
  const cartReady = lines.length > 0 && lines.every(lineReady) && total > 0
  const cash = paymentMethod === 'CASH'
  const change = changeSatang(lines, receivedAmount)
  const short = change < 0 && receivedAmount !== ''
  // A refusal keeps its own title, apart from a failed load.
  const refusal = unsure ? null : <Feedback error={error} errorTitle="บันทึกการขายไม่สำเร็จ" onReload={onReload} />
  const loadFailure = <Feedback error={catalogue ? loadError?.message : ''} errorTitle="โหลดข้อมูลล่าสุดไม่สำเร็จ" onReload={onReload} />

  if (result) return <Result result={result} onNext={onNext} />

  return (
    <div className={lines.length ? 'pb-20' : ''}>
      <div className="flex items-center gap-1">
        <h1 className="min-w-0 flex-1 text-[20px] font-extrabold">POS</h1>
        {business && <button type="button" className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl" aria-label="โหลดสต๊อก" disabled={busy} onClick={onReload}><RefreshCw size={18} aria-hidden /></button>}
      </div>
      <PhoneTabs path={PATH} tabs={COMMERCE_TABS} />
      {!business && <p className={`${card} text-[14px] text-muted`}>เลือก Business ก่อนเพื่อเปิด POS</p>}
      {business && !catalogue && (loadError
        ? <LoadFailure status={loadError.status} deniedTitle="คุณยังไม่มีสิทธิ์ใช้ POS ของธุรกิจนี้" failedTitle="โหลดสินค้าไม่สำเร็จ" onRetry={onReload} />
        : <p className="text-[14px] text-muted">กำลังโหลด…</p>)}
      {business && catalogue && (
        <div className="grid gap-2.5">
          {step === 'products' && <>{refusal}{loadFailure}</>}
          <button type="button" onClick={() => setContextOpen(true)} className="flex min-h-[44px] w-full items-center gap-2 rounded-full border border-[var(--border)] bg-white px-4 text-left text-[13px]">
            <span className="min-w-0 flex-1 truncate">{branch?.name || 'ยังไม่ได้เลือกสาขา'} · {location?.name || 'ยังไม่ได้เลือกคลัง'}</span>
            <span className="shrink-0 font-bold">เปลี่ยน</span><ChevronDown size={14} aria-hidden />
          </button>
          <div className="relative">
            <Search size={18} aria-hidden className="pointer-events-none absolute left-3 top-[15px] text-muted" />
            <input className={`${input} !pl-10`} type="search" aria-label="ค้นหาสินค้า / SKU" placeholder="ค้นหาสินค้า / SKU" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {items.length === 0 && <p className={`${card} text-[14px] text-muted`}>ยังไม่มีสินค้า active — เพิ่ม Product ใน Inventory ก่อนใช้ POS</p>}
          {items.length > 0 && found.length === 0 && <p className="text-[13px] text-muted">ไม่พบสินค้า ลองคำค้นอื่น</p>}
          <ul aria-label="สินค้า" className="grid gap-2.5">
            {found.map((item) => {
              const out = item.stockPolicy === 'TRACKED' && item.onHand <= 0
              const inCart = lines.find((line) => line.productId === item.productId)
              return (
                <li key={item.productId} data-testid="pos-product">
                  <button type="button" disabled={out || busy} onClick={() => addProduct(item)} className={`${card} flex min-h-[64px] w-full items-center gap-2 text-left`}>
                    <span className="min-w-0 flex-1">
                      <span className={`block break-words text-[14px] font-bold ${out ? 'text-muted' : ''}`}>{item.name || item.code}</span>
                      <span className="block break-all text-[12px] text-muted">{item.code}{item.stockPolicy === 'TRACKED' && !out ? ` · เหลือ ${item.onHand}` : ''}</span>
                    </span>
                    {out ? <span className={`${badge} bg-[var(--status-danger-bg)] text-[var(--status-danger)]`}>หมด</span>
                      : inCart ? <span className={`${badge} bg-[var(--status-success-bg)] text-[var(--status-success)]`}>ในตะกร้า {inCart.qty}</span>
                        : <span className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl border border-[var(--border)]"><Plus size={20} aria-hidden /></span>}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {step === 'products' && lines.length > 0 && (
        <div className="fixed inset-x-3.5 bottom-[calc(72px+env(safe-area-inset-bottom))] z-30">
          <button type="button" className={`${primary} shadow-lg`} disabled={busy} onClick={() => onStep('cart')}><ShoppingCart size={18} aria-hidden />{busy ? 'กำลังบันทึก…' : <>ตะกร้า {pieces} ชิ้น{total > 0 ? ` · ฿${baht(total)}` : ''}<ArrowRight size={16} aria-hidden /></>}</button>
        </div>
      )}
      {contextOpen && (
        <BottomSheet title="สาขาและคลัง" onClose={() => setContextOpen(false)}>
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
            <button type="button" className={primary} onClick={() => setContextOpen(false)}>เสร็จ</button>
          </div>
        </BottomSheet>
      )}
      {step === 'cart' && (
        <PhoneScreen
          key="cart"
          title={`ตะกร้า (${lines.length} รายการ)`}
          onClose={() => onStep('products')}
          bar={<button type="button" className={primary} disabled={busy || !cartReady} onClick={() => onStep('pay')}>
            {cartReady ? <>รับเงิน · ฿{baht(total)}<ArrowRight size={16} aria-hidden /></> : lines.every(lineReady) ? 'ยอดรวมต้องมากกว่าศูนย์' : 'กรอกราคาให้ครบ'}
          </button>}
        >
          {refusal}
          <fieldset disabled={busy} className="min-w-0">
            <ul className="grid gap-2.5">
              {lines.map((line, index) => (
                <CartLine key={line.productId || index} line={line} number={index + 1} item={itemOf(line)} onChange={(name, value) => setLine(index, name, value)} onRemove={() => removeLine(index)} />
              ))}
            </ul>
          </fieldset>
        </PhoneScreen>
      )}
      {step === 'pay' && (
        <PhoneScreen
          key="pay"
          title="รับเงิน"
          onClose={() => onStep('cart')}
          bar={<div className="grid w-full gap-1.5">
            {unsure && <UnsureSale onSaved={onSaleSaved} onNotSaved={onSureNotSaved} />}
            {/* In the bar, next to the button: the cashier cannot miss a refusal. */}
            {refusal}
            {(!branchId || !warehouseLocationId) && <p className="text-[12px] text-[var(--status-danger)]">กลับไปเลือกสาขาและคลังก่อน</p>}
            <button type="button" className={primary} disabled={!settled || unsure || checkoutBlocked({ busy, lines, branchId, warehouseLocationId, paymentMethod, receivedAmount }) || !lines.every(lineReady)} onClick={checkout}>
              {busy ? 'กำลังบันทึก…' : `บันทึกการขาย · ฿${baht(total)}`}
            </button>
          </div>}
        >
          {loadFailure}
          <fieldset disabled={busy} className="grid min-w-0 gap-3">
            <div className="text-center">
              <p className="text-[13px] text-muted">ยอดรวม</p>
              <p className="break-words text-[40px] font-extrabold leading-tight tabular-nums">฿{baht(total)}</p>
            </div>
            <div role="group" aria-label="ช่องทางชำระ" className="flex flex-wrap gap-1.5">
              {METHODS.map((method) => <button key={method} type="button" aria-pressed={paymentMethod === method} className={chip(paymentMethod === method)} onClick={() => setPaymentMethod(method)}>{METHOD_LABEL[method]}</button>)}
            </div>
            {cash ? (
              <>
                <Field label="รับเงินสด" type="number" inputMode="decimal" min="0" step="0.01" value={receivedAmount} onChange={(e) => setReceivedAmount(e.target.value)} />
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={chip(false)} onClick={() => setReceivedAmount(String(total))}>พอดี</button>
                  {quickCashAmounts(total).map((amount) => <button key={amount} type="button" className={chip(false)} onClick={() => setReceivedAmount(String(amount))}>฿{amount.toLocaleString('th-TH')}</button>)}
                </div>
                <div className={`${card} flex items-center justify-between gap-2`}>
                  <span className="font-bold">{short ? 'ยังขาด' : 'เงินทอน'}</span>
                  <span data-testid="pos-change" className={`text-[24px] font-extrabold tabular-nums ${short ? 'text-[var(--status-danger)]' : ''}`}>{receivedAmount === '' ? '—' : `฿${baht(Math.abs(change) / 100)}`}</span>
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
        </PhoneScreen>
      )}
    </div>
  )
}
