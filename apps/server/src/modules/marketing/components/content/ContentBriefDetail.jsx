'use client'

// @req FR-157 — Content brief detail supports immutable revisions, human review,
// approval decisions and archive with exact Business/version guards.
// @spec ZAI:FR-157-NOTE — the server remains authoritative for independence,
// rights windows, file fingerprints and PM references.
// @tested tests/unit/marketing-content-ui.test.js, tests/e2e/marketing-content.spec.js

import Link from 'next/link'
import { ArrowLeft, Archive, FileText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Card, ErrorState, Field, PageHeader, SectionTitle, StatusPill } from '@/components/ui'
import { api, LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { MarketingDataState, InlineNotice, ScopeNotice } from '../MarketingState'
import { PhasePill } from '../PhasePill'
import {
  contentAssetPagePath,
  contentBriefApiPath,
  contentChannelLabel,
  contentFormatLabel,
  contentOwnerLabel,
  contentVersionPayload,
  contentDecisionInput,
  currentContentVersion,
  formatContentDateTime,
  latestContentPassReview,
} from './content-contract'
import ContentBriefForm from './ContentBriefForm'
import { ContentReviewDecisionHistory, ContentVersionHistory } from './ContentVersionHistory'

function responseBrief(data) {
  return data?.brief || data?.contentBrief || data || null
}

function responseForScope(data, businessId, briefId) {
  const value = responseBrief(data)
  if (!value || (value.id && value.id !== briefId) || (value.businessId && value.businessId !== businessId)) return null
  return value
}

function latestPassReview(brief, version) {
  return latestContentPassReview(brief, version)
}

function actorLabel(value) {
  return value?.displayName || value || 'ไม่มีข้อมูลผู้ดำเนินการ'
}

function ReferenceRow({ label, children, status }) {
  return <div className="rounded-lg border border-[var(--border)] p-3"><div className="flex flex-wrap items-start justify-between gap-2"><p className="text-[10px] font-bold text-muted">{label}</p>{status && <StatusPill status={status} />}</div><p className="mt-1 text-xs">{children}</p></div>
}

function BriefRead({ brief }) {
  const version = currentContentVersion(brief)
  const payload = contentVersionPayload(version)
  const references = brief.references || {}
  const assetReference = references.asset || references.file || null
  const productionReference = references.production || null
  const initiative = references.initiative || brief.initiative || null
  const assetVersionId = payload.asset ? version?.id : null
  return <div className="space-y-4" data-testid="marketing-content-brief">
    <Card warm>
      <div className="flex flex-wrap items-start justify-between gap-3"><SectionTitle caption="เนื้อหาที่บันทึกจากฉบับปัจจุบันซึ่งแก้ย้อนหลังไม่ได้">เจตนาของบรีฟ</SectionTitle><PhasePill status={brief.phase || brief.status || 'DRAFT'} /></div>
      <dl className="grid gap-x-4 gap-y-3 text-xs sm:grid-cols-2">
        <div><dt className="text-[10px] text-muted">วัตถุประสงค์</dt><dd className="mt-1 whitespace-pre-wrap">{payload.objective || 'ไม่มีข้อมูลวัตถุประสงค์'}</dd></div>
        <div><dt className="text-[10px] text-muted">กลุ่มเป้าหมาย</dt><dd className="mt-1 whitespace-pre-wrap">{payload.audience || 'ไม่มีข้อมูลกลุ่มเป้าหมาย'}</dd></div>
        <div><dt className="text-[10px] text-muted">ข้อความหลัก</dt><dd className="mt-1 whitespace-pre-wrap">{payload.message || 'ไม่มีข้อมูลข้อความหลัก'}</dd></div>
        <div><dt className="text-[10px] text-muted">รูปแบบ</dt><dd className="mt-1 font-semibold">{contentFormatLabel(payload.format)}</dd></div>
        <div><dt className="text-[10px] text-muted">ข้อกล่าวอ้าง</dt><dd className="mt-1 whitespace-pre-wrap">{payload.claims || 'ไม่มีข้อมูลข้อกล่าวอ้าง'}</dd></div>
        <div><dt className="text-[10px] text-muted">รายการช็อตหรือโครงเนื้อหา</dt><dd className="mt-1 whitespace-pre-wrap">{payload.shotList || 'ไม่มีข้อมูลรายการช็อต'}</dd></div>
        <div><dt className="text-[10px] text-muted">เกณฑ์การตรวจรับ</dt><dd className="mt-1 whitespace-pre-wrap">{payload.acceptanceCriteria || 'ไม่มีข้อมูลเกณฑ์การตรวจรับ'}</dd></div>
        <div><dt className="text-[10px] text-muted">หลักฐานอ้างอิง</dt><dd className="mt-1 whitespace-pre-wrap">{payload.evidenceReference || 'ไม่มีข้อมูลหลักฐานอ้างอิง'}</dd></div>
        <div className="sm:col-span-2"><dt className="text-[10px] text-muted">ช่องทางที่ตั้งใจใช้</dt><dd className="mt-1 font-semibold">{(payload.channels || []).map(contentChannelLabel).join(' · ') || 'ไม่มีข้อมูลช่องทาง'}</dd></div>
      </dl>
    </Card>
    <Card>
      <SectionTitle caption="ข้อมูลอ้างอิงมาจากระบบของเจ้าของข้อมูล ได้แก่ การตลาด ไฟล์ และ Project Manager">ข้อมูลอ้างอิงจากเจ้าของข้อมูล</SectionTitle>
      <div className="grid gap-2 sm:grid-cols-2">
        <ReferenceRow label="แคมเปญ">{initiative?.title || initiative?.name || (payload.initiativeId ? 'ไม่มีข้อมูลอ้างอิงแคมเปญ' : 'ไม่ได้อ้างอิงแคมเปญ')}</ReferenceRow>
        <ReferenceRow label="ไฟล์ต้นฉบับของผลงาน" status={assetReference?.status === 'READY' ? 'ACTIVE' : assetReference?.status || undefined}>{assetReference?.file?.name || assetReference?.name || (payload.asset ? 'ไม่มีข้อมูลอ้างอิงไฟล์' : 'ยังไม่ได้เชื่อมผลงาน')}</ReferenceRow>
        <ReferenceRow label="โปรเจกต์การผลิต" status={productionReference?.status}>{productionReference?.project?.name || productionReference?.project?.title || (payload.production ? 'ไม่มีข้อมูลอ้างอิงโปรเจกต์' : 'ยังไม่ได้เชื่อมโปรเจกต์ PM')}</ReferenceRow>
        <ReferenceRow label="งานการผลิต">{productionReference?.workItem?.title || (payload.production?.workItemId ? 'ไม่มีข้อมูลอ้างอิงงาน' : 'ยังไม่ได้เชื่อมงาน')}</ReferenceRow>
      </div>
      {assetVersionId && <Link className="btn mt-3 inline-flex items-center gap-1 text-[11px]" href={contentAssetPagePath(assetVersionId)}><FileText size={13} aria-hidden /> เปิดฉบับของผลงาน</Link>}
      {productionReference?.project?.id && <Link className="btn ml-2 mt-3 inline-flex text-[11px]" href={`/projects/${encodeURIComponent(productionReference.project.id)}/roadmap`}>เปิดแผนงาน PM</Link>}
    </Card>
  </div>
}

function ReviewForm({ version, busy, viewerId, onSubmit }) {
  const [verdict, setVerdict] = useState('PASS')
  const [rationale, setRationale] = useState('')
  const [rightsConfirmed, setRightsConfirmed] = useState(false)
  const [brandConfirmed, setBrandConfirmed] = useState(false)
  const independent = Boolean(viewerId && version?.createdBy && viewerId !== version.createdBy)
  if (!independent) return <InlineNotice>การตรวจทานอิสระต้องทำโดยผู้ใช้จริงอีกคน เจ้าของฉบับนี้ตรวจทานเองไม่ได้</InlineNotice>
  return <Card data-testid="marketing-content-review">
    <SectionTitle caption="ตรวจทานฉบับปัจจุบันก่อนการตัดสินใจโดยผู้ใช้">บันทึกผลการตรวจทาน</SectionTitle>
    <div className="grid gap-x-4 md:grid-cols-2">
      <Field label="ผลการตรวจทาน"><select className="input" value={verdict} onChange={(event) => setVerdict(event.target.value)}><option value="PASS">ผ่าน</option><option value="CHANGES_REQUIRED">ต้องแก้ไข</option></select></Field>
      <div className="text-[10px] text-muted">ฉบับที่ {version?.revision || 'ไม่มีข้อมูล'} · {formatContentDateTime(version?.createdAt)}</div>
    </div>
    <Field label="เหตุผล"><textarea className="input min-h-24" value={rationale} onChange={(event) => setRationale(event.target.value)} required /></Field>
    {verdict === 'PASS' && <div className="mb-3 flex flex-wrap gap-3 text-xs"><label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={rightsConfirmed} onChange={(event) => setRightsConfirmed(event.target.checked)} /> ยืนยันสิทธิ์แล้ว</label><label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={brandConfirmed} onChange={(event) => setBrandConfirmed(event.target.checked)} /> ยืนยันข้อกล่าวอ้างของแบรนด์แล้ว</label></div>}
    <button type="button" className="btn btn-primary" disabled={busy || !rationale.trim() || (verdict === 'PASS' && (!rightsConfirmed || !brandConfirmed))} onClick={() => onSubmit({ contentVersionId: version.id, payloadHash: version.payloadHash, verdict, rationale, rightsConfirmed, brandConfirmed })}>{busy ? 'กำลังบันทึก…' : 'บันทึกผลการตรวจทาน'}</button>
  </Card>
}

function DecisionForm({ brief, version, busy, onSubmit }) {
  const passReview = latestPassReview(brief, version)
  const [verdict, setVerdict] = useState('APPROVE')
  const [reviewId, setReviewId] = useState(passReview?.id || '')
  const [rationale, setRationale] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const passReviews = passReview ? [passReview] : []
  useEffect(() => { setReviewId(passReview?.id || '') }, [passReview?.id])
  return <Card data-testid="marketing-content-decision">
    <SectionTitle caption="การตัดสินใจของผู้ใช้ผูกกับฉบับปัจจุบัน ผลตรวจทานที่ตรงกัน และช่วงเวลาสิทธิ์">บันทึกการตัดสินใจ</SectionTitle>
    <div className="grid gap-x-4 md:grid-cols-2">
      <Field label="การตัดสินใจ"><select className="input" value={verdict} onChange={(event) => setVerdict(event.target.value)}><option value="APPROVE">อนุมัติ</option><option value="REJECT">ไม่อนุมัติ</option><option value="REVOKE">ถอนการอนุมัติ</option></select></Field>
      <Field label="ผลตรวจทานที่ตรงกัน"><select className="input" value={reviewId} onChange={(event) => setReviewId(event.target.value)} disabled={verdict !== 'APPROVE'}><option value="">ไม่มีผลตรวจ "ผ่าน" ที่ตรงกัน</option>{passReviews.map((review) => <option key={review.id} value={review.id}>ผ่าน · {actorLabel(review.reviewerId)} · {formatContentDateTime(review.createdAt)}</option>)}</select></Field>
      {verdict === 'APPROVE' && <Field label="วันหมดอายุของการอนุมัติ"><input className="input" type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} required /></Field>}
    </div>
    <Field label="เหตุผล"><textarea className="input min-h-24" value={rationale} onChange={(event) => setRationale(event.target.value)} required /></Field>
    {!passReviews.length && verdict === 'APPROVE' && <InlineNotice>การอนุมัติต้องมีผลตรวจทานอิสระ "ผ่าน" ที่เป็นปัจจุบัน และสิทธิ์ต้องยังไม่หมดอายุ</InlineNotice>}
    <button type="button" className="btn btn-primary" disabled={busy || !rationale.trim() || (verdict === 'APPROVE' && (!reviewId || !expiresAt))} onClick={() => onSubmit(contentDecisionInput(version, { reviewId, verdict, rationale, expiresAt: expiresAt ? new Date(expiresAt).toISOString() : '' }))}>{busy ? 'กำลังบันทึก…' : 'บันทึกการตัดสินใจ'}</button>
  </Card>
}

export default function ContentBriefDetail({ businessId, briefId }) {
  const detail = useFetch(businessId && briefId ? contentBriefApiPath(briefId, businessId) : null, [businessId, briefId])
  const viewer = useFetch('/api/viewer')
  const [busy, setBusy] = useState(false)
  const [mutationError, setMutationError] = useState(null)
  const brief = responseForScope(detail.data, businessId, briefId)
  const version = currentContentVersion(brief)
  const canWrite = brief?.canWrite === true && brief?.status !== 'ARCHIVED'
  const viewerId = viewer.data?.principal?.id || viewer.data?.personId || viewer.data?.id || null

  const mutate = async (action, extra = {}) => {
    if (!brief || !businessId) return null
    setBusy(true)
    setMutationError(null)
    try {
      const result = await api(contentBriefApiPath(brief.id, businessId), { method: 'PATCH', body: { businessId, expectedVersion: brief.version, action, ...extra } })
      await detail.reload()
      return result
    } catch (error) {
      setMutationError(error.message)
      return null
    } finally {
      setBusy(false)
    }
  }

  if (!businessId) return <ScopeNotice />
  if (detail.loading && !brief) return <main className="mx-auto max-w-6xl p-5 max-md:p-3"><LoadingCard /></main>
  if (detail.error) return <main className="mx-auto max-w-6xl p-5 max-md:p-3"><ErrorState title="ไม่พบบรีฟงานสร้างสรรค์" detail={detail.error} retry={detail.reload} /></main>
  if (!brief) return <main className="mx-auto max-w-6xl p-5 max-md:p-3"><ErrorState title="ไม่พบบรีฟงานสร้างสรรค์" detail="บรีฟที่ขอไม่อยู่ในธุรกิจที่เลือก" retry={detail.reload} /></main>

  return <main className="mx-auto max-w-6xl p-5 max-md:p-3">
    <PageHeader eyebrow="การตลาด / คอนเทนต์และงานสร้างสรรค์" title={brief.title || 'บรีฟงานสร้างสรรค์'} subtitle={`เจ้าของ ${contentOwnerLabel(brief)} · ฉบับที่ ${brief.currentRevision || version?.revision || 1}`} actions={<PhasePill status={brief.phase || brief.status || 'DRAFT'} />} />
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><Link href="/growth/content?tab=briefs" className="btn text-[11px]"><ArrowLeft size={13} aria-hidden /> กลับไปรายการบรีฟ</Link><div className="flex flex-wrap gap-2">{canWrite && <button type="button" className="btn text-[11px]" onClick={() => mutate('archive')} disabled={busy}><Archive size={13} aria-hidden /> เก็บบรีฟถาวร</button>}</div></div>
    {mutationError && <div className="mb-4"><InlineNotice tone="error">{mutationError} โหลดบรีฟใหม่ก่อนลองบันทึกอีกครั้ง หากข้อมูลล้าสมัย</InlineNotice></div>}
    {brief.status === 'ARCHIVED' && <div className="mb-4"><InlineNotice>บรีฟที่เก็บถาวรแล้วอ่านได้อย่างเดียว ยังดูฉบับเดิมและการตัดสินใจย้อนหลังได้</InlineNotice></div>}
    <MarketingDataState loading={detail.loading && !brief} error={null} retry={detail.reload}>
      <BriefRead brief={brief} />
      <div className="mt-4 space-y-4">
        {canWrite && <ContentBriefForm key={`revise-${brief.id}-${version?.id || brief.version}`} businessId={businessId} brief={brief} busy={busy} submitLabel="บันทึกฉบับใหม่" titleLabel="แก้ไขบรีฟงานสร้างสรรค์" onSubmit={({ title, payload }) => mutate('revise', { title, payload })} />}
        {!canWrite && brief.status !== 'ARCHIVED' && <InlineNotice>บรีฟนี้อ่านได้อย่างเดียวตามสิทธิ์ธุรกิจปัจจุบัน</InlineNotice>}
        <ContentVersionHistory key={`history-${brief.id}`} brief={brief} />
        {canWrite && version && <ReviewForm key={`review-${brief.id}-${version.id}`} version={version} viewerId={viewerId} busy={busy} onSubmit={(input) => mutate('review', input)} />}
        {canWrite && version && <DecisionForm key={`decision-${brief.id}-${version.id}`} brief={brief} version={version} busy={busy} onSubmit={(input) => mutate('decide', input)} />}
        <ContentReviewDecisionHistory key={`decisions-${brief.id}`} brief={brief} />
      </div>
    </MarketingDataState>
  </main>
}
