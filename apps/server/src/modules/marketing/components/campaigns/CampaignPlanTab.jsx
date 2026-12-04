'use client'

// @req FR-160 — Campaign Plan reads the selected persisted PM handoff roadmap.
// @spec SDD-087, FR-068 — Marketing projects work; it does not create a second
// WorkItem store or infer execution from planning actions.
// @tested tests/unit/marketing-campaign-ui.test.js, tests/e2e/marketing-campaigns.spec.js

import Link from 'next/link'
import { Card, EmptyState, ProgressBar, SectionTitle, StatusPill } from '@/components/ui'
import { formatProgressPercent } from '@/modules/project-manager/progress/strategies'
import { statusLabelTh } from '@/lib/presentation/labels-th'
import { UnavailableState } from '../MarketingState'
import { campaignExecutionReceipt, campaignExecutionReady } from './campaign-contract'

function dateLabel(value) {
  if (!value) return 'ไม่มีข้อมูลวันที่'
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString() : 'ไม่มีข้อมูลวันที่'
}

function HandoffLink({ execution }) {
  const projectId = execution?.handoff?.projectId
  if (!projectId) return null
  return <Link className="btn text-[11px]" href={`/projects/${encodeURIComponent(projectId)}/roadmap`}>เปิดแผนงาน PM</Link>
}

function WorkItem({ item }) {
  return (
    <li className="rounded-lg border border-[var(--border)] bg-[var(--surface-card)] p-2">
      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-xs font-semibold">{item.title}</p><p className="text-[10px] text-muted">{item.subtype || 'งาน'} · {item.code}</p></div><StatusPill status={item.status} /></div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-[10px] text-muted"><span>เริ่ม: {dateLabel(item.startAt)}</span><span>เป้าหมาย: {dateLabel(item.targetAt)}</span>{item.assignee?.status === 'READY' ? <span>ผู้รับผิดชอบ: {item.assignee.displayName}</span> : <span>ไม่มีข้อมูลผู้รับผิดชอบ</span>}</div>
    </li>
  )
}

function ExecutionPlan({ plan, containers, items }) {
  const planContainers = containers.filter((container) => container.planId === plan.planId)
  const planItems = items.filter((item) => item.planId === plan.planId)
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-[10px] text-muted">{plan.name}</p><h3 className="text-sm font-bold">{plan.displayVocabulary?.containers?.join(' → ') || 'แผนการดำเนินงาน'}</h3><p className="mt-1 text-[10px] text-muted">{plan.displayVocabulary?.items?.join(' / ') || 'งาน'}</p></div><StatusPill status={plan.status} /></div>
       {plan.progress && <div className="mt-3"><p className="mb-1 text-[10px] text-muted">ความคืบหน้าการดำเนินงานใน PM (ไม่ใช่ผลลัพธ์การตลาด)</p><div className="flex items-center gap-3"><ProgressBar percent={plan.progress.percent} label={`ความคืบหน้าการดำเนินงานใน PM ของ ${plan.name}`} /><span className="shrink-0 text-xs font-bold">{formatProgressPercent(plan.progress.percent)}</span></div>{plan.progress.warnings?.length > 0 && <p className="mt-2 text-[10px] text-muted">{plan.progress.warnings.join(' ')}</p>}{(!plan.progress.evidence || !Array.isArray(plan.progress.evidence.kpis) || plan.progress.evidence.kpis.length === 0) && <p className="mt-1 text-[10px] text-muted">ยังไม่มีเป้าหมายหรือค่าที่วัดได้ของ KPI ใน PM ตัวเลขนี้ไม่ได้ยืนยันว่าแคมเปญสำเร็จ</p>}</div>}
      <div className="mt-3 space-y-3">
        {planContainers.map((container) => {
          const children = planItems.filter((item) => item.containerId === container.containerId)
          return <section key={container.containerId} className="rounded-lg bg-[var(--surface-mid)] p-2" aria-label={`กลุ่มงาน ${container.title}`}><div className="flex items-start justify-between gap-2"><div><p className="text-[10px] text-muted">{container.subtype} · {container.code}</p><p className="text-xs font-semibold">{container.title}</p></div><StatusPill status={container.status} /></div><p className="mt-1 text-[10px] text-muted">เริ่ม: {dateLabel(container.startAt)} · เป้าหมาย: {dateLabel(container.targetAt)}</p>{children.length > 0 ? <ul className="mt-2 space-y-2">{children.map((item) => <WorkItem key={item.workItemId} item={item} />)}</ul> : <p className="mt-2 text-[10px] text-muted">ยังไม่มีงานในกลุ่มนี้</p>}</section>
        })}
        {planItems.filter((item) => item.containerId === null).length > 0 && <ul className="space-y-2">{planItems.filter((item) => item.containerId === null).map((item) => <WorkItem key={item.workItemId} item={item} />)}</ul>}
        {!planContainers.length && !planItems.length && <EmptyState title="ยังไม่มีงานใน PM" hint="ใบส่งมอบที่เลือกใช้ได้ แต่แผนงานของมันยังไม่มีงาน" />}
      </div>
    </Card>
  )
}

export default function CampaignPlanTab({ campaign }) {
  const execution = campaign?.execution
  if (!campaignExecutionReady(campaign)) return <UnavailableState title="ยังไม่มีแผนการดำเนินงาน" hint="เลือกใบส่งมอบ PM ที่บันทึกไว้ก่อนจึงจะดูงานที่ดำเนินการได้" />
  const roadmap = execution.roadmap
  const receipt = campaignExecutionReceipt(campaign)
  const plans = Array.isArray(roadmap.plans) ? roadmap.plans : []
  const containers = Array.isArray(roadmap.containers) ? roadmap.containers : []
  const items = Array.isArray(roadmap.items) ? roadmap.items : []
  return (
    <div className="space-y-4" data-testid="marketing-campaign-plan">
      <Card warm><div className="flex flex-wrap items-center justify-between gap-3"><div><SectionTitle caption="อ่านจากใบส่งมอบ PM ที่เลือก การตลาดไม่สร้างงานซ้ำ">การดำเนินงานใน Project Manager</SectionTitle><p className="text-xs text-muted">{roadmap.project?.name || 'ไม่มีชื่อโปรเจกต์'} · {roadmap.project?.status ? statusLabelTh(roadmap.project.status) : 'ไม่มีสถานะ'}</p><p className="mt-1 text-[10px] text-muted">มุมมอง PM สดจากใบส่งมอบฉบับที่ {receipt?.revision || 'ไม่มีข้อมูล'} · {receipt?.isCurrentRevision ? 'ตรงกับบรีฟปัจจุบัน' : 'บรีฟปัจจุบันใหม่กว่า ใบส่งมอบนี้เป็นของเดิม'} แผนงานโปรเจกต์อาจรวมงานจากการส่งมอบรอบหลัง</p></div><HandoffLink execution={execution} /></div>{roadmap.meta?.warnings?.length > 0 && <p className="mt-2 text-[10px] text-muted">{roadmap.meta.warnings.join(' ')}</p>}</Card>
      {plans.length === 0 ? <EmptyState title="ยังไม่มีแผนการดำเนินงาน" hint="แผนงาน PM ที่เลือกยังไม่มีสายงานแคมเปญลูกค้าทั่วไป (B2C)" /> : plans.map((plan) => <ExecutionPlan key={plan.planId} plan={plan} containers={containers} items={items} />)}
    </div>
  )
}
