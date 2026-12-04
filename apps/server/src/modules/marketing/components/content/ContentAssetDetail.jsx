'use client'

// @req FR-157 — an asset route addresses the immutable MarketingContentVersion
// and shows only current, authorized source/rights/review evidence.
// @spec ZAI:FR-157-NOTE — Marketing never serves or stores FileAsset bytes and
// historical revisions do not inherit current approval.
// @tested tests/unit/marketing-content-ui.test.js, tests/e2e/marketing-content.spec.js

import Link from 'next/link'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { useMemo } from 'react'
import { Card, ErrorState, PageHeader, SectionTitle, StatusPill } from '@/components/ui'
import { useFetch, LoadingCard } from '@/modules/project-manager/components/useApi'
import { InlineNotice, MarketingDataState, ScopeNotice } from '../MarketingState'
import { PhasePill } from '../PhasePill'
import {
  contentAssetApiPath,
  contentChannelLabel,
  contentFormatLabel,
  contentOwnerLabel,
  contentBriefPagePath,
  contentApprovalLabel,
  contentVersionPayload,
  fileSurfacePath,
  formatContentDateTime,
} from './content-contract'

function responseAsset(data, businessId, assetVersionId) {
  if (!data || (data.businessId && data.businessId !== businessId)) return null
  const version = data.assetVersion || null
  if (!version || version.id !== assetVersionId) return null
  return data
}

function reviewRows(brief, versionId) {
  return (Array.isArray(brief?.reviews) ? brief.reviews : []).filter((review) => review.contentVersionId === versionId)
}

function decisionRows(brief, versionId) {
  return (Array.isArray(brief?.decisions) ? brief.decisions : []).filter((decision) => decision.contentVersionId === versionId)
}

function actorLabel(value) {
  return value?.displayName || value || 'ไม่มีข้อมูลผู้ดำเนินการ'
}

export default function ContentAssetDetail({ businessId, assetVersionId }) {
  const detail = useFetch(businessId && assetVersionId ? contentAssetApiPath(assetVersionId, businessId) : null, [businessId, assetVersionId])
  const data = responseAsset(detail.data, businessId, assetVersionId)
  const version = data?.assetVersion || null
  const brief = data?.brief || null
  const payload = contentVersionPayload(version)
  const source = data?.references?.asset || null
  const file = source?.file || source
  const reviews = useMemo(() => reviewRows(brief, version?.id), [brief, version?.id])
  const decisions = useMemo(() => decisionRows(brief, version?.id), [brief, version?.id])
  const fileLink = source?.status === 'READY' && file?.id && file?.state === 'ACTIVE' ? fileSurfacePath(file.id) : null
  const usable = data?.usable === true
  const current = data?.isCurrent === true

  if (!businessId) return <ScopeNotice />
  if (detail.loading && !data) return <main className="mx-auto max-w-6xl p-5 max-md:p-3"><LoadingCard /></main>
  if (detail.error) return <main className="mx-auto max-w-6xl p-5 max-md:p-3"><ErrorState title="ไม่พบงานสร้างสรรค์" detail={detail.error} retry={detail.reload} /></main>
  if (!data || !version) return <main className="mx-auto max-w-6xl p-5 max-md:p-3"><ErrorState title="ไม่พบงานสร้างสรรค์" detail="ฉบับเนื้อหาที่ขอไม่อยู่ในธุรกิจที่เลือก" retry={detail.reload} /></main>

  return <main className="mx-auto max-w-6xl p-5 max-md:p-3">
    <PageHeader eyebrow="การตลาด / คอนเทนต์และงานสร้างสรรค์" title={`${version.title || brief?.title || 'งานสร้างสรรค์'} · ฉบับที่ ${version.revision || 'ไม่มีข้อมูล'}`} subtitle={`เจ้าของ ${contentOwnerLabel(version)} · คอนเทนต์ดูแลสิทธิ์ ส่วนไฟล์ต้นฉบับอยู่ที่ระบบไฟล์`} actions={<StatusPill status={usable ? 'APPROVED' : current ? 'REVIEW' : 'ARCHIVED'} />} />
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><Link href="/growth/content?tab=library" className="btn text-[11px]"><ArrowLeft size={13} aria-hidden /> กลับไปคลังงาน</Link>{brief?.id && <Link href={contentBriefPagePath(brief.id)} className="btn text-[11px]">เปิดบรีฟ</Link>}</div>
    {!current && <div className="mb-4"><InlineNotice>นี่เป็นเนื้อหาฉบับเดิม ไม่ได้รับการอนุมัติต่อจากฉบับปัจจุบัน</InlineNotice></div>}
    {!usable && <div className="mb-4"><InlineNotice>ไฟล์ต้นฉบับ สิทธิ์ หรือหลักฐานการอนุมัติยังไม่พร้อมสำหรับการใช้งานภายนอก หน้านี้ไม่ได้เผยแพร่หรืออัปโหลดเนื้อหา</InlineNotice></div>}
    <MarketingDataState loading={detail.loading && !data} error={null} retry={detail.reload}>
      <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <Card warm data-testid="marketing-content-asset-source"><SectionTitle caption="เปิดหน้าไฟล์เพื่อดูรายการต้นฉบับที่ได้รับอนุญาต">ต้นฉบับงานสร้างสรรค์</SectionTitle><div className="grid min-h-48 place-items-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-mid)] p-6 text-center"><p className="text-sm font-semibold">{file?.name || source?.name || 'ไม่มีข้อมูลไฟล์ต้นฉบับ'}</p>{file?.code && <p className="mt-1 text-[10px] text-muted">รหัสไฟล์ต้นฉบับ: {file.code}</p>}<p className="mt-1 max-w-md text-xs text-muted">คอนเทนต์เก็บข้อมูลอ้างอิงต้นฉบับและหลักฐานสิทธิ์ ส่วนการเข้าถึงไฟล์และตัวอย่างอยู่ที่ระบบไฟล์</p>{fileLink && <a className="btn mt-3 inline-flex items-center gap-1 text-[11px]" href={fileLink}><ExternalLink size={13} aria-hidden /> เปิดหน้าไฟล์</a>}{!fileLink && <p className="mt-3 text-[10px] text-muted">ไม่มีไฟล์ต้นฉบับสำหรับฉบับนี้</p>}</div></Card>
        <Card data-testid="marketing-content-asset-rights"><SectionTitle caption="สิทธิ์เป็นส่วนหนึ่งของเนื้อหาฉบับนี้ซึ่งแก้ย้อนหลังไม่ได้">เวอร์ชันและสิทธิ์</SectionTitle><dl className="space-y-3 text-xs"><div><dt className="text-[10px] text-muted">รูปแบบ</dt><dd className="mt-1 font-semibold">{contentFormatLabel(payload.format)}</dd></div><div><dt className="text-[10px] text-muted">ช่องทาง</dt><dd className="mt-1 font-semibold">{(payload.channels || []).map(contentChannelLabel).join(' · ') || 'ไม่มีข้อมูลช่องทาง'}</dd></div><div><dt className="text-[10px] text-muted">ไฟล์</dt><dd className="mt-1">{file?.name || source?.name || 'ไม่มีข้อมูลอ้างอิงไฟล์'}{file?.version ? ` · ไฟล์ v${file.version}` : ''}</dd></div><div><dt className="text-[10px] text-muted">เจ้าของสิทธิ์</dt><dd className="mt-1">{payload.rights?.holder || 'ไม่มีข้อมูลเจ้าของสิทธิ์'}</dd></div><div><dt className="text-[10px] text-muted">ใบอนุญาต</dt><dd className="mt-1">{payload.rights?.license || 'ไม่มีข้อมูลใบอนุญาต'}</dd></div><div><dt className="text-[10px] text-muted">ช่วงเวลาใช้งาน</dt><dd className="mt-1">{payload.rights?.validFrom ? formatContentDateTime(payload.rights.validFrom) : 'ไม่มีวันเริ่ม'} → {payload.rights?.validUntil ? formatContentDateTime(payload.rights.validUntil) : 'ไม่มีวันสิ้นสุด'}</dd></div><div><dt className="text-[10px] text-muted">การดัดแปลงต่อยอด</dt><dd className="mt-1">{payload.rights?.channels?.length ? `ระบุไว้สำหรับ ${payload.rights.channels.map(contentChannelLabel).join(' · ')}` : 'ต้องตรวจสิทธิ์แยกต่างหาก'}</dd></div></dl></Card>
      </div>
      <Card className="mt-4" data-testid="marketing-content-asset-reviews"><SectionTitle caption="หลักฐานการตรวจทานผูกกับเนื้อหาฉบับนี้โดยตรง">หลักฐานการตรวจทาน</SectionTitle>{reviews.length === 0 ? <p className="text-xs text-muted">ยังไม่มีหลักฐานการตรวจทานสำหรับฉบับนี้</p> : <div className="space-y-2">{reviews.map((review) => <div key={review.id} className="rounded-lg border border-[var(--border)] p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold">{review.verdict === 'PASS' ? 'ผ่าน' : 'ต้องแก้ไข'}</p><p className="mt-1 text-[10px] text-muted">ผู้ตรวจทาน: {actorLabel(review.reviewerId)} · {formatContentDateTime(review.createdAt)}</p></div><PhasePill status={review.verdict || 'UNKNOWN'} /></div><p className="mt-2 whitespace-pre-wrap text-xs">{review.rationale || 'ไม่ได้ระบุเหตุผล'}</p><p className="mt-1 text-[10px] text-muted">ยืนยันสิทธิ์แล้ว: {review.rightsConfirmed ? 'ใช่' : 'ไม่'} · ยืนยันแบรนด์แล้ว: {review.brandConfirmed ? 'ใช่' : 'ไม่'}</p></div>)}</div>}</Card>
      <Card className="mt-4"><SectionTitle caption="การอนุมัติถอนได้ และใช้เฉพาะฉบับนั้น ๆ">หลักฐานการตัดสินใจ</SectionTitle>{decisions.length === 0 ? <p className="text-xs text-muted">ยังไม่มีการตัดสินใจสำหรับฉบับนี้</p> : <div className="space-y-2">{decisions.map((decision) => <div key={decision.id} className="rounded-lg border border-[var(--border)] p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold">{decision.verdict === 'APPROVE' ? 'อนุมัติ' : decision.verdict === 'REVOKE' ? 'ถอนการอนุมัติ' : 'ไม่อนุมัติ'}</p><p className="mt-1 text-[10px] text-muted">ผู้ตัดสินใจ: {actorLabel(decision.actorId)} · {formatContentDateTime(decision.createdAt)}</p></div><PhasePill status={decision.verdict || 'UNKNOWN'} /></div><p className="mt-2 whitespace-pre-wrap text-xs">{decision.rationale || 'ไม่ได้ระบุเหตุผล'}</p>{decision.expiresAt && <p className="mt-1 text-[10px] text-muted">หมดอายุ: {formatContentDateTime(decision.expiresAt)}</p>}</div>)}</div>}</Card>
      <Card className="mt-4"><SectionTitle caption="เซิร์ฟเวอร์ประเมินความพร้อมใช้งานจากไฟล์ต้นฉบับและช่วงเวลาสิทธิ์นี้โดยตรง">ความพร้อมใช้งานปัจจุบัน</SectionTitle><div className="flex flex-wrap items-center gap-2"><StatusPill status={usable ? 'ACTIVE' : 'REVIEW'} /><span className="text-xs">{current ? contentApprovalLabel(brief?.approval) : 'ฉบับเดิม การอนุมัติปัจจุบันไม่มีผลกับฉบับนี้'}</span></div>{source?.status === 'UNAVAILABLE' && <p className="mt-2 text-[10px] text-muted">ไม่มีข้อมูลอ้างอิงจากระบบไฟล์ และจงใจไม่แสดงตำแหน่งไฟล์ที่ซ่อนอยู่</p>}</Card>
    </MarketingDataState>
  </main>
}
