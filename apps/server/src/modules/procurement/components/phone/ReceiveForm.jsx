'use client'

// @req FR-299 — the one phone receive form, opened from a purchase order and
//   from the receipts tab: one card per outstanding line and a sticky save.
// @req FR-165 — a quantity is never filled in without the user's action
//   ("รับครบ N" is that action); lot and expiry for a LOT SKU, serials for a
//   SERIAL one.
// @req FR-196 — self-receipt is an explicit tick for this receipt only.
// @spec ADR-125 D5, D7 — presentation only: state and the write stay in the page.
// @tested tests/e2e/fr299-mobile-procurement.spec.js

import PhoneScreen from '@/components/phone/PhoneScreen'
import { Feedback } from '@/components/phone/PhoneNotices'
import { procurementFailureDetail, receiveQtyProblem } from '@/lib/procurement-view'
import { PendingWrite, UnsureReceipt } from '../UnsureWrite'
import { card, input, link, primary } from './phone-ui'

const FORM_ID = 'phone-receive-form'

function Field({ label, name, problem, ...props }) {
  return (
    <label className="grid gap-1 text-[12px] font-bold">
      {label}
      <input className={`${input} ${problem ? '!border-[var(--status-danger)]' : ''}`} aria-label={name || label} aria-invalid={Boolean(problem)} {...props} />
      {problem && <span className="font-semibold text-[var(--status-danger)]">{problem}</span>}
    </label>
  )
}

export default function ReceiveForm({
  code, lines, values, onChange, reference, onReference, notes, onNotes, attested, onAttest,
  busy, unsure, waiting, onSaved, onNotSaved, error, onReload, onSubmit, onClose,
}) {
  const problems = lines.map((line) => receiveQtyProblem(values[line.id]?.qty, line.outstandingQty))
  const ready = !problems.some(Boolean) && lines.some((line) => Number(values[line.id]?.qty) > 0)
  return (
    <PhoneScreen
      title={`รับของ · ${code}`}
      onClose={onClose}
      bar={<div className="grid w-full gap-1.5">
        {waiting && <PendingWrite />}
        {unsure && <UnsureReceipt code={code} onSaved={onSaved} onNotSaved={onNotSaved} />}
        {/* In the bar, next to the button: a refusal cannot be missed. */}
        <Feedback error={unsure ? '' : error} errorTitle="บันทึกรับของไม่สำเร็จ" onReload={onReload} detail={procurementFailureDetail} />
        <button type="submit" form={FORM_ID} className={primary} disabled={busy || unsure || waiting || !ready}>{busy ? 'กำลังบันทึก…' : 'บันทึกรับของ'}</button>
      </div>}
    >
      <form id={FORM_ID} onSubmit={onSubmit}>
        <fieldset disabled={busy} className="grid min-w-0 gap-2.5">
          {lines.map((line, index) => {
            const value = values[line.id] || {}
            const bind = (name) => ({ value: value[name] ?? '', onChange: (event) => onChange(line.id, name, event.target.value) })
            const tracking = line.product?.counted ? line.product.trackingMode : null
            return (
              <div key={line.id} className={`${card} grid gap-2`}>
                <div>
                  <p className="break-words text-[14px] font-bold">{line.description}</p>
                  <p className="text-[12px] text-muted">ค้างรับ {line.outstandingQty}</p>
                </div>
                <Field label="จำนวนรับ" name={`จำนวนรับ ${line.description}`} problem={problems[index]} type="number" inputMode="numeric" min="0" max={line.outstandingQty} step="1" {...bind('qty')} />
                <button type="button" className={`${link} -my-1`} onClick={() => onChange(line.id, 'qty', String(line.outstandingQty))}>รับครบ {line.outstandingQty}</button>
                {tracking === 'LOT' && <>
                  <Field label="Lot" name={`Lot ${line.description}`} {...bind('lotCode')} />
                  <Field label="วันหมดอายุ" name={`วันหมดอายุ ${line.description}`} type="date" {...bind('expiresAt')} />
                </>}
                {tracking === 'SERIAL' && <Field label="Serial (คั่นด้วยจุลภาค)" name={`Serial ${line.description}`} {...bind('serialNos')} />}
              </div>
            )
          })}
          {lines.length === 0 && <p className={`${card} text-[14px] text-muted`}>ไม่มีรายการที่รับได้</p>}
          <Field label="เลขที่ใบส่งของ" maxLength={100} value={reference} onChange={(event) => onReference(event.target.value)} />
          {onNotes && <Field label="หมายเหตุ" maxLength={2000} value={notes} onChange={(event) => onNotes(event.target.value)} />}
          <label className="flex min-h-[44px] items-start gap-2.5 py-1 text-[13px]">
            <input type="checkbox" className="mt-0.5 h-[22px] w-[22px] shrink-0" aria-label={`ยืนยันรับของใบสั่งซื้อ ${code} ด้วยตนเอง`} checked={attested} onChange={(event) => onAttest(event.target.checked)} />
            <span>ฉันสร้างใบสั่งซื้อ {code} และยืนยันรับของด้วยตนเองสำหรับครั้งนี้ การเลือกนี้ใช้กับใบรับของครั้งนี้เท่านั้นและบันทึกไว้ในประวัติ</span>
          </label>
        </fieldset>
      </form>
    </PhoneScreen>
  )
}
