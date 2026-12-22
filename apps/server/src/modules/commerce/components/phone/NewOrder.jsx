'use client'

// @req FR-299 — below 768px a new order is two steps: product lines as cards
//   with a sticky total, then source, the rarely used fields folded away, and
//   "create and receive payment" or "keep as a draft". What was typed lives in
//   the page, so it survives moving between steps and a refused save.
// @req FR-166 — the price of a line is always typed by the user.
// @spec ADR-125 D5, D6 (and open item 3: creating never confirms the order)
// @tested tests/unit/commerce-new-order.test.js, tests/e2e/fr299-mobile-new-order.spec.js

import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronDown, Minus, Plus, Search, X } from 'lucide-react'
import BottomSheet from '@/components/layouts/BottomSheet'
import PhoneScreen from '@/components/phone/PhoneScreen'
import { SALES_ORDER_ORIGINS } from '@/lib/validation/enums'
import { ORIGIN_LABEL, baht } from '@/lib/commerce-orders-view'
import {
  addManualLine, addProductLine, draftTotal, lineCorrections, lineTotal, linesReady,
  orderDiscountCorrection, phoneLines, removeLine,
} from '@/lib/commerce-new-order'

const card = 'rounded-2xl border border-[var(--border)] bg-white p-3'
const input = 'h-[48px] w-full min-w-0 rounded-xl border bg-white px-3 text-[16px]'
const border = (bad) => (bad ? 'border-[var(--status-danger)]' : 'border-[var(--border)]')
const square = 'grid h-[48px] w-[44px] shrink-0 place-items-center'
const noSpin = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none'
// The walk-in counter comes first, as designed; the rest follow the registry.
const ORIGINS = ['WALK_IN', ...SALES_ORDER_ORIGINS.filter((origin) => origin !== 'WALK_IN')]

function Correction({ id, text }) {
  return text ? <p id={id} className="mt-1 text-[12px] font-semibold text-[var(--status-danger)]">{text}</p> : null
}

/** aria wiring for a field that may carry a correction. */
const described = (id, text) => ({ 'aria-invalid': Boolean(text), 'aria-describedby': text ? id : undefined })

export function LineCard({ line, index, number, product, revealed, onChange, onRemove }) {
  const [showDiscount, setShowDiscount] = useState(false)
  const corrections = lineCorrections(line)
  // A missing price is said as soon as the line is about something; the rest once typed or asked for.
  const priceSaid = revealed || line.productId || line.description || line.unitPrice !== ''
  const said = {
    description: revealed ? corrections.description : '',
    qty: corrections.qty,
    unitPrice: priceSaid ? corrections.unitPrice : '',
    discount: corrections.discount,
  }
  const id = (name) => `phone-line-${index}-${name}`
  const qty = Math.floor(Number(line.qty) || 0)
  const set = (name) => (event) => onChange(name, event.target.value)
  return (
    <li data-testid="new-order-line" className={card}>
      <div className="flex items-start gap-2">
        {line.productId ? (
          <div className="min-w-0 flex-1">
            <p className="break-words text-[14px] font-bold">{line.description || product?.name || product?.code || 'สินค้า (SKU)'}</p>
            {product?.code && <p className="break-all text-[12px] text-muted">{product.code}{product.unit ? ` · ${product.unit}` : ''}</p>}
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            <input className={`${input} ${border(said.description)}`} aria-label={`รายการ ${number}`} placeholder="ชื่อรายการ" maxLength={300} value={line.description} onChange={set('description')} {...described(id('description'), said.description)} />
            <Correction id={id('description')} text={said.description} />
          </div>
        )}
        <button type="button" aria-label={`ลบรายการ ${number}`} onClick={onRemove} className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl text-muted"><X size={20} aria-hidden /></button>
      </div>
      <div className="mt-2 flex items-start gap-2">
        <div className="flex shrink-0 items-center rounded-xl border border-[var(--border)]">
          <button type="button" className={square} aria-label={`ลดจำนวน ${number}`} disabled={qty <= 1} onClick={() => onChange('qty', String(qty - 1))}><Minus size={18} aria-hidden /></button>
          <input className={`h-[46px] w-[48px] bg-transparent text-center text-[16px] font-bold tabular-nums ${noSpin}`} aria-label={`จำนวน ${number}`} type="number" inputMode="numeric" min="1" step="1" value={line.qty} onChange={set('qty')} {...described(id('qty'), said.qty)} />
          <button type="button" className={square} aria-label={`เพิ่มจำนวน ${number}`} onClick={() => onChange('qty', String(Math.max(0, qty) + 1))}><Plus size={18} aria-hidden /></button>
        </div>
        <label className={`flex h-[48px] min-w-0 flex-1 items-center gap-1 rounded-xl border px-2 ${border(said.unitPrice)}`}>
          <span className="shrink-0 text-[12px] text-muted">฿/หน่วย</span>
          <input className={`h-full w-full min-w-0 bg-transparent text-right text-[16px] tabular-nums ${noSpin}`} aria-label={`ราคา ${number}`} type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={line.unitPrice} onChange={set('unitPrice')} {...described(id('unitPrice'), said.unitPrice)} />
        </label>
      </div>
      <Correction id={id('qty')} text={said.qty} />
      <Correction id={id('unitPrice')} text={said.unitPrice} />
      {(showDiscount || line.discount) ? (
        <div className="mt-2">
          <label className="mb-1 block text-[12px] font-bold" htmlFor={id('discount-input')}>ส่วนลดรายการนี้ (฿)</label>
          <input id={id('discount-input')} className={`${input} ${border(said.discount)}`} aria-label={`ส่วนลด ${number}`} type="number" inputMode="decimal" min="0" step="0.01" value={line.discount} onChange={set('discount')} {...described(id('discount'), said.discount)} />
          <Correction id={id('discount')} text={said.discount} />
        </div>
      ) : null}
      <div className="mt-1 flex min-h-[44px] items-center justify-between gap-2">
        {showDiscount || line.discount ? <span /> : <button type="button" className="min-h-[44px] text-[12px] font-semibold text-muted underline" onClick={() => setShowDiscount(true)}>ใส่ส่วนลดรายการ</button>}
        <p className="text-[12px] text-muted">รวม <span className="text-[14px] font-bold tabular-nums text-[var(--text)]">฿{baht(lineTotal(line))}</span></p>
      </div>
    </li>
  )
}

export function ProductPicker({ products, lines, onPick, onClose }) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const found = products.filter((p) => !needle || `${p.code} ${p.name ?? ''}`.toLowerCase().includes(needle))
  return (
    <BottomSheet title="เพิ่มสินค้า" onClose={onClose}>
      <input className={`${input} border-[var(--border)]`} aria-label="ค้นหาสินค้า (SKU)" placeholder="ค้นหาชื่อหรือรหัสสินค้า" value={query} onChange={(e) => setQuery(e.target.value)} />
      {found.length === 0 && <p className="mt-3 text-[13px] text-muted">{products.length === 0 ? 'ไม่มีสินค้าให้เลือก ใช้ “รายการระบุเอง” แทน' : 'ไม่พบสินค้า ลองคำค้นอื่น หรือใช้ “รายการระบุเอง”'}</p>}
      <ul className="mt-2 min-h-[30dvh]">
        {found.map((p) => {
          const on = lines.find((l) => l.productId === p.id)
          return (
            <li key={p.id} className="border-t border-[var(--border)] first:border-t-0">
              <button type="button" className="flex min-h-[52px] w-full items-center gap-2 py-2 text-left" onClick={() => onPick(p.id)}>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[14px] font-bold">{p.name || p.code}</span>
                  <span className="block break-all text-[12px] text-muted">{p.code}</span>
                </span>
                {on && <span className="shrink-0 text-[12px] text-muted">ในออเดอร์ ×{on.qty}</span>}
                <Plus size={18} aria-hidden className="shrink-0" />
              </button>
            </li>
          )
        })}
      </ul>
    </BottomSheet>
  )
}

function Fold({ label, value, open, onToggle, children }) {
  return (
    <div className="border-t border-[var(--border)] first:border-t-0">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-[52px] w-full items-center gap-2 py-2 text-left">
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-bold">{label}</span>
          <span className="block truncate text-[12px] text-muted">{value}</span>
        </span>
        <ChevronDown size={16} aria-hidden className={open ? 'rotate-180' : ''} />
      </button>
      {open && <div className="pb-3">{children}</div>}
    </div>
  )
}

export default function NewOrder({
  step, onStep, form, setForm, lines, setLines, products, conversations, busy, notices,
  picking, setPicking, unsure, onSureNotSaved, onClose, onCreate,
}) {
  const [revealed, setRevealed] = useState(false)
  const [asked, setAsked] = useState(0)
  const [folds, setFolds] = useState({})
  const topRef = useRef(null)
  const shown = phoneLines(lines)
  const ready = linesReady(lines)
  const total = draftTotal(lines, form.discount)
  const discountError = orderDiscountCorrection(form.discount)
  const set = (name) => (event) => setForm((f) => ({ ...f, [name]: event.target.value }))
  const toggle = (name) => () => setFolds((f) => ({ ...f, [name]: !f[name] }))
  const conversationName = (c) => `${c.customer?.displayName ?? c.id} · ${c.channel}`
  const conversation = conversations.find((c) => c.id === form.conversationId)
  const nameOf = (line) => line.description || products.find((p) => p.id === line.productId)?.name || products.find((p) => p.id === line.productId)?.code || 'สินค้า (SKU)'

  useEffect(() => { topRef.current?.scrollIntoView({ block: 'start' }) }, [step])
  // "ถัดไป" with something missing takes the person to the first field that needs it.
  useEffect(() => {
    if (asked) topRef.current?.parentElement?.querySelector('[aria-invalid="true"]')?.focus()
  }, [asked])

  const next = () => {
    if (ready) { onStep(2); return }
    setRevealed(true)
    setAsked((n) => n + 1)
  }

  const blocked = busy || unsure || !ready || Boolean(discountError)
  const bar = step === 1 ? (
    <div className="flex w-full items-center gap-3">
      <p className="min-w-0 flex-1">
        <span className="block text-[12px] text-muted">{shown.length} รายการ</span>
        <span data-testid="new-order-total" className="block text-[18px] font-extrabold tabular-nums">฿{baht(total)}</span>
      </p>
      <button type="button" className={`btn btn-primary flex h-[48px] min-w-[132px] items-center justify-center gap-1.5 ${ready ? '' : 'opacity-50'}`} disabled={busy || shown.length === 0} onClick={next}>ถัดไป<ArrowRight size={16} aria-hidden /></button>
    </div>
  ) : (
    <div className="grid w-full gap-1.5">
      {unsure && (
        <div role="alert" className="text-[12px]">
          <p className="font-semibold text-[var(--status-danger)]">ยังไม่ทราบว่าออเดอร์ถูกบันทึกแล้วหรือไม่ ปิดหน้านี้ไปดูรายการออเดอร์ก่อน ข้อมูลที่กรอกยังอยู่</p>
          <button type="button" className="btn mt-1.5 h-[44px] w-full" onClick={onSureNotSaved}>ตรวจแล้วไม่มีออเดอร์นี้ ให้สร้างอีกครั้ง</button>
        </div>
      )}
      {!unsure && !ready && <p className="text-[12px] text-muted">กลับไปขั้น 1 เพื่อแก้รายการที่ยังไม่ครบ</p>}
      <button type="button" className="btn btn-primary h-[48px] w-full" disabled={blocked} onClick={() => onCreate(true)}>สร้างออเดอร์และรับชำระ</button>
      <button type="button" className="btn h-[44px] w-full !border-transparent" disabled={blocked} onClick={() => onCreate(false)}>สร้างเป็นร่างไว้ก่อน</button>
    </div>
  )

  return (
    <PhoneScreen
      title="ออเดอร์ใหม่"
      subtitle={step === 1 ? 'ขั้น 1 จาก 2 · เลือกรายการ' : 'ขั้น 2 จาก 2 · ตรวจและสร้าง'}
      closeLabel={step === 1 ? 'ปิด' : 'ย้อนกลับ'}
      onClose={step === 1 ? onClose : () => onStep(1)}
      bar={bar}
    >
      <div ref={topRef} />
      {notices}
      <fieldset disabled={busy} className="grid min-w-0 gap-2.5">
        {step === 1 ? (
          <>
            <button type="button" className={`${input} flex items-center gap-2 border-[var(--border)] text-left text-muted`} onClick={() => setPicking(true)}>
              <Search size={18} aria-hidden />ค้นหาสินค้า (SKU)
            </button>
            {shown.length === 0 && <p className="text-[13px] text-muted">ยังไม่มีรายการ เพิ่มสินค้าหรือรายการระบุเองก่อน</p>}
            <ul className="grid gap-2.5">
              {shown.map(({ line, index }, position) => (
                <LineCard
                  key={index}
                  line={line}
                  index={index}
                  number={position + 1}
                  product={products.find((p) => p.id === line.productId)}
                  revealed={revealed}
                  onChange={(name, value) => setLines((ls) => ls.map((l, i) => (i === index ? { ...l, [name]: value } : l)))}
                  onRemove={() => setLines((ls) => removeLine(ls, index))}
                />
              ))}
            </ul>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn flex h-[48px] items-center justify-center gap-1.5" onClick={() => setPicking(true)}><Plus size={16} aria-hidden />เพิ่มสินค้า</button>
              <button type="button" className="btn flex h-[48px] items-center justify-center gap-1.5" onClick={() => setLines(addManualLine)}><Plus size={16} aria-hidden />รายการระบุเอง</button>
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="mb-1 text-[12px] font-bold">ที่มา</p>
              <div role="group" aria-label="ที่มา" className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-mid)] p-1">
                {ORIGINS.map((origin) => {
                  const chosen = (form.conversationId ? 'CHAT' : form.origin) === origin
                  return (
                    <button key={origin} type="button" aria-pressed={chosen} disabled={Boolean(form.conversationId) && !chosen} onClick={() => setForm((f) => ({ ...f, origin }))} className={`h-[44px] rounded-lg text-[14px] font-bold ${chosen ? 'bg-white shadow-sm' : 'text-muted'}`}>{ORIGIN_LABEL[origin]}</button>
                  )
                })}
              </div>
              {form.conversationId && <p className="mt-1 text-[12px] text-muted">ผูกบทสนทนาแล้ว ที่มาจึงเป็น “แชท”</p>}
            </div>
            <div className={`${card} py-0`}>
              <Fold label="บทสนทนากับลูกค้า" value={conversation ? conversationName(conversation) : 'ไม่ผูก — ผูกแล้วที่มาเป็น “แชท”'} open={Boolean(folds.conversation)} onToggle={toggle('conversation')}>
                <select className={`${input} border-[var(--border)]`} aria-label="บทสนทนา" value={form.conversationId} onChange={set('conversationId')}>
                  <option value="">— ไม่ผูกบทสนทนา —</option>
                  {conversations.map((c) => <option key={c.id} value={c.id}>{conversationName(c)}</option>)}
                </select>
              </Fold>
              <Fold label="ส่วนลดทั้งออเดอร์" value={form.discount ? `฿${form.discount}` : 'เพิ่ม'} open={Boolean(folds.discount || discountError)} onToggle={toggle('discount')}>
                <input className={`${input} ${border(discountError)}`} aria-label="ส่วนลดทั้งออเดอร์" type="number" inputMode="decimal" min="0" step="0.01" value={form.discount} onChange={set('discount')} {...described('phone-order-discount', discountError)} />
                <Correction id="phone-order-discount" text={discountError} />
              </Fold>
              <Fold label="หมายเหตุ" value={form.notes || 'เพิ่ม'} open={Boolean(folds.notes)} onToggle={toggle('notes')}>
                <input className={`${input} border-[var(--border)]`} aria-label="หมายเหตุ" maxLength={2000} value={form.notes} onChange={set('notes')} />
              </Fold>
            </div>
            <section className={card} aria-label="สรุปรายการ">
              <h3 className="text-[14px] font-extrabold">รายการ ({shown.length})</h3>
              <ul>
                {shown.map(({ line, index }) => (
                  <li key={index} className="mt-1.5 flex items-start gap-2 text-[14px]">
                    <span className="min-w-0 flex-1 break-words">{nameOf(line)} <span className="text-[12px] text-muted">× {line.qty}</span></span>
                    <span className="font-bold tabular-nums">฿{baht(lineTotal(line))}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-2.5 flex items-baseline justify-between border-t border-[var(--border)] pt-2.5">
                <span className="text-[14px] font-bold">ยอดรวม</span>
                <span data-testid="new-order-total" className="text-[20px] font-extrabold tabular-nums">฿{baht(total)}</span>
              </div>
            </section>
            <p className="text-[12px] text-muted">รหัสออเดอร์ ORD-ปีเดือนวัน-ลำดับ ออกให้อัตโนมัติ</p>
          </>
        )}
      </fieldset>
      {step === 1 && picking && (
        <ProductPicker products={products} lines={lines} onClose={() => setPicking(false)} onPick={(productId) => { setLines((ls) => addProductLine(ls, productId)); setPicking(false) }} />
      )}
    </PhoneScreen>
  )
}
