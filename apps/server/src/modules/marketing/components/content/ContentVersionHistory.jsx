'use client'

// @req FR-157 — Content revisions, review evidence and decisions remain
// inspectable after later edits.
// @spec ZAI:FR-157-NOTE — every review and decision binds contentVersionId and
// payloadHash; old versions never inherit current approval.
// @tested tests/unit/marketing-content-ui.test.js, tests/e2e/marketing-content.spec.js

import { useMemo } from 'react'
import { Card, SectionTitle, StatusPill } from '@/components/ui'
import {  } from '../MarketingState'
import { PhasePill } from '../PhasePill'
import {
  contentChannelLabel,
  contentVersionDiff,
  currentContentVersion,
  formatContentDateTime,
} from './content-contract'

const FIELD_LABELS = {
  objective: 'วัตถุประสงค์',
  audience: 'กลุ่มเป้าหมาย',
  message: 'ข้อความหลัก',
  claims: 'ข้อกล่าวอ้าง',
  shotList: 'รายการช็อต',
  acceptanceCriteria: 'เกณฑ์การตรวจรับ',
  evidenceReference: 'หลักฐานอ้างอิง',
  format: 'รูปแบบ',
  channels: 'ช่องทาง',
  initiativeId: 'อ้างอิงแคมเปญ',
  asset: 'อ้างอิงไฟล์',
  rights: 'สิทธิ์การใช้งาน',
  production: 'อ้างอิงงานผลิต',
}

function fieldLabel(key) {
  return FIELD_LABELS[key] || key
}

function valueText(key, value) {
  if (value === null || value === undefined || value === '') return 'ไม่ได้บันทึก'
  if (key === 'channels') return Array.isArray(value) ? value.map(contentChannelLabel).join(' · ') || 'ไม่ได้บันทึก' : String(value)
  if (key === 'asset') return value?.fileId ? `ไฟล์ ${value.fileId}` : 'ยังไม่ได้เชื่อมไฟล์'
  if (key === 'rights') {
    if (!value) return 'ไม่ได้บันทึกสิทธิ์การใช้งาน'
    return [
      value.holder && `เจ้าของสิทธิ์: ${value.holder}`,
      value.license && `ใบอนุญาต: ${value.license}`,
      value.channels?.length && `ช่องทาง: ${value.channels.map(contentChannelLabel).join(' · ')}`,
      value.validFrom && `ตั้งแต่: ${formatContentDateTime(value.validFrom)}`,
      value.validUntil && `ถึง: ${formatContentDateTime(value.validUntil)}`,
      value.proof && `หลักฐาน: ${value.proof}`,
    ].filter(Boolean).join(' · ') || 'ไม่ได้บันทึกสิทธิ์การใช้งาน'
  }
  if (key === 'production') return value?.projectId ? `โปรเจกต์ ${value.projectId}${value.workItemId ? ` · งาน ${value.workItemId}` : ''}` : 'ยังไม่ได้เชื่อมงานใน PM'
  return String(value)
}

function actorLabel(row, primaryKey) {
  return row?.[primaryKey]?.displayName || row?.[primaryKey] || 'ไม่มีข้อมูลผู้ดำเนินการ'
}

function versionById(versions) {
  return new Map((versions || []).map((version) => [version.id, version]))
}

export function ContentVersionHistory({ brief }) {
  const versions = useMemo(() => [...(brief?.versions || [])].sort((left, right) => Number(right.revision || 0) - Number(left.revision || 0)), [brief?.versions])
  const current = currentContentVersion(brief)
  if (!versions.length) return <Card data-testid="marketing-content-versions"><SectionTitle caption="เนื้อหาที่แก้ย้อนหลังไม่ได้ยังตรวจทานได้">ประวัติเวอร์ชัน</SectionTitle><p className="text-xs text-muted">ยังไม่มีเนื้อหาฉบับที่บันทึกไว้</p></Card>

  return <Card data-testid="marketing-content-versions">
    <SectionTitle caption="แต่ละฉบับคือเจตนางานสร้างสรรค์และข้อมูลอ้างอิงผลงานที่แก้ย้อนหลังไม่ได้">ประวัติเวอร์ชัน</SectionTitle>
    <div className="space-y-3">
      {versions.map((version, index) => {
        const previous = versions[index + 1]
        const changed = previous ? contentVersionDiff(previous.payload, version.payload) : []
        const payload = version.payload || {}
        return <details key={version.id} open={index === 0} className="rounded-xl border border-[var(--border)] p-3">
          <summary className="cursor-pointer list-none"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-bold">ฉบับที่ {version.revision || index + 1}{version.id === current?.id ? ' · ปัจจุบัน' : ' · ฉบับเดิม'}</p><p className="mt-1 text-[10px] text-muted">สร้างเมื่อ {formatContentDateTime(version.createdAt)} · เจ้าของ {actorLabel(version, 'createdBy')}</p></div><StatusPill status={version.id === current?.id ? 'ACTIVE' : 'ARCHIVED'} /></div></summary>
          <div className="mt-3 space-y-3">
            <div className="rounded-lg bg-[var(--surface-mid)] p-3"><p className="text-[10px] font-bold text-muted">เนื้อหาที่บันทึก</p><dl className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">{Object.entries(payload).filter(([key]) => key !== 'rights' && key !== 'asset' && key !== 'production').map(([key, value]) => <div key={key}><dt className="text-[10px] text-muted">{fieldLabel(key)}</dt><dd className="mt-0.5 whitespace-pre-wrap text-xs">{valueText(key, value)}</dd></div>)}</dl><div className="mt-2 space-y-1 text-xs"><p><span className="text-[10px] text-muted">ไฟล์:</span> {valueText('asset', payload.asset)}</p><p><span className="text-[10px] text-muted">สิทธิ์:</span> {valueText('rights', payload.rights)}</p><p><span className="text-[10px] text-muted">การผลิต:</span> {valueText('production', payload.production)}</p></div></div>
            {previous && <div><p className="text-[10px] font-bold text-muted">ก่อน / หลัง เทียบกับฉบับที่ {previous.revision || index}</p>{changed.length ? <dl className="mt-2 space-y-2">{changed.map((key) => <div key={key} className="rounded-lg border border-[var(--border)] p-2"><dt className="text-[10px] font-semibold">{fieldLabel(key)}</dt><dd className="mt-1 grid gap-1 text-xs sm:grid-cols-2"><span><span className="text-[10px] text-muted">ก่อน:</span> {valueText(key, previous.payload?.[key])}</span><span><span className="text-[10px] text-muted">หลัง:</span> {valueText(key, payload[key])}</span></dd></div>)}</dl> : <p className="mt-1 text-xs text-muted">ไม่มีช่องเนื้อหาที่เปลี่ยนแปลง</p>}</div>}
          </div>
        </details>
      })}
    </div>
  </Card>
}

export function ContentReviewDecisionHistory({ brief }) {
  const versions = versionById(brief?.versions)
  const reviews = Array.isArray(brief?.reviews) ? brief.reviews : []
  const decisions = Array.isArray(brief?.decisions) ? brief.decisions : []
  return <div className="space-y-4" data-testid="marketing-content-decisions">
    <Card>
      <SectionTitle caption="การตรวจทานอิสระโดยผู้ใช้ผูกกับฉบับที่แก้ย้อนหลังไม่ได้ฉบับนั้นโดยตรง">การตรวจทาน</SectionTitle>
      {reviews.length === 0 ? <p className="text-xs text-muted">ยังไม่มีการตรวจทานเนื้อหาปัจจุบัน</p> : <div className="space-y-2">{reviews.map((review) => <div key={review.id} className="rounded-lg border border-[var(--border)] p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold">{review.verdict === 'PASS' ? 'ผ่าน' : 'ต้องแก้ไข'} · ฉบับที่ {versions.get(review.contentVersionId)?.revision || 'ไม่มีข้อมูล'}</p><p className="mt-1 text-[10px] text-muted">ผู้ตรวจทาน: {actorLabel(review, 'reviewerId')} · {formatContentDateTime(review.createdAt)}</p></div><PhasePill status={review.verdict || 'UNKNOWN'} /></div><p className="mt-2 whitespace-pre-wrap text-xs">{review.rationale || 'ไม่ได้ระบุเหตุผล'}</p>{review.verdict === 'PASS' && <p className="mt-1 text-[10px] text-muted">ยืนยันสิทธิ์แล้ว: {review.rightsConfirmed ? 'ใช่' : 'ไม่'} · ยืนยันแบรนด์แล้ว: {review.brandConfirmed ? 'ใช่' : 'ไม่'}</p>}</div>)}</div>}
    </Card>
    <Card>
      <SectionTitle caption="การอนุมัติถอนได้ และไม่เขียนทับประวัติ">การตัดสินใจ</SectionTitle>
      {decisions.length === 0 ? <p className="text-xs text-muted">ยังไม่มีการตัดสินใจโดยผู้ใช้</p> : <div className="space-y-2">{decisions.map((decision) => <div key={decision.id} className="rounded-lg border border-[var(--border)] p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold">{decision.verdict === 'APPROVE' ? 'อนุมัติ' : decision.verdict === 'REVOKE' ? 'ถอนการอนุมัติ' : 'ไม่อนุมัติ'} · ฉบับที่ {versions.get(decision.contentVersionId)?.revision || 'ไม่มีข้อมูล'}</p><p className="mt-1 text-[10px] text-muted">ผู้ตัดสินใจ: {actorLabel(decision, 'actorId')} · {formatContentDateTime(decision.createdAt)}</p></div><PhasePill status={decision.verdict || 'UNKNOWN'} /></div><p className="mt-2 whitespace-pre-wrap text-xs">{decision.rationale || 'ไม่ได้ระบุเหตุผล'}</p>{decision.expiresAt && <p className="mt-1 text-[10px] text-muted">หมดอายุ: {formatContentDateTime(decision.expiresAt)}</p>}</div>)}</div>}
    </Card>
  </div>
}
