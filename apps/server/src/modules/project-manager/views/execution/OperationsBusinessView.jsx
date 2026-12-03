'use client'

import Link from 'next/link'
import { useScope } from '@/context/ScopeContext'
import { Card, EmptyState, ErrorState, PageHeader, ProgressBar, StatusPill } from '@/components/ui'
import { formatProgressPercent } from '../../progress/strategies'
import { LoadingCard, useFetch } from '../../components/useApi'
import { buildOperationsWorkstreamViewModel } from './operations-business-read-model'
import { formatDateTh } from '@/lib/presentation/format-th'

function EvidenceSummary({ result }) {
  const evidence = result.evidence || {}
  const metrics = []
  if (Number.isFinite(evidence.slaMet) && Number.isFinite(evidence.slaTotal)) {
    metrics.push(`ผ่านเกณฑ์บริการ ${evidence.slaMet}/${evidence.slaTotal}`)
  }
  if (Number.isFinite(evidence.incidents)) metrics.push(`เหตุขัดข้อง ${evidence.incidents}`)
  if (Number.isFinite(evidence.itemCount)) metrics.push(`รายการที่ติดตาม ${evidence.itemCount}`)
  return (
    <div className="mt-3 border-t border-[var(--border)] pt-3 text-xs">
      <p className="font-semibold">ข้อมูลที่ใช้คำนวณความคืบหน้า</p>
      {metrics.length > 0
        ? <p className="mt-1 text-muted">{metrics.join(' · ')}</p>
        : <p className="mt-1 text-muted">ยังไม่มีข้อมูลตัวชี้วัดงานประจำของกลุ่มงานนี้</p>}
      <p className="mt-1 text-[11px] text-muted">ยังไม่มีเอกสารอ้างอิงแนบกับรายการนี้</p>
      {(result.warnings || []).length > 0 && (
        <ul className="mt-2 list-disc pl-4 text-[11px] text-muted">
          {result.warnings.map((warning, index) => <li key={`${index}-${warning}`}>{warning}</li>)}
        </ul>
      )}
    </div>
  )
}

function OperationsWorkstream({ workstream }) {
  const { progress: result, earliestRecordedTargetAt: due, project } = buildOperationsWorkstreamViewModel(workstream)
  return (
    <Card id={`workstream-${workstream.id}`} className="mb-4 scroll-mt-24">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-bold">{workstream.name}</h2>
          <p className="mt-1 text-xs text-muted">
            โปรเจกต์: {project?.name || project?.code || 'โปรเจกต์'}
            {due ? ` · วันเป้าหมายที่ใกล้ที่สุด ${formatDateTh(due)}` : ' · ยังไม่ได้ระบุวันเป้าหมาย'}
          </p>
        </div>
        <StatusPill status={workstream.status} />
      </div>
      <div className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-2xl font-bold">{formatProgressPercent(result.percent)}</span>
        <span className="text-xs text-muted">คำนวณจากข้อมูลงานที่บันทึกไว้</span>
      </div>
      <div className="mt-2"><ProgressBar percent={result.percent} label={`ความคืบหน้า ${workstream.name}`} /></div>
      <EvidenceSummary result={result} />
      <div className="mt-4 flex flex-wrap gap-3 text-xs">
        {project?.id && (
          <Link className="font-semibold text-[var(--accent)] hover:underline" href={`/projects/${project.id}`}>
            เปิดโปรเจกต์ที่เป็นเจ้าของ
          </Link>
        )}
        {project?.id && (
          <Link className="font-semibold text-[var(--accent)] hover:underline" href={`/projects/${project.id}/execution/operations#workstream-${workstream.id}`}>
            เปิดกลุ่มงานในโปรเจกต์
          </Link>
        )}
      </div>
    </Card>
  )
}

export default function OperationsBusinessView() {
  const { shell, currentBusiness, loaded } = useScope()
  const businessId = shell.activeBusinessId || null
  const businessQuery = businessId ? `&businessId=${encodeURIComponent(businessId)}` : ''
  const { data, loading, error, reload } = useFetch(
    businessId ? `/api/workstreams?executionMode=OPERATIONS${businessQuery}` : null,
    [],
    businessId,
  )

  return (
    <div>
      <PageHeader
        eyebrow="จัดการงาน · รูปแบบการทำงาน"
        title="งานประจำ"
        subtitle={currentBusiness ? `กลุ่มงานประจำของ ${currentBusiness.name} (อ่านอย่างเดียว)` : 'กลุ่มงานประจำของธุรกิจที่เลือก'}
      />
      {!loaded && <LoadingCard />}
      {loaded && !businessId && (
        <EmptyState title="เลือกธุรกิจ" hint="เลือกธุรกิจเพื่อดูกลุ่มงานประจำ" />
      )}
      {businessId && loading && <LoadingCard />}
      {businessId && error && <ErrorState detail={error} retry={reload} />}
      {businessId && !loading && !error && (!data || data.length === 0) && (
        <EmptyState title="ยังไม่มีกลุ่มงานประจำ" hint="ธุรกิจนี้ยังไม่มีกลุ่มงานที่ใช้รูปแบบงานประจำ" />
      )}
      {businessId && !loading && !error && (data || []).map((workstream) => (
        <OperationsWorkstream key={workstream.id} workstream={workstream} />
      ))}
    </div>
  )
}
