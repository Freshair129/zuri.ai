'use client'

// @req FR-159 — owners can create and revise a validated Marketing plan.
// @spec SDD-086 — plan fields describe intent; KPI_ATTAINMENT needs PM metric
// targets and observations and is never inferred from successMetric prose.
// @tested tests/unit/marketing-strategy-ui.test.js, tests/e2e/marketing-strategy.spec.js

import { useEffect, useState } from 'react'
import { Card, Field, SectionTitle } from '@/components/ui'
import { PLAN_CHANNELS, emptyCampaignBrief, emptyPlanPayload, normalizePlanPayload, validatePlanPayload } from './marketing-contract'
import { InlineNotice } from './MarketingState'

function initialPayload(plan, mode) {
  const payload = normalizePlanPayload(plan?.currentVersion?.payload || plan?.payload || emptyPlanPayload())
  if (mode === 'campaign' && !payload.campaignBrief) payload.campaignBrief = emptyCampaignBrief()
  return payload
}

export function PlanForm({ plan, onSubmit, onCancel, busy = false, mode = 'strategy', submitLabel, titleLabel }) {
  const [title, setTitle] = useState(plan?.title || '')
  const [payload, setPayload] = useState(() => initialPayload(plan, mode))
  const [errors, setErrors] = useState([])

  useEffect(() => {
    setTitle(plan?.title || '')
    setPayload(initialPayload(plan, mode))
    setErrors([])
  }, [mode, plan?.id, plan?.currentRevision, plan?.currentVersion?.id])

  const update = (key, value) => setPayload((current) => ({ ...current, [key]: value }))
  const updateAction = (index, titleValue) => setPayload((current) => ({
    ...current,
    actions: current.actions.map((action, actionIndex) => actionIndex === index ? { ...action, title: titleValue } : action),
  }))
  const toggleChannel = (channel) => setPayload((current) => ({
    ...current,
    channels: current.channels.includes(channel) ? current.channels.filter((item) => item !== channel) : [...current.channels, channel],
  }))
  const updateCampaignBrief = (key, value) => setPayload((current) => ({
    ...current,
    campaignBrief: { ...current.campaignBrief, [key]: value },
  }))
  const submit = async (event) => {
    event.preventDefault()
    const nextErrors = validatePlanPayload(payload, title, { campaignBriefRequired: mode === 'campaign' })
    if (nextErrors.length) {
      setErrors(nextErrors)
      return
    }
    setErrors([])
    await onSubmit({ title: title.trim(), payload: normalizePlanPayload(payload) })
  }

  return (
    <Card className="mb-4" data-testid="marketing-plan-form">
      <SectionTitle caption={mode === 'campaign' ? 'บรีฟและแผนจะบันทึกเป็นฉบับเดียวที่แก้ย้อนหลังไม่ได้' : 'เจตนาของแผนจะมีเวอร์ชันใหม่ทุกครั้งที่บันทึก'}>{plan ? (mode === 'campaign' ? 'แก้ไขบรีฟแคมเปญ' : 'แก้ไขแผน') : (mode === 'campaign' ? 'บรีฟแคมเปญใหม่' : 'แผนการตลาดใหม่')}</SectionTitle>
      {errors.length > 0 && <InlineNotice tone="error">{errors.join(' ')}</InlineNotice>}
      <form onSubmit={submit} className="mt-3 space-y-1">
        <Field label={titleLabel || (mode === 'campaign' ? 'ชื่อแคมเปญ' : 'ชื่อแผน')}>
          <input className="input" value={title} onChange={(event) => setTitle(event.target.value)} required disabled={busy} />
        </Field>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="วัตถุประสงค์"><textarea className="input min-h-24" value={payload.objective} onChange={(event) => update('objective', event.target.value)} required disabled={busy} /></Field>
          <Field label="สถานการณ์"><textarea className="input min-h-24" value={payload.situation} onChange={(event) => update('situation', event.target.value)} required disabled={busy} /></Field>
          <Field label="กลุ่มเป้าหมาย"><textarea className="input min-h-24" value={payload.audience} onChange={(event) => update('audience', event.target.value)} required disabled={busy} /></Field>
          <Field label="เจตนาของตัวชี้วัดความสำเร็จ" hint="ระบุเจตนาเท่านั้น เป้าหมายและค่าที่วัดได้ของ KPI มาจาก PM">
            <textarea className="input min-h-24" value={payload.successMetric} onChange={(event) => update('successMetric', event.target.value)} required disabled={busy} />
          </Field>
        </div>
        <fieldset className="mb-3">
          <legend className="mb-1 block text-[11px] font-bold text-muted">ช่องทาง</legend>
          <div className="flex flex-wrap gap-2">
            {PLAN_CHANNELS.map((channel) => (
              <label key={channel.value} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2 py-1.5 text-[11px]">
                <input type="checkbox" checked={payload.channels.includes(channel.value)} onChange={() => toggleChannel(channel.value)} disabled={busy} />
                {channel.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="งบประมาณ" hint="ใส่ 0 หากยังไม่ได้จัดสรรงบ"><input className="input" type="number" min="0" step="0.01" value={payload.budget} onChange={(event) => update('budget', event.target.value)} required disabled={busy} /></Field>
          <Field label="สกุลเงิน" hint="รหัสตัวอักษร 3 ตัว"><input className="input uppercase" maxLength={3} value={payload.currency} onChange={(event) => update('currency', event.target.value.toUpperCase())} required disabled={busy} /></Field>
        </div>
        {(mode === 'campaign' || payload.campaignBrief) && (
          <fieldset className="rounded-xl border border-[var(--border)] p-3">
            <legend className="px-1 text-[11px] font-bold text-muted">บรีฟแคมเปญ</legend>
            <p className="mb-3 text-[10px] text-muted">วันที่ในปฏิทินระบุเจตนาของแคมเปญ ไม่ได้แทนกำหนดการดำเนินงานใน PM หรือช่วงเวลาที่วัดผล</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="วันเริ่ม"><input className="input" type="date" value={payload.campaignBrief?.startDate || ''} onChange={(event) => updateCampaignBrief('startDate', event.target.value)} required disabled={busy} /></Field>
              <Field label="วันสิ้นสุด"><input className="input" type="date" value={payload.campaignBrief?.endDate || ''} onChange={(event) => updateCampaignBrief('endDate', event.target.value)} required disabled={busy} /></Field>
              <Field label="ข้อเสนอ"><textarea className="input min-h-20" value={payload.campaignBrief?.offer || ''} onChange={(event) => updateCampaignBrief('offer', event.target.value)} required disabled={busy} /></Field>
              <Field label="เงื่อนไข"><textarea className="input min-h-20" value={payload.campaignBrief?.conditions || ''} onChange={(event) => updateCampaignBrief('conditions', event.target.value)} required disabled={busy} /></Field>
            </div>
          </fieldset>
        )}
        <fieldset>
          <legend className="mb-1 block text-[11px] font-bold text-muted">กิจกรรม</legend>
          <div className="space-y-2">
            {payload.actions.map((action, index) => (
              <div key={index} className="flex gap-2">
                <input className="input" aria-label={`กิจกรรมที่ ${index + 1}`} value={action.title} onChange={(event) => updateAction(index, event.target.value)} required disabled={busy} />
                {payload.actions.length > 1 && <button type="button" className="btn px-2" onClick={() => update('actions', payload.actions.filter((_, actionIndex) => actionIndex !== index))} disabled={busy} aria-label={`ลบกิจกรรมที่ ${index + 1}`}>×</button>}
              </div>
            ))}
          </div>
          <button type="button" className="btn mt-2 text-[11px]" onClick={() => update('actions', [...payload.actions, { title: '' }])} disabled={busy}>เพิ่มกิจกรรม</button>
        </fieldset>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {onCancel && <button type="button" className="btn" onClick={onCancel} disabled={busy}>ยกเลิก</button>}
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก…' : submitLabel || (plan ? (mode === 'campaign' ? 'บันทึกแคมเปญฉบับใหม่' : 'บันทึกฉบับใหม่') : (mode === 'campaign' ? 'บันทึกแคมเปญ' : 'สร้างแผน'))}</button>
        </div>
      </form>
    </Card>
  )
}
