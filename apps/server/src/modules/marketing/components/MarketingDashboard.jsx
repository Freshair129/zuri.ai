'use client'

// @req FR-159 — `/growth` summarizes persisted Marketing plans in the active
// Business scope and gives a direct path into the Strategy workspace.
// @req FR-185 — the active Marketing dashboard links to the approved
// planning/read surfaces without introducing a dispatch action.
// @req FR-278 — provide an entry to the read-only executive LINE OA dashboard.
// @spec SDD-086 — unsupported provider metrics are explicit unavailable states.
// @tested tests/unit/marketing-strategy-ui.test.js, tests/e2e/marketing-strategy.spec.js

import Link from 'next/link'
import { ArrowRight, Plus } from 'lucide-react'
import { Card, Kpi, PageHeader, SectionTitle, EmptyState, ProgressBar, TruncationNotice } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { useFetch } from '@/modules/project-manager/components/useApi'
import { growthPlansPath, strategyTabHref } from './marketing-contract'
import { MarketingDataState, ScopeNotice, SourceNote } from './MarketingState'
import { PhasePill } from './PhasePill'
import MarketingPerformance from './MarketingPerformance'

function planStatus(plan) {
  return String(plan?.status || 'DRAFT').toUpperCase()
}

export default function MarketingDashboard({ businessId }) {
  const scope = useScope()
  const { data, loading, error, reload } = useFetch(businessId ? growthPlansPath(businessId) : null, [businessId])
  const plans = Array.isArray(data?.plans) ? data.plans : []
  const truncated = Boolean(data?.truncated || data?.pagination?.truncated || data?.meta?.truncated)
  const counts = plans.reduce((result, plan) => {
    const status = planStatus(plan)
    result[status] = (result[status] || 0) + 1
    return result
  }, {})
  const strategyHref = strategyTabHref('/growth/strategy', 'plans')
  const businessName = scope.shell.activeBusiness?.name || 'ธุรกิจที่เลือก'

  if (!businessId) return <ScopeNotice />
  return (
    <main className="mx-auto max-w-6xl p-5 max-md:p-3">
      <PageHeader
        eyebrow="การตลาด"
        title="แดชบอร์ดการตลาด"
        subtitle={`ความเคลื่อนไหวของแผนใน ${businessName} ผลงานจากผู้ให้บริการจะแสดงเมื่อมีแหล่งข้อมูลที่วัดได้เท่านั้น`}
        actions={data?.canWrite && <Link href={strategyTabHref('/growth/strategy', 'plans', { newPlan: true })} className="btn btn-primary"><Plus size={14} aria-hidden /> สร้างแผนใหม่</Link>}
      />
      <MarketingDataState loading={loading} error={error} retry={reload}>
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Kpi label="แผนทั้งหมด" value={plans.length} meta="แผนการตลาดที่บันทึกไว้" />
          <Kpi label="ฉบับร่าง" value={counts.DRAFT || 0} meta="รอตรวจทานหรือตัดสินใจ" tone={counts.DRAFT ? 'warn' : undefined} />
          <Kpi label="อนุมัติแล้ว" value={counts.APPROVED || 0} meta="สถานะปัจจุบันของแผน" tone={counts.APPROVED ? 'good' : undefined} />
          <Kpi label="เก็บถาวร" value={counts.ARCHIVED || 0} meta="ประวัติที่เก็บไว้" />
        </div>
        <nav className="mb-5 flex flex-wrap gap-2" aria-label="เครื่องมือวางแผนการตลาด">
          <Link href="/growth/paid-media" className="btn text-[11px]">สื่อโฆษณา (Paid Media)</Link>
          <Link href="/growth/broadcast" className="btn text-[11px]">วางแผนบรอดแคสต์</Link>
          <Link href="/growth/ask-marketing" className="btn text-[11px]">ถามข้อมูลการตลาด</Link>
          <Link href="/growth/line-sales" className="btn text-[11px]">KPI ยอดขาย LINE OA</Link>
        </nav>
        <MarketingPerformance />
        {plans.length === 0 ? (
          <EmptyState
            title="ยังไม่มีแผนการตลาด"
            hint="สร้างแผนเพื่อบันทึกวัตถุประสงค์ กลุ่มเป้าหมาย ช่องทาง งบประมาณ และกิจกรรมเป็นฉบับที่แก้ย้อนหลังไม่ได้"
            action={data?.canWrite && <Link href={strategyHref} className="btn btn-primary"><Plus size={13} aria-hidden /> สร้างแผนแรก</Link>}
          />
        ) : (
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <SectionTitle caption="รายการแผนจริงในธุรกิจที่เลือก">แผนล่าสุด</SectionTitle>
              <Link href={strategyHref} className="btn text-[11px]">ดูกลยุทธ์ <ArrowRight size={13} aria-hidden /></Link>
            </div>
            {truncated && <TruncationNotice shown={plans.length} limit={100} noun="แผน" hint="เปิดหน้ากลยุทธ์เพื่อทำงานกับรายการที่ได้รับ" />}
            <div className="space-y-2">
              {plans.map((plan) => (
                <Link key={plan.id} href={strategyTabHref('/growth/strategy', 'plans', { planId: plan.id })} className="block rounded-xl border border-[var(--border)] p-3 hover:bg-[var(--brand-surface)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--action-primary)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><p className="truncate text-xs font-bold">{plan.title || 'แผนไม่มีชื่อ'}</p><p className="mt-1 text-[10px] text-muted">{plan.code || plan.id} · ฉบับที่ {plan.currentRevision || 1}</p></div>
                    <PhasePill status={planStatus(plan)} />
                  </div>
                  {plan.progress !== undefined && <div className="mt-2"><ProgressBar percent={plan.progress} label={`ความคืบหน้าของ ${plan.title || 'แผน'}`} /></div>}
                </Link>
              ))}
            </div>
            <SourceNote>รายการแผนการตลาด ความคืบหน้าไม่ได้คำนวณจากการทำกิจกรรมเสร็จ</SourceNote>
          </Card>
        )}
      </MarketingDataState>
    </main>
  )
}
