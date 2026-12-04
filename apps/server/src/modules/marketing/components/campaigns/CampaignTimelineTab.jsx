'use client'

// @req FR-160 — Campaign Timeline projects the selected PM receipt schedule,
// dependencies and gates using the authoritative roadmap read model.
// @spec SDD-087, FR-068 — Marketing dates and PM dates remain visibly distinct.
// @tested tests/unit/marketing-campaign-ui.test.js, tests/e2e/marketing-campaigns.spec.js

import { Card, EmptyState, SectionTitle, StatusPill } from '@/components/ui'
import { UnavailableState } from '../MarketingState'
import { campaignExecutionReceipt, campaignExecutionReady } from './campaign-contract'

function dateLabel(value) {
  if (!value) return 'ไม่มีข้อมูลวันที่'
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString() : 'ไม่มีข้อมูลวันที่'
}

function scheduleRows(roadmap) {
  const rows = []
  if (roadmap?.project) rows.push({ id: `project-${roadmap.project.id}`, label: roadmap.project.name, kind: 'โปรเจกต์', startAt: roadmap.project.startAt, targetAt: roadmap.project.targetAt, status: roadmap.project.status })
  for (const plan of roadmap?.plans || []) rows.push({ id: `plan-${plan.planId}`, label: plan.name, kind: 'แผนการดำเนินงาน', startAt: plan.startAt, targetAt: plan.targetAt, status: plan.status })
  for (const container of roadmap?.containers || []) rows.push({ id: `container-${container.containerId}`, label: container.title, kind: container.subtype, startAt: container.startAt, targetAt: container.targetAt, status: container.status })
  for (const item of roadmap?.items || []) rows.push({ id: `item-${item.workItemId}`, label: item.title, kind: item.subtype, startAt: item.startAt, targetAt: item.targetAt, status: item.status })
  return rows.filter((row) => row.startAt || row.targetAt)
}

export default function CampaignTimelineTab({ campaign }) {
  const execution = campaign?.execution
  if (!campaignExecutionReady(campaign)) return <UnavailableState title="ยังไม่มีไทม์ไลน์ของแคมเปญ" hint="ไทม์ไลน์จะแสดงเมื่อผูกแคมเปญกับใบส่งมอบ PM ที่บันทึกไว้แล้ว" />
  const roadmap = execution.roadmap
  const receipt = campaignExecutionReceipt(campaign)
  const rows = scheduleRows(roadmap)
  return (
    <div className="space-y-4" data-testid="marketing-campaign-timeline">
      <Card>
        <SectionTitle caption="วันที่ดำเนินงานใน PM แยกจากปฏิทินในบรีฟแคมเปญ">กำหนดการดำเนินงาน</SectionTitle>
        <p className="mb-3 text-[10px] text-muted">มุมมอง PM สดจากใบส่งมอบฉบับที่ {receipt?.revision || 'ไม่มีข้อมูล'} · {receipt?.isCurrentRevision ? 'ตรงกับบรีฟปัจจุบัน' : 'บรีฟปัจจุบันใหม่กว่า ใบส่งมอบนี้เป็นของเดิม'} แผนงานโปรเจกต์อาจรวมงานจากการส่งมอบรอบหลัง</p>
        {rows.length === 0 ? <EmptyState title="ยังไม่มีวันที่ใน PM" hint="ใบส่งมอบที่เลือกไม่มีวันที่กำหนดของโปรเจกต์ แผนการดำเนินงาน กลุ่มงาน หรือรายการงาน" /> : <div className="overflow-x-auto"><table className="w-full min-w-[38rem] border-collapse text-xs"><thead><tr className="border-b border-[var(--border)] text-left text-[10px] text-muted"><th className="p-2">งาน</th><th className="p-2">ประเภท</th><th className="p-2">เริ่ม</th><th className="p-2">เป้าหมาย</th><th className="p-2">สถานะ</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-b border-[var(--border)] last:border-0"><td className="p-2 font-semibold">{row.label}</td><td className="p-2 text-muted">{row.kind}</td><td className="p-2 text-muted">{dateLabel(row.startAt)}</td><td className="p-2 text-muted">{dateLabel(row.targetAt)}</td><td className="p-2"><StatusPill status={row.status} /></td></tr>)}</tbody></table></div>}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><SectionTitle caption={`${roadmap.dependencies?.items?.length || 0} ความสัมพันธ์ในข้อมูล PM`}>งานที่ต้องรอกัน</SectionTitle>{roadmap.dependencies?.status === 'UNAVAILABLE' ? <p className="text-xs text-muted">ไม่มีข้อมูลงานที่ต้องรอกัน: {roadmap.dependencies.reasonCode || 'ไม่ระบุเหตุผล'}</p> : roadmap.dependencies?.items?.length ? <ul className="space-y-2 text-xs">{roadmap.dependencies.items.map((edge) => <li key={edge.id} className="rounded-lg bg-[var(--surface-mid)] p-2"><p className="font-semibold">{edge.source?.title || edge.source?.code || 'ไม่มีต้นทาง'} → {edge.target?.title || edge.target?.code || 'ไม่มีปลายทาง'}</p><p className="mt-1 text-[10px] text-muted">{edge.dependencyType} · {edge.blockedReason || 'ไม่ได้ระบุเหตุที่ติดขัด'}</p></li>)}</ul> : <p className="text-xs text-muted">ยังไม่มีงานที่ต้องรอกันในโปรเจกต์</p>}</Card>
        <Card><SectionTitle caption="จุดตรวจความพร้อมเป็นของ Project Manager">จุดตรวจ</SectionTitle>{roadmap.closure?.gates?.length ? <ul className="space-y-2 text-xs">{roadmap.closure.gates.map((gate) => <li key={gate.id} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--surface-mid)] p-2"><div className="min-w-0"><p className="truncate font-semibold">{gate.title}</p><p className="text-[10px] text-muted">เป้าหมาย: {dateLabel(gate.targetAt)} · {gate.required ? 'จำเป็น' : 'ไม่บังคับ'}</p></div><StatusPill status={gate.status} /></li>)}</ul> : <p className="text-xs text-muted">ยังไม่มีจุดตรวจใน PM</p>}</Card>
      </div>
    </div>
  )
}
