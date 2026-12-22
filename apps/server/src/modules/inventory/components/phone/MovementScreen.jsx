'use client'

// @req FR-299 — a goods receipt (and, through the same layout, an issue or an
//   adjustment) as one phone form: 48px inputs with 16px text, the label above,
//   the correction below, a before → after figure and a sticky action bar.
// @req FR-155, FR-204 — it writes through the existing movement route; the unit
//   list and base-quantity preview are the desktop form's own.
//   A lot-named receipt may carry the lot's expiry date (ADR-125 open item 2).
// @spec ADR-125 D5, D6 — presentation; the expiry rules are the server's.
// @tested tests/unit/inventory-phone.test.js, tests/e2e/fr299-mobile-inventory.spec.js

import { useState } from 'react'
import { Minus, Package, Plus } from 'lucide-react'
import PhoneScreen from '@/components/phone/PhoneScreen'
import { unitLabelTh } from '@/lib/presentation/labels-th'
import { unitsFor } from '@/modules/inventory/ui/sku-console'
import {
  MOVEMENT_QUANTITY_LABEL,
  MOVEMENT_TITLE,
  MOVEMENT_VERB,
  filterProducts,
  movementCheck,
  serialList,
} from '@/modules/inventory/ui/stock-phone-view'

export const emptyDraft = (kind = 'RECEIPT') => ({ kind, productId: '', quantity: '', unit: '', lotCode: '', expiresAt: '', serialText: '', reference: '', showReference: false, attempted: false })

const input = 'h-[48px] w-full rounded-xl border bg-white px-3 text-[16px]'
const box = 'rounded-2xl border border-[var(--border)] bg-white'

function Field({ id, label, problem, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] font-bold">{label}</label>
      {children}
      {problem
        ? <p id={`${id}-problem`} className="mt-1 text-[13px] text-[var(--status-danger)]">{problem}</p>
        : hint && <p className="mt-1 text-[12px] text-muted">{hint}</p>}
    </div>
  )
}

/** Choose the SKU the movement is about. */
export function ProductPicker({ products, onPick }) {
  const [query, setQuery] = useState('')
  const rows = filterProducts(products, { query })
  return (
    <>
      <Field id="movement-search" label="เลือกสินค้า">
        <input id="movement-search" type="search" className={`${input} border-[var(--border)]`} placeholder="ชื่อหรือรหัส SKU" value={query} onChange={(event) => setQuery(event.target.value)} />
      </Field>
      <ul aria-label="เลือกสินค้า" className="mt-2.5 grid gap-2">
        {rows.map((p) => (
          <li key={p.productId}>
            <button type="button" onClick={() => onPick(p.productId)} className={`${box} flex min-h-[56px] w-full items-center gap-2 p-3 text-left`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold">{p.name || p.code}</span>
                <span className="block truncate text-[12px] text-muted">{p.code}</span>
              </span>
              <span className="shrink-0 text-[13px] text-muted">คงเหลือ {p.onHand} {unitLabelTh(p.unit)}</span>
            </button>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="mt-4 text-center text-[14px] text-muted">ไม่มีสินค้าแบบนับสต๊อกที่ตรงกับคำค้น</p>}
    </>
  )
}

export default function MovementScreen({ draft, setDraft, products, conversions, busy, notices, picking, onPicking, onSave, onClose }) {
  const { kind } = draft
  const product = products.find((p) => p.productId === draft.productId) ?? null
  const units = unitsFor(product, conversions)
  const unit = units.some((u) => u.unit === draft.unit) ? draft.unit : (product?.unit ?? '')
  const check = movementCheck({ product, kind, quantity: draft.quantity, unit, conversions, lotCode: draft.lotCode, expiresAt: draft.expiresAt, serialText: draft.serialText })
  // A correction shows once the person has tried to save, or typed into that field.
  const shown = (field, value) => (draft.attempted || String(value).trim() ? check.problems[field] : undefined)
  const set = (name, value) => setDraft((d) => ({ ...d, [name]: value }))
  const bind = (name, id, problem) => ({
    id,
    value: draft[name],
    onChange: (event) => set(name, event.target.value),
    'aria-invalid': problem ? true : undefined,
    'aria-describedby': problem ? `${id}-problem` : undefined,
    className: `${input} ${problem ? 'border-[var(--status-danger)]' : 'border-[var(--border)]'}`,
  })
  // @req FR-155 — the date belongs to a lot, so it shows only where one is named.
  const takesExpiry = kind === 'RECEIPT' && product !== null && product.trackingMode !== 'NONE'
  const step = (by) => set('quantity', String((Number.parseInt(draft.quantity, 10) || 0) + by))
  const choosing = picking || !product
  const save = () => {
    set('attempted', true)
    if (Object.keys(check.problems).length) return
    const serialNos = product.trackingMode === 'SERIAL' ? serialList(draft.serialText) : []
    onSave({
      productId: product.productId,
      kind,
      quantity: Number(draft.quantity),
      ...(unit && unit !== product.unit ? { unit } : {}),
      ...(product.trackingMode !== 'NONE' && draft.lotCode.trim() ? { lotCode: draft.lotCode.trim() } : {}),
      ...(takesExpiry && draft.lotCode.trim() && draft.expiresAt ? { expiresAt: draft.expiresAt } : {}),
      ...(serialNos.length ? { serialNos } : {}),
      ...(draft.reference.trim() ? { reference: draft.reference.trim() } : {}),
    })
  }

  const unitText = unitLabelTh(product?.unit)
  const amount = check.base === null ? '' : ` ${kind === 'ADJUSTMENT' && check.delta > 0 ? '+' : ''}${check.base} ${unitText}`
  const quantityProblem = shown('quantity', draft.quantity)
  const lotProblem = shown('lotCode', draft.lotCode)
  const serialProblem = shown('serials', draft.serialText)
  const expiryProblem = shown('expiresAt', draft.expiresAt)

  return (
    <PhoneScreen
      title={MOVEMENT_TITLE[kind]}
      closeLabel="ปิด"
      onClose={onClose}
      bar={choosing ? null : <button type="button" className="btn btn-primary h-[48px] w-full" disabled={busy} onClick={save}>{`บันทึก${MOVEMENT_VERB[kind]}${amount}`}</button>}
    >
      {notices}
      {choosing
        ? <ProductPicker products={products} onPick={(productId) => { if (productId !== draft.productId) setDraft((d) => ({ ...emptyDraft(d.kind), productId })); onPicking(false) }} />
        : (
          <div className="grid gap-3">
            <div className={`${box} flex items-center gap-2.5 p-3`}>
              <span className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-xl bg-[var(--brand-surface)] text-[var(--brand-dark)]"><Package size={20} aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold">{product.name || product.code}</span>
                <span className="block truncate text-[12px] text-muted">{product.code} · คงเหลือ {product.onHand} {unitText}</span>
              </span>
              <button type="button" className="btn h-[44px] shrink-0" onClick={() => onPicking(true)}>เปลี่ยน</button>
            </div>

            <div>
              <Field id="movement-quantity" label={MOVEMENT_QUANTITY_LABEL[kind]} problem={quantityProblem}>
                <div className="flex gap-2">
                  <button type="button" aria-label="ลดจำนวน" className="btn grid h-[48px] w-[48px] shrink-0 place-items-center !p-0" onClick={() => step(-1)}><Minus size={18} aria-hidden /></button>
                  <input type="number" inputMode={kind === 'ADJUSTMENT' ? undefined : 'numeric'} step="1" {...bind('quantity', 'movement-quantity', quantityProblem)} />
                  <button type="button" aria-label="เพิ่มจำนวน" className="btn grid h-[48px] w-[48px] shrink-0 place-items-center !p-0" onClick={() => step(1)}><Plus size={18} aria-hidden /></button>
                </div>
              </Field>
              {units.length > 1 && (
                <div role="group" aria-label="หน่วย" className="mt-2 flex flex-wrap gap-2">
                  {units.map((u) => (
                    <button key={u.unit} type="button" aria-pressed={unit === u.unit} onClick={() => set('unit', u.unit)} className={`min-h-[44px] flex-1 rounded-xl border px-3 text-[14px] font-bold ${unit === u.unit ? 'border-[var(--brand)] bg-[var(--brand-surface)]' : 'border-[var(--border)] bg-white text-muted'}`}>
                      {u.factor === 1 ? unitLabelTh(u.unit) : `${unitLabelTh(u.unit)} (${u.factor})`}
                    </button>
                  ))}
                </div>
              )}
              {check.base !== null && (
                <div data-testid="movement-preview" className={`mt-2 flex flex-wrap items-center gap-x-3 rounded-xl px-3 py-2 text-[14px] font-bold ${product.onHand + check.delta < 0 ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]' : 'bg-[var(--status-success-bg)] text-[var(--status-success)]'}`}>
                  <span className="min-w-0 flex-1">= {Math.abs(check.base)} {unitText}</span>
                  <span>คงเหลือ {product.onHand} → {product.onHand + check.delta}{product.onHand + check.delta < 0 && ' (ไม่พอ)'}</span>
                </div>
              )}
            </div>

            {product.trackingMode !== 'NONE' && (
              <Field
                id="movement-lot"
                label={product.trackingMode === 'LOT' && kind === 'RECEIPT' ? 'Lot' : 'Lot (ถ้ามี)'}
                problem={lotProblem}
                hint={kind === 'ISSUE' ? 'เว้นว่างได้ ระบบตัดล็อตที่หมดอายุก่อน' : 'ตามเลขบนฉลากสินค้า'}
              >
                <input type="text" autoCapitalize="characters" autoComplete="off" {...bind('lotCode', 'movement-lot', lotProblem)} />
              </Field>
            )}
            {takesExpiry && (
              <Field
                id="movement-expiry"
                label="วันหมดอายุ (ถ้ามี)"
                problem={expiryProblem}
                hint="ตามฉลาก · Lot ที่ยังไม่มีวันหมดอายุจะบันทึกวันนี้ให้ ถ้า Lot มีวันอื่นอยู่แล้ว ระบบจะไม่รับเข้า"
              >
                <input type="date" {...bind('expiresAt', 'movement-expiry', expiryProblem)} />
              </Field>
            )}
            {product.trackingMode === 'SERIAL' && (
              <Field id="movement-serials" label="Serial" problem={serialProblem} hint="หนึ่งตัวต่อหนึ่งหน่วย คั่นด้วยช่องว่าง จุลภาค หรือขึ้นบรรทัดใหม่">
                <textarea rows={3} {...bind('serialText', 'movement-serials', serialProblem)} style={{ height: 'auto', paddingTop: 10 }} />
              </Field>
            )}
            {draft.showReference || draft.reference
              ? (
                <Field id="movement-reference" label="อ้างอิง (PO / ใบส่งของ)">
                  <input type="text" autoComplete="off" maxLength={200} {...bind('reference', 'movement-reference')} />
                </Field>
              )
              : (
                <button type="button" onClick={() => set('showReference', true)} className={`${box} flex min-h-[48px] items-center gap-2 px-3 text-left`}>
                  <span className="min-w-0 flex-1 text-[14px] font-bold">อ้างอิง (PO / ใบส่งของ)</span>
                  <span className="text-[12px] text-muted">เพิ่ม</span>
                  <Plus size={16} aria-hidden className="text-muted" />
                </button>
              )}
          </div>
        )}
    </PhoneScreen>
  )
}
