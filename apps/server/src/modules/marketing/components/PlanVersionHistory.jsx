'use client'

// @req FR-159 — plan revisions remain immutable and are inspectable with exact
// changed fields, rather than appearing as an overwritten draft.
// @spec SDD-086 — version comparison is labelled as a comparison, not a fictional scenario metric.
// @tested tests/unit/marketing-strategy-ui.test.js, tests/unit/marketing-campaign-ui.test.js

import { Card, SectionTitle } from '@/components/ui'
import {  } from './MarketingState'
import { PhasePill } from './PhasePill'
import { diffPlanPayload, formatMarketingDate } from './marketing-contract'

const FIELD_LABELS_TH = {
  title: 'ชื่อเรื่อง',
  objective: 'วัตถุประสงค์',
  situation: 'สถานการณ์',
  audience: 'กลุ่มเป้าหมาย',
  channels: 'ช่องทาง',
  budget: 'งบประมาณ',
  currency: 'สกุลเงิน',
  successMetric: 'เจตนาของตัวชี้วัดความสำเร็จ',
  actions: 'กิจกรรม',
  campaignBrief: 'บรีฟแคมเปญ',
}

function fieldLabel(field) {
  return FIELD_LABELS_TH[field] || field
}

function displayValue(value, field) {
  if (field === 'campaignBrief' && value && typeof value === 'object') {
    return `วันที่: ${value.startDate || '—'} → ${value.endDate || '—'} · ข้อเสนอ: ${value.offer || '—'} · เงื่อนไข: ${value.conditions || '—'}`
  }
  if (Array.isArray(value)) return value.map((item) => item?.title || item).join(', ')
  if (value && typeof value === 'object') return JSON.stringify(value)
  return String(value ?? '—')
}

export function PlanVersionHistory({ plan }) {
  const versions = [...(plan?.versions || [])].sort((a, b) => Number(b.revision || 0) - Number(a.revision || 0))
  return (
    <Card className="mb-4" data-testid="marketing-plan-versions">
      <SectionTitle caption="ทุกครั้งที่บันทึกจะเพิ่มฉบับใหม่ที่แก้ย้อนหลังไม่ได้">ประวัติเวอร์ชัน</SectionTitle>
      {versions.length === 0 && <p className="text-xs text-muted">ยังไม่มีฉบับที่บันทึกไว้</p>}
      <div className="space-y-2">
        {versions.map((version, index) => {
          const previous = versions[index + 1]
          const changes = previous ? diffPlanPayload(previous.payload, version.payload) : []
          const currentPayload = version.payload || {}
          const previousPayload = previous?.payload || {}
          const titleChanged = previous && (previous.title || plan.title || '') !== (version.title || plan.title || '')
          const changedFields = titleChanged ? ['title', ...changes] : changes
          const content = [
            ['วัตถุประสงค์', currentPayload.objective],
            ['สถานการณ์', currentPayload.situation],
            ['กลุ่มเป้าหมาย', currentPayload.audience],
            ['ช่องทาง', Array.isArray(currentPayload.channels) ? currentPayload.channels.join(', ') : currentPayload.channels],
            ['งบประมาณ', currentPayload.budget === undefined ? undefined : `${currentPayload.budget} ${currentPayload.currency || ''}`.trim()],
            ['เจตนาของตัวชี้วัดความสำเร็จ', currentPayload.successMetric],
            ['กิจกรรม', Array.isArray(currentPayload.actions) ? currentPayload.actions.map((action) => action.title).join('; ') : currentPayload.actions],
          ]
          if (currentPayload.campaignBrief) {
            content.push(['ช่วงเวลาแคมเปญ', `${currentPayload.campaignBrief.startDate || '—'} → ${currentPayload.campaignBrief.endDate || '—'}`])
            content.push(['ข้อเสนอ', currentPayload.campaignBrief.offer])
            content.push(['เงื่อนไข', currentPayload.campaignBrief.conditions])
          }
          return (
            <details key={version.id || version.revision} open={index === 0} className="rounded-xl border border-[var(--border)] p-3">
              <summary className="cursor-pointer text-xs font-bold">ฉบับที่ {version.revision} · {formatMarketingDate(version.createdAt)} {version.id === plan.currentVersion?.id && <span className="ml-1 text-[10px] text-muted">ปัจจุบัน</span>}</summary>
              <div className="mt-2 grid gap-1 text-[10px] text-muted sm:grid-cols-2">
                <span>สร้างโดย: {version.createdBy || 'ไม่ทราบผู้ใช้'}</span>
                <span>{changedFields.length ? `เปลี่ยนแปลง: ${changedFields.map(fieldLabel).join(', ')}` : 'ฉบับแรก'}</span>
              </div>
              <div className="mt-3 rounded-lg bg-[var(--surface-muted)] p-2"><p className="text-[10px] font-bold">เนื้อหาที่บันทึก</p><dl className="mt-1 space-y-1 text-[10px]">{[['ชื่อเรื่อง', version.title || plan.title], ...content].map(([label, value]) => <div key={label} className="grid gap-2 sm:grid-cols-[9rem_1fr]"><dt className="text-muted">{label}</dt><dd>{displayValue(value) || '—'}</dd></div>)}</dl></div>
              {previous && changedFields.length > 0 && <details className="mt-2 rounded-lg border border-[var(--border)] p-2"><summary className="cursor-pointer text-[10px] font-semibold">ก่อน / หลัง</summary><div className="mt-2 space-y-2 text-[10px]">{changedFields.map((field) => { const before = field === 'title' ? (previous.title || plan.title) : previousPayload[field]; const after = field === 'title' ? (version.title || plan.title) : currentPayload[field]; return <div key={field}><p className="font-semibold">{fieldLabel(field)}</p><p className="text-muted">ก่อน: {displayValue(before, field)}</p><p>หลัง: {displayValue(after, field)}</p></div> })}</div></details>}
              <details className="mt-2 rounded-lg border border-[var(--border)] p-2"><summary className="cursor-pointer text-[10px] font-semibold">รายละเอียดทางเทคนิค</summary><div className="mt-2 grid gap-1 text-[10px] text-muted sm:grid-cols-2"><span>แฮช: <code>{version.payloadHash || 'รอดำเนินการ'}</code></span><span>รหัสเวอร์ชัน: <code>{version.id || 'รอดำเนินการ'}</code></span></div></details>
              {version.status && <div className="mt-2"><PhasePill status={version.status} /></div>}
            </details>
          )
        })}
      </div>
    </Card>
  )
}
