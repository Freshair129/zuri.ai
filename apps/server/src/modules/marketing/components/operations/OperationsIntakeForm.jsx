'use client'

// @req FR-162 — new Intake captures only Marketing-owned request fields and
// leaves PM/CRM/Commerce/provider writes to their owner contracts.
// @spec SDD-089, SEC-001
// @tested tests/unit/marketing/marketing-operations-ui.test.js

import { useState } from 'react'
import { Card } from '@/components/ui'

const initial = (value = {}) => ({
  title: value.title || '',
  capability: value.capability || '',
  objective: value.objective || '',
  requiredAt: value.requiredAt ? String(value.requiredAt).slice(0, 10) : '',
  evidenceReference: value.evidenceReference || '',
  responsibleOwnerId: value.responsibleOwnerId || '',
})

export default function OperationsIntakeForm({ value, busy = false, submitLabel = 'บันทึกคำของาน', onSubmit, onCancel }) {
  const [fields, setFields] = useState(() => initial(value))
  const [error, setError] = useState(null)
  const set = (key, next) => setFields((current) => ({ ...current, [key]: next }))
  const submit = async (event) => {
    event.preventDefault()
    setError(null)
    try {
      await onSubmit({
        ...fields,
        requiredAt: fields.requiredAt ? new Date(`${fields.requiredAt}T00:00:00.000Z`).toISOString() : null,
        evidenceReference: fields.evidenceReference || null,
        responsibleOwnerId: fields.responsibleOwnerId || null,
      })
    } catch (requestError) {
      setError(requestError.message)
    }
  }
  return <Card data-testid="marketing-operations-intake-form" className="max-w-3xl">
    <form className="grid gap-4" onSubmit={submit}>
      <label><span className="mb-1 block text-xs font-semibold">ชื่อคำขอ</span><input className="input" required maxLength={200} value={fields.title} onChange={(event) => set('title', event.target.value)} placeholder="ปรับหน้าแลนดิ้งต้อนรับฤดูใบไม้ร่วง" /></label>
      <label><span className="mb-1 block text-xs font-semibold">เจ้าของความสามารถ</span><input className="input" required maxLength={100} value={fields.capability} onChange={(event) => set('capability', event.target.value)} placeholder="เว็บไซต์และการเพิ่มอัตราเปลี่ยนเป็นลูกค้า" /></label>
      <label><span className="mb-1 block text-xs font-semibold">วัตถุประสงค์ทางธุรกิจ</span><textarea className="input min-h-28" required maxLength={4000} value={fields.objective} onChange={(event) => set('objective', event.target.value)} placeholder="คำขอนี้ควรช่วยให้เกิดผลลัพธ์อะไร" /></label>
      <div className="grid gap-4 md:grid-cols-2">
        <label><span className="mb-1 block text-xs font-semibold">วันที่ต้องการ</span><input className="input" type="date" value={fields.requiredAt} onChange={(event) => set('requiredAt', event.target.value)} /></label>
        <label><span className="mb-1 block text-xs font-semibold">รหัสผู้รับผิดชอบ <span className="font-normal text-muted">(ไม่บังคับ)</span></span><input className="input" maxLength={100} value={fields.responsibleOwnerId} onChange={(event) => set('responsibleOwnerId', event.target.value)} placeholder="รหัสบุคคล (UUID)" /></label>
      </div>
      <label><span className="mb-1 block text-xs font-semibold">หลักฐานอ้างอิง <span className="font-normal text-muted">(ไม่บังคับ)</span></span><input className="input" maxLength={4000} value={fields.evidenceReference} onChange={(event) => set('evidenceReference', event.target.value)} placeholder="รายงานวิเคราะห์ บรีฟ หรือลิงก์ต้นทาง" /></label>
      {error && <p role="alert" className="rounded-lg bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger)]">{error}</p>}
      <div className="flex flex-wrap gap-2"><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'กำลังบันทึก…' : submitLabel}</button>{onCancel && <button className="btn" type="button" onClick={onCancel} disabled={busy}>ยกเลิก</button>}</div>
    </form>
  </Card>
}
