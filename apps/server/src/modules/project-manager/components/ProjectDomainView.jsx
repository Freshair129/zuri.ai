'use client'

import { useEffect, useState } from 'react'
import { Card, EmptyState, ErrorState, Kpi, PageHeader, SectionTitle } from '@/components/ui'
import { api, LoadingCard } from './useApi'

// @req FR-251 — authorized Project users can read a scoped, read-only
// projection of the Workstream domain bindings without turning it into a
// domain grant, Feature authority, progress source or write surface.
// @spec ADR-096, SDD-019, docs/architecture/project-manager-system/23-PROJECT-DOMAIN-FEATURE-IMPLEMENTATION-BASELINE.md
// @tested tests/e2e/project-domain-view.spec.js

const UNAVAILABLE = 'UNAVAILABLE'
const UNKNOWN_COUNT = 'ไม่ทราบ'

function countLabel(value) {
  return Number.isInteger(value) && value >= 0 ? String(value) : UNKNOWN_COUNT
}

// Display mapping only: the stored/API state values stay unchanged.
function stateLabel(value) {
  if (value === UNAVAILABLE || value == null) return 'ไม่พร้อมใช้งาน'
  if (value === 'NOT_BOUND') return 'ยังไม่มีการผูกฟีเจอร์'
  return String(value).replaceAll('_', ' ')
}

function StatePill({ label, tone = 'planned' }) {
  return <span className={`pill pill-${tone}`}>{label}</span>
}

function DomainState({ label, value }) {
  const unavailable = value === UNAVAILABLE || value == null
  return (
    <div className="min-w-0 rounded-lg bg-[var(--surface-mid)] px-3 py-2">
      <dt className="text-[10px] font-semibold text-muted">{label}</dt>
      <dd className={`mt-1 break-words text-xs font-semibold ${unavailable ? 'text-muted' : ''}`}>
        {stateLabel(value)}
      </dd>
    </div>
  )
}

function DomainRow({ domain }) {
  const mapped = domain.mappingState === 'MAPPED'
  const ownership = domain.ownership || {}
  const work = domain.work || {}
  const featureIds = Array.isArray(domain.featureIds) ? domain.featureIds : []
  const technicalOwnerIds = Array.isArray(ownership.technicalOwnerIds) ? ownership.technicalOwnerIds : []
  const evidence = Array.isArray(domain.evidence) ? domain.evidence : []
  const label = !mapped ? 'โดเมนที่ไม่รู้จัก' : domain.label || 'โดเมนที่ไม่รู้จัก'

  return (
    <li
      className="card min-w-0 overflow-hidden p-4"
      data-domain-id={domain.domainId}
      data-mapping-state={domain.mappingState}
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-base font-bold">{label}</h3>
          <code className="mt-1 block break-all text-[11px] text-muted">{domain.domainId || 'ไม่มีรหัสโดเมน'}</code>
        </div>
        <StatePill label={mapped ? 'จับคู่แล้ว' : 'การผูกที่ไม่รู้จัก'} tone={mapped ? 'active' : 'planned'} />
      </div>

      <div className="mt-4 grid min-w-0 gap-2 sm:grid-cols-2">
        <div className="min-w-0 rounded-lg border border-[var(--border)] px-3 py-2">
          <p className="text-[10px] font-semibold text-muted">งานที่โดเมนนี้รองรับ</p>
          <p className="mt-1 break-words text-sm font-bold">{countLabel(work.uniqueWorkCount)} รายการงานที่ไม่ซ้ำกัน</p>
          <p className="mt-0.5 break-words text-[11px] text-muted">{countLabel(work.workstreamCount)} สายงาน</p>
        </div>
        <div className="min-w-0 rounded-lg border border-[var(--border)] px-3 py-2">
          <p className="text-[10px] font-semibold text-muted">ความรับผิดชอบ</p>
          <p className="mt-1 break-words text-sm font-bold">{countLabel(ownership.primaryWorkstreamCount)} สายงานหลัก</p>
          <p className="mt-0.5 break-words text-[11px] text-muted">{countLabel(ownership.supportingWorkstreamCount)} สายงานสนับสนุน</p>
        </div>
      </div>

      <dl className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2">
        <DomainState label="สถานะฟีเจอร์" value={domain.featureState} />
        <DomainState label="สิ่งที่ติดขัด" value={domain.blockerState} />
        <DomainState label="สถานะสัญญา" value={domain.contractState} />
        <DomainState label="สถานะช่องว่าง" value={domain.gapState} />
      </dl>

      <div className="mt-3 space-y-1 text-[11px] text-muted">
        <p>
          <span className="font-semibold text-[var(--text)]">เจ้าของด้านเทคนิค:</span>{' '}
          <span className="break-all">{technicalOwnerIds.length > 0 ? technicalOwnerIds.join(', ') : 'ยังไม่มีการบันทึก'}</span>
        </p>
        <p>
          <span className="font-semibold text-[var(--text)]">ฟีเจอร์:</span>{' '}
          {featureIds.length > 0 ? `รายงานการผูก ${featureIds.length} รายการ` : 'ยังไม่มีการผูกฟีเจอร์ของโปรเจกต์'}
        </p>
        <p>
          <span className="font-semibold text-[var(--text)]">หลักฐาน:</span>{' '}
          {evidence.length > 0 ? `${evidence.length} รายการ` : 'ยังไม่มีหลักฐาน'}
        </p>
      </div>

      {!mapped && (
        <p className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--surface-mid)] px-3 py-2 text-[11px] text-muted" role="note">
          การผูกนี้ยังไม่มีชื่อที่ตรงกันในแค็ตตาล็อก จึงแสดงรหัสที่นำเข้ามาไว้ในฐานะโดเมนที่ไม่รู้จัก
        </p>
      )}
    </li>
  )
}

function UnassignedSection({ count }) {
  const unassigned = countLabel(count)
  return (
    <Card data-view-state="unassigned">
      <SectionTitle caption="สายงานที่กำลังดำเนินการแต่ยังไม่มีการผูกโดเมนหลัก">สายงานที่ยังไม่ได้กำหนดโดเมน</SectionTitle>
      <p className="text-sm font-bold">{unassigned}</p>
      <p className="mt-1 text-xs text-muted">
        {unassigned === '0'
          ? 'ทุกสายงานที่กำลังดำเนินการมีการผูกโดเมนหลักแล้ว'
          : unassigned === UNKNOWN_COUNT
            ? 'ไม่มีจำนวนสายงานที่ยังไม่ได้กำหนดโดเมน'
            : `มี ${unassigned} สายงานที่กำลังดำเนินการและยังไม่มีการผูกโดเมนหลัก`}
      </p>
    </Card>
  )
}

function requestState(error) {
  if (error?.status === 401) {
    return {
      title: 'ต้องเข้าสู่ระบบ',
      detail: 'กรุณาเข้าสู่ระบบอีกครั้งเพื่อดูโดเมนการดำเนินงานของโปรเจกต์นี้',
      state: 'forbidden',
    }
  }
  if (error?.status === 404) {
    return {
      title: 'ไม่พบโปรเจกต์',
      detail: 'โปรเจกต์นี้ไม่พร้อมใช้งานในขอบเขตที่ได้รับอนุญาตในขณะนี้',
      state: 'not-found',
    }
  }
  return {
    title: 'โดเมนการดำเนินงานไม่พร้อมใช้งาน',
    detail: 'ไม่สามารถโหลดโดเมนการดำเนินงานของโปรเจกต์นี้ได้ กรุณาลองใหม่อีกครั้ง',
    state: 'request-failed',
  }
}

function useProjectDomainView(projectId) {
  const [state, setState] = useState({ data: null, loading: Boolean(projectId), error: null, projectId })

  useEffect(() => {
    let current = true
    if (!projectId) {
      setState({ data: null, loading: false, error: null, projectId: null })
      return () => {
        current = false
      }
    }

    setState({ data: null, loading: true, error: null, projectId })
    api(`/api/projects/${encodeURIComponent(projectId)}/domain-view`)
      .then((data) => {
        if (current) setState({ data, loading: false, error: null, projectId })
      })
      .catch((error) => {
        if (current) setState({ data: null, loading: false, error, projectId })
      })

    return () => {
      current = false
    }
  }, [projectId])

  return state
}

export default function ProjectDomainView({ projectId }) {
  const { data, loading, error, projectId: loadedProjectId } = useProjectDomainView(projectId)

  // A route transition can render once before useEffect clears the previous
  // request. Keep that frame in loading state and require the DTO to identify
  // the same Project before showing any counts or IDs.
  const requestIsCurrent = loadedProjectId === projectId
  const dataIsCurrent = !data || String(data.projectId) === String(projectId)

  if (loading || !requestIsCurrent) {
    return (
      <div data-testid="project-domain-view" data-view-state="loading" aria-label="กำลังโหลดโดเมนการดำเนินงาน">
        <LoadingCard />
      </div>
    )
  }

  if (error) {
    const failure = requestState(error)
    return (
      <div data-testid="project-domain-view" data-view-state={failure.state}>
        <ErrorState title={failure.title} detail={failure.detail} />
      </div>
    )
  }

  if (!data || !dataIsCurrent || !Array.isArray(data.domains)) {
    return (
      <div data-testid="project-domain-view" data-view-state="request-failed">
        <ErrorState title="โดเมนการดำเนินงานไม่พร้อมใช้งาน" detail="ข้อมูลโดเมนการดำเนินงานของโปรเจกต์ที่ได้รับไม่สมบูรณ์" />
      </div>
    )
  }

  const domains = data.domains
  const snapshotUnavailable = data.snapshotState === UNAVAILABLE || data.snapshotId == null

  return (
    <div className="min-w-0 space-y-5" data-testid="project-domain-view" data-view-state={domains.length === 0 ? 'empty' : 'ready'}>
      <PageHeader
        eyebrow="โปรเจกต์ · การออกแบบการส่งมอบ"
        title="โดเมนการดำเนินงาน"
        subtitle="โดเมนที่สายงานของโปรเจกต์นี้รองรับ"
        actions={<StatePill label={snapshotUnavailable ? 'สแนปชอตไม่พร้อมใช้งาน' : `สแนปชอต ${stateLabel(data.snapshotState)}`} />}
      />

      <section className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3" aria-label="สรุปโดเมนของโปรเจกต์">
        <Kpi label="รายการงานที่กำลังดำเนินการ (ไม่ซ้ำ)" value={countLabel(data.totalUniqueWorkCount)} meta="นับครั้งเดียวต่อโปรเจกต์" />
        <Kpi label="สายงานที่ยังไม่ได้กำหนดโดเมน" value={countLabel(data.unboundWorkstreamCount)} meta="ยังไม่มีการผูกโดเมนหลัก" />
        <Kpi label="จำนวนแถวโดเมน" value={String(domains.length)} meta="รวมการผูกที่จับคู่แล้วและที่ไม่รู้จัก" />
      </section>

      <Card warm>
        <p className="text-xs leading-5 text-muted" role="note">
          รายการงานถูกนับเพียงครั้งเดียวในยอดรวมของโปรเจกต์ รายการงานหนึ่งอาจปรากฏในหลายแถวโดเมนเมื่อมีทั้งการผูกหลักและการผูกสนับสนุน จึงไม่ควรนำจำนวนของแต่ละแถวมารวมกัน หน้านี้สรุปการผูกโดเมนของสายงานในโปรเจกต์และไม่เปลี่ยนแปลงงานหรือสิทธิ์ใด ๆ
        </p>
      </Card>

      <UnassignedSection count={data.unboundWorkstreamCount} />

      {domains.length === 0 ? (
        <section data-view-state="empty" aria-label="ไม่มีโดเมนการดำเนินงาน">
          <EmptyState
            title="ยังไม่มีโดเมนการดำเนินงาน"
            hint="ไม่พบการผูกโดเมนของสายงานที่กำลังดำเนินการในโปรเจกต์นี้ สายงานที่ยังไม่ได้กำหนดโดเมนยังแสดงอยู่ด้านบน"
          />
        </section>
      ) : (
        <section aria-label="โดเมนการดำเนินงาน" data-view-state="domain-list">
          <SectionTitle caption="รหัสโดเมนที่คงที่และจำนวนที่คำนวณจากสายงาน">โดเมนที่โปรเจกต์นี้รองรับ</SectionTitle>
          <ul className="grid min-w-0 gap-3 lg:grid-cols-2" aria-label="โดเมนการดำเนินงาน">
            {domains.map((domain) => <DomainRow key={domain.domainId} domain={domain} />)}
          </ul>
        </section>
      )}
    </div>
  )
}
