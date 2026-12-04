'use client'

import { useParams } from 'next/navigation'
import { Card, EmptyState, ErrorState, Kpi, PageHeader, ProgressBar, SectionTitle, StatusPill } from '@/components/ui'
import { LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import WorkViewTabs from '@/modules/project-manager/components/WorkViewTabs'
import { modeLabelTh } from '@/lib/presentation/labels-th'
import { formatProgressPercent } from '@/modules/project-manager/progress/strategies'
import { humanizeEnumValue, reasonLabel, resolveContainerLabel, resolveItemLabel } from '@/modules/project-manager/application/project-roadmap-labels'
import { formatDateTh } from '@/lib/presentation/format-th'

// @req FR-068 — Human-visible Execution Roadmap includes Business Goals and
// the same Project execution hierarchy used by the other Work views.
// @spec SDD-039, ADR-028, FR-070
// @tested tests/unit/project-roadmap-ui.test.js

function dateLabel(value) {
  return formatDateTh(value)
}

function Unavailable({ value }) {
  if (!value || value.status !== 'UNAVAILABLE') return null
  return <span className="text-[11px] text-muted" title={value.reasonCode}>{reasonLabel(value.reasonCode)}</span>
}

function ContractValue({ label, value }) {
  if (value?.status === 'UNAVAILABLE') {
    return <span>{label}: <Unavailable value={value} /></span>
  }
  if (Array.isArray(value)) return <span>{label}: {value.length ? value.join(', ') : '—'}</span>
  return <span>{label}: {value || '—'}</span>
}

function EvidenceKeys({ evidence }) {
  const keys = Object.keys(evidence || {})
  return <span>{keys.length ? keys.join(', ') : 'ยังไม่มีหลักฐานความคืบหน้า'}</span>
}

function GoalCard({ goal }) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] text-muted">{goal.code} · เป้าหมายธุรกิจ</p>
          <h3 className="truncate text-sm font-bold">{goal.title}</h3>
          {goal.description && <p className="mt-1 text-xs text-muted">{goal.description}</p>}
        </div>
        <StatusPill status={goal.status} />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <ProgressBar percent={goal.progress} label="ความคืบหน้าเป้าหมายธุรกิจ" />
        <span className="shrink-0 text-xs font-bold">{goal.progress}%</span>
      </div>
      <p className="mt-2 text-[10px] text-muted">เป้าหมาย: {dateLabel(goal.targetAt)}</p>
    </Card>
  )
}

function WorkItemRow({ item }) {
  return (
    <div aria-label={`${item.title} work item details`} className="rounded-lg border border-[var(--border)] bg-[var(--surface-card)] px-3 py-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] text-muted" title={`${item.typedId.key} = ${item.typedId.value}`}>{item.code} · {item.subtype}</p>
          <p className="truncate text-xs font-semibold">{item.title}</p>
        </div>
        <StatusPill status={item.status} />
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted">
        <span>กำหนดเสร็จ: {dateLabel(item.targetAt)}</span>
        <span>เริ่ม: {dateLabel(item.startAt)}</span>
        {item.assignee.status === 'READY' ? <span>ผู้รับผิดชอบ: {item.assignee.displayName}</span> : <Unavailable value={item.assignee} />}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted" aria-label="รายละเอียดรายการงาน">
        <ContractValue label="แท็ก" value={item.tags} />
        <ContractValue label="เกณฑ์" value={item.criteria} />
        <ContractValue label="หลักฐานการเสร็จงาน" value={item.evidence} />
      </div>
    </div>
  )
}

function PlanSection({ plan, containers, items }) {
  const planContainers = containers.filter((container) => container.planId === plan.planId)
  const planItems = items.filter((item) => item.planId === plan.planId)
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] text-muted" title={`Plan ID: ${plan.planId}`}>{plan.planCode} · {modeLabelTh(plan.executionModeId)}</p>
          <h3 className="text-sm font-bold">{plan.name}</h3>
          <p className="mt-1 text-[10px] text-muted">{plan.displayVocabulary.containers.join(' → ')} → {plan.displayVocabulary.items.join(' / ')}</p>
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted" aria-label="Execution plan identities">
            <span>Execution contract: {plan.executionContractId || '—'}</span>
            <span title={plan.currentContainerId ? `Current container ID: ${plan.currentContainerId}` : undefined}>
              Current container: {resolveContainerLabel(containers, plan.currentContainerId) || '—'}
            </span>
          </div>
        </div>
        <StatusPill status={plan.status} />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <ProgressBar percent={plan.progress.percent} label={`${plan.name} progress`} />
        <span className="shrink-0 text-xs font-bold">{formatProgressPercent(plan.progress.percent)}</span>
      </div>
      <p className="mt-2 text-[10px] text-muted">หลักฐานความคืบหน้า: <EvidenceKeys evidence={plan.progress.evidence} /></p>
      <div className="mt-3 space-y-2">
        {planContainers.map((container) => (
          <div key={container.containerId} className="rounded-lg bg-[var(--surface-mid)] px-3 py-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] text-muted" title={`${container.typedId.key} = ${container.typedId.value}`}>{container.code} · {container.subtype}</p>
                <p className="text-xs font-semibold">{container.title}</p>
              </div>
              <StatusPill status={container.status} />
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted" aria-label="รายละเอียดกลุ่มงาน">
              <span title={container.parentContainerId ? `Parent container ID: ${container.parentContainerId}` : undefined}>
                กลุ่มหลัก: {resolveContainerLabel(containers, container.parentContainerId) || '—'}
              </span>
              <span>เริ่ม: {dateLabel(container.startAt)}</span>
              <span>กำหนดเสร็จ: {dateLabel(container.targetAt)}</span>
              <ContractValue label="หลักฐานความคืบหน้า" value={container.progressEvidence} />
              <span>ปิดงาน: เสร็จ {container.closure.completed} · เปิดอยู่ {container.closure.open} · ติดขัด {container.closure.blocked} · ยกไป {container.closure.carryOver ?? '—'}</span>
            </div>
            <div className="mt-2 space-y-2">
              {planItems.filter((item) => item.containerId === container.containerId).map((item) => <WorkItemRow key={item.workItemId} item={item} />)}
            </div>
          </div>
        ))}
        {planItems.filter((item) => item.containerId === null).map((item) => <WorkItemRow key={item.workItemId} item={item} />)}
        {!planContainers.length && !planItems.length && <p className="text-xs text-muted">ยังไม่มีงานที่บันทึกไว้</p>}
      </div>
    </Card>
  )
}

export default function ProjectRoadmapPage() {
  const { projectId } = useParams()
  const roadmap = useFetch(projectId ? `/api/projects/${projectId}/roadmap` : null)

  if (roadmap.loading) return <LoadingCard />
  if (roadmap.error) return <ErrorState title="ยังแสดงแผนการดำเนินงานไม่ได้" detail={roadmap.error} retry={roadmap.reload} />
  if (!roadmap.data) return <ErrorState title="ไม่พบโปรเจกต์" />

  const data = roadmap.data
  return (
    <div>
      <PageHeader
        eyebrow="งานโปรเจกต์ · แผนการดำเนินงาน"
        title={data.project.name}
        subtitle={`${data.project.code} · ภาพรวมการดำเนินงานของโปรเจกต์`}
        actions={<StatusPill status={data.project.status} />}
      />
      <WorkViewTabs projectId={projectId} />

      <div className="mb-4 grid grid-cols-5 gap-3 max-xl:grid-cols-3 max-md:grid-cols-2">
        <Kpi label="งานทั้งหมด" value={data.summary.total} />
        <Kpi label="งานค้าง" value={data.summary.backlog} />
        <Kpi label="เปิดอยู่" value={data.summary.open} />
        <Kpi label="เสร็จแล้ว" value={data.summary.completed} tone="good" />
        <Kpi label="ติดขัด" value={data.summary.blocked} tone={data.summary.blocked ? 'warn' : 'good'} />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 max-lg:grid-cols-1">
        <Card warm>
          <SectionTitle caption="สรุปความคืบหน้าตามกลยุทธ์ของโปรเจกต์">ความคืบหน้าโปรเจกต์</SectionTitle>
          <div className="flex items-center gap-3">
            <ProgressBar percent={data.project.progress.percent} label="ความคืบหน้าโปรเจกต์" />
            <span className="shrink-0 text-sm font-bold">{formatProgressPercent(data.project.progress.percent)}</span>
          </div>
          {data.project.progress.warnings.length > 0 && <p className="mt-2 text-[10px] text-muted">{data.project.progress.warnings.join(' ')}</p>}
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted" aria-label="ข้อมูลอ้างอิงของแผนโปรเจกต์">
            <ContractValue label="รหัสเป้าหมายธุรกิจที่เชื่อมไว้" value={data.project.goalIds} />
            <ContractValue label="รหัสความเสี่ยงของโปรเจกต์" value={data.project.riskIds} />
            <ContractValue label="แหล่งข้อมูลที่ใช้อยู่" value={data.sources} />
          </div>
        </Card>
        <Card>
          <SectionTitle caption={`กำหนดส่ง: ${humanizeEnumValue(data.summary.deadlineState)}`}>ผลลัพธ์ของโปรเจกต์</SectionTitle>
          <p className="text-sm font-semibold">{data.project.outcome || 'ยังไม่ได้บันทึกผลลัพธ์ของโปรเจกต์'}</p>
          <p className="mt-2 text-[10px] text-muted">กำหนดเสร็จ: {dateLabel(data.project.targetAt)}</p>
          <div className="mt-2"><Unavailable value={data.project.accountableOwner} /></div>
        </Card>
      </div>

      <section aria-labelledby="business-goals-heading" className="mb-4">
        <div id="business-goals-heading"><SectionTitle caption="ดูได้อย่างเดียว เป็นข้อมูลจากกลยุทธ์ธุรกิจ">เป้าหมายธุรกิจ</SectionTitle></div>
        {data.goals.length === 0 ? (
          <EmptyState title="ยังไม่ได้เชื่อมเป้าหมายธุรกิจ" hint="ผลลัพธ์ของโปรเจกต์ยังแยกอิสระ เชื่อมเป้าหมายธุรกิจที่มีอยู่จากกลยุทธ์ธุรกิจได้" />
        ) : (
          <div className="grid grid-cols-2 gap-3 max-lg:grid-cols-1">{data.goals.map((goal) => <GoalCard key={goal.id} goal={goal} />)}</div>
        )}
      </section>

      <section aria-labelledby="plans-heading" className="mb-4">
        <div id="plans-heading"><SectionTitle caption="โครงสร้างเดียว ใช้คำเรียกตามรูปแบบการทำงาน">แผนการดำเนินงาน</SectionTitle></div>
        {data.plans.length === 0 ? <EmptyState title="ยังไม่มีแผนการดำเนินงาน" hint="นำเข้าแผนงานจากเอเจนต์เพื่อแสดงในแผนการดำเนินงาน" /> : (
          <div className="space-y-3">{data.plans.map((plan) => <PlanSection key={plan.planId} plan={plan} containers={data.containers} items={data.items} />)}</div>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 max-lg:grid-cols-1">
        <Card>
          <SectionTitle caption={`${data.dependencies.items.length} ความเชื่อมโยงภายในโปรเจกต์`}>ความเชื่อมโยงและสิ่งที่ติดขัด</SectionTitle>
          <ul aria-label="รายการความเชื่อมโยง" className="space-y-2">
            {data.dependencies.items.length === 0 ? <li className="text-xs text-muted">ยังไม่มีความเชื่อมโยงภายในโปรเจกต์</li> : data.dependencies.items.map((edge) => (
              <li
                key={edge.id}
                className="rounded-lg bg-[var(--surface-mid)] px-3 py-2 text-xs"
                title={`${edge.source.endpointType}:${edge.source.endpointId} → ${edge.target.endpointType}:${edge.target.endpointId}`}
              >
                <p><span className="font-semibold">{edge.source.code || edge.source.title}</span> → <span className="font-semibold">{edge.target.code || edge.target.title}</span> <span className="ml-2 text-muted">{edge.dependencyType}</span></p>
                <p className="mt-1 text-[10px] text-muted">สาเหตุที่ติดขัด: {edge.blockedReason || '—'} · งานที่ได้รับผลกระทบ: {resolveItemLabel(data.items, edge.affectedItemId) || '—'}</p>
                <p className="text-[10px] text-muted">ผู้ดูแลสิ่งที่ติดขัด: {edge.blockingOwner?.status === 'UNAVAILABLE' ? <Unavailable value={edge.blockingOwner} /> : edge.blockingOwner?.displayName || '—'}</p>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <SectionTitle caption="ด่านที่ต้องผ่านและการตัดสินใจปิดงาน">การปิดงาน</SectionTitle>
          <p className="text-xs">เสร็จ: {data.closure.summary.completed} · เปิดอยู่: {data.closure.summary.open} · ติดขัด: {data.closure.summary.blocked}</p>
          <p className="mt-1 text-xs">ยกไปรอบถัดไป: {data.closure.summary.carryOver ?? '—'}</p>
          <div className="mt-2"><Unavailable value={data.closure.decision} /></div>
          <div className="mt-3 space-y-1 text-xs">
            {data.closure.gates.length === 0 ? <p className="text-muted">ยังไม่มีด่านตรวจที่บันทึกไว้</p> : data.closure.gates.map((gate) => (
              <p key={gate.id} title={`Gate ID: ${gate.id}`}>{gate.code} · {gate.title} · {gate.status} · หลักฐาน: {gate.evidencePresent ? 'มี' : 'ยังไม่มี'}</p>
            ))}
          </div>
        </Card>
      </div>

      <Card>
        <SectionTitle caption="ข้อมูลอ้างอิงประกอบ ดูได้อย่างเดียว">ข้อมูลอ้างอิงรหัส</SectionTitle>
        <div aria-label="ข้อมูลอ้างอิงรหัส" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <ContractValue label="ข้อมูลอ้างอิงรหัส" value={data.identityRefs} />
        </div>
      </Card>

      <p className="mt-4 text-[10px] text-muted">เป้าหมายธุรกิจเป็นของกลยุทธ์ธุรกิจ ส่วนความเสี่ยง แท็ก เกณฑ์ แหล่งข้อมูล และการตัดสินใจปิดงาน จะแสดงว่า "ยังไม่มีข้อมูล" จนกว่าระบบที่เกี่ยวข้องจะพร้อม</p>
    </div>
  )
}
