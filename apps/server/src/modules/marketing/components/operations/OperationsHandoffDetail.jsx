'use client'

// @req FR-162 — Handoff detail renders an authorized receipt and PM roadmap
// projection, with unavailable source evidence visible as a distinct state.
// @spec SDD-089, FR-158, SEC-001
// @tested tests/unit/marketing/marketing-operations-ui.test.js

import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Card, ErrorState, PageHeader } from '@/components/ui'
import { LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { InlineNotice, MarketingDataState, ScopeNotice, UnavailableState } from '../MarketingState'
import { PhasePill } from '../PhasePill'
import { marketingStatusLabelTh } from '../marketing-labels-th'
import { formatOperationsDate, operationsHandoffPath } from './operations-contract'

export default function OperationsHandoffDetail({ businessId, handoffId }) {
  const detail = useFetch(businessId && handoffId ? operationsHandoffPath(handoffId, businessId) : null, [businessId, handoffId])
  const handoff = detail.data?.handoff?.id === handoffId && detail.data?.businessId === businessId ? detail.data.handoff : null
  if (!businessId) return <ScopeNotice />
  if (detail.loading && !handoff) return <main className="mx-auto max-w-6xl p-5"><LoadingCard /></main>
  if (detail.error) return <main className="mx-auto max-w-6xl p-5"><ErrorState title="ไม่พบการส่งมอบ" detail={detail.error} retry={detail.reload} /></main>
  if (!handoff) return <main className="mx-auto max-w-6xl p-5"><ErrorState title="ไม่พบการส่งมอบ" detail="การส่งมอบที่ขอไม่อยู่ในธุรกิจที่เลือก" retry={detail.reload} /></main>
  const roadmap = handoff.roadmap
  return <main className="mx-auto max-w-6xl p-5 max-md:p-3">
    <PageHeader eyebrow="การตลาด / งานปฏิบัติการ / การส่งมอบ" title={handoff.title} subtitle="ใบส่งมอบของเจ้าของข้อมูลที่ตรวจสอบแล้วและข้อมูลแผนงาน PM" actions={<PhasePill status={handoff.status} />} />
    <div className="mb-4 flex flex-wrap gap-2"><Link href="/growth/operations?tab=handoffs" className="btn"><ArrowLeft size={13} aria-hidden /> กลับไปหน้าการส่งมอบ</Link>{handoff.projectId && <Link href={`/projects/${encodeURIComponent(handoff.projectId)}/roadmap`} className="btn">เปิดแผนงาน PM</Link>}</div>
    <MarketingDataState loading={false} error={null} retry={detail.reload}>
      {handoff.status !== 'READY' && <UnavailableState title="ไม่มีใบส่งมอบของเจ้าของข้อมูล" hint={handoff.reasonCode || 'การส่งมอบนี้ไม่ผ่านการตรวจสอบของเจ้าของข้อมูล'} />}
      <Card className="mb-4"><dl className="grid gap-3 text-xs md:grid-cols-2"><div><dt className="text-muted">โปรเจกต์</dt><dd className="font-semibold">{handoff.projectId || 'ไม่มีข้อมูล'}</dd></div><div><dt className="text-muted">เวิร์กสเปซ</dt><dd className="font-semibold">{handoff.workspaceId || 'ไม่มีข้อมูล'}</dd></div><div><dt className="text-muted">สถานะใบส่งมอบ</dt><dd className="font-semibold">{handoff.receipt?.status ? marketingStatusLabelTh(handoff.receipt.status) : 'ไม่มีข้อมูล'}</dd></div><div><dt className="text-muted">สร้างเมื่อ</dt><dd className="font-semibold">{formatOperationsDate(handoff.createdAt)}</dd></div></dl></Card>
      {roadmap && <Card data-testid="marketing-operations-handoff-roadmap"><h2 className="mb-3 text-sm font-bold">ข้อมูลแผนงาน PM</h2><div className="grid gap-3 md:grid-cols-3"><div><p className="text-[10px] text-muted">โปรเจกต์</p><p className="text-sm font-semibold">{roadmap.project?.name || 'ไม่มีข้อมูล'}</p></div><div><p className="text-[10px] text-muted">ความคืบหน้า</p><p className="text-sm font-semibold">{roadmap.project?.progress ?? 'ไม่มีข้อมูล'}%</p></div><div><p className="text-[10px] text-muted">งาน</p><p className="text-sm font-semibold">{roadmap.items?.length ?? 0}</p></div></div></Card>}
      {handoff.status === 'READY' && !roadmap && <InlineNotice>ใบส่งมอบใช้ได้ แต่แผนงาน PM ไม่ส่งรายละเอียดกลับมา</InlineNotice>}
    </MarketingDataState>
  </main>
}
