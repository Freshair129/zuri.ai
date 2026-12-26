'use client'

// @req FR-307 — move stock out of the selected location: a bottom sheet on a
//   phone, a centred dialog from 768px. One POST to the existing transfer API.
// @spec ADR-129 D2
// @tested tests/e2e/fr307-warehouse-console.spec.js

import { useState } from 'react'
import BottomSheet from '@/components/layouts/BottomSheet'
import { moveCheck, transferErrorText } from '@/modules/inventory/ui/warehouse-view'

const field = 'h-12 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-[16px]'

function Field({ label, problem, children }) {
  return (
    <label className="mt-3 grid gap-1 text-[13px] font-bold">
      {label}
      {children}
      {problem && <span role="alert" className="text-[12px] font-normal text-red-700">{problem}</span>}
    </label>
  )
}

export default function MoveSheet({ businessId, place, targets, initialProductId = '', placement, lock, onClose, onMoved }) {
  const [draft, setDraft] = useState({ productId: initialProductId || (place.items.length === 1 ? place.items[0].productId : ''), targetId: '', quantity: '', lotCode: '', serialText: '' })
  const [problems, setProblems] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // The request may have been applied: this sheet never sends it again.
  const [unconfirmed, setUnconfirmed] = useState(false)
  // `lock` belongs to the console: while a transfer is in flight nothing closes
  // this sheet, so a second one cannot be opened on stale figures and resent.
  const close = () => { if (!lock.current) onClose() }
  const items = place.items.filter((item) => item.onHand > 0)
  const item = items.find((row) => row.productId === draft.productId) ?? null
  const set = (name) => (event) => { setDraft((d) => ({ ...d, [name]: event.target.value })); setProblems({}); setError('') }

  async function submit(event) {
    event.preventDefault()
    if (lock.current || unconfirmed) return
    const check = moveCheck({ ...draft, item, sourceId: place.id })
    setProblems(check.problems)
    if (!check.body) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      let response
      try {
        response = await fetch('/api/inventory/transfers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ businessId, ...check.body }) })
      } catch {
        setUnconfirmed(true)
        return
      }
      // A gateway error can follow a transfer the server already committed.
      if (response.status >= 500) { setUnconfirmed(true); return }
      const result = await response.json().catch(() => ({}))
      if (!response.ok) { setError(transferErrorText(result.error, response.status)); return }
      onMoved(`ย้าย ${check.body.quantity} ${item.unit ?? ''} ${item.name ?? item.code} แล้ว`)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <BottomSheet title="ย้ายของ" placement={placement} onClose={close}>
      <p className="text-[12px] text-muted">จาก {place.code} {place.name} · ยอดรวมของร้านไม่เปลี่ยน</p>
      <form onSubmit={submit} noValidate>
        <fieldset disabled={busy || unconfirmed}>
          <Field label="สินค้า" problem={problems.item}>
            <select aria-label="สินค้า" className={field} value={draft.productId} onChange={set('productId')}>
              <option value="">เลือกสินค้า</option>
              {items.map((row) => <option key={row.productId} value={row.productId}>{row.code} · {row.name} ({row.onHand})</option>)}
            </select>
          </Field>
          <Field label="ไปจุด" problem={problems.targetId}>
            <select aria-label="ไปจุด" className={field} value={draft.targetId} onChange={set('targetId')}>
              <option value="">เลือกจุดปลายทาง</option>
              {targets.map((row) => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}
            </select>
          </Field>
          <Field label="จำนวน" problem={problems.quantity}>
            <input aria-label="จำนวน" className={field} inputMode="numeric" value={draft.quantity} onChange={set('quantity')} />
          </Field>
          {item?.trackingMode === 'LOT' && (
            <Field label="Lot (เว้นว่างได้)">
              <input aria-label="Lot" className={field} value={draft.lotCode} onChange={set('lotCode')} />
            </Field>
          )}
          {item?.trackingMode === 'SERIAL' && (
            <Field label="Serial (หนึ่งตัวต่อหนึ่งชิ้น)" problem={problems.serials}>
              <textarea aria-label="Serial" className={`${field} h-24 py-2`} value={draft.serialText} onChange={set('serialText')} />
            </Field>
          )}
        </fieldset>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        {unconfirmed && <p role="alert" className="mt-3 text-sm text-red-700">ยังยืนยันการย้ายไม่ได้ ปิดหน้านี้แล้วตรวจยอดก่อนย้ายอีกครั้ง</p>}
        <div className="mt-4 flex gap-2">
          <button type="button" className="btn h-12 flex-1" onClick={close} disabled={busy}>{unconfirmed ? 'ปิด' : 'ยกเลิก'}</button>
          <button type="submit" className="btn btn-primary h-12 flex-1" disabled={busy || unconfirmed}>{busy ? 'กำลังย้าย…' : 'ยืนยันย้าย'}</button>
        </div>
      </form>
    </BottomSheet>
  )
}
