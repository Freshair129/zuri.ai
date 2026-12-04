'use client'

// @req FR-162 — one Operations collection renders Intake, Calendar, Approvals
// and Handoffs from a single aggregate response with explicit source states.
// @spec SDD-089, SEC-001, SEC-003
// @tested tests/unit/marketing/marketing-operations-ui.test.js

import Link from 'next/link'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Card, DataTable, EmptyState, PageHeader, TruncationNotice } from '@/components/ui'
import { useFetch } from '@/modules/project-manager/components/useApi'
import { InlineNotice, MarketingDataState, ScopeNotice, UnavailableState } from '../MarketingState'
import { PhasePill } from '../PhasePill'
import { MarketingTabs } from '../MarketingTabs'
import {
  OPERATIONS_TABS,
  formatOperationsDate,
  handoffPagePath,
  intakePagePath,
  operationsCollectionPath,
  operationsPagePath,
  sectionFor,
} from './operations-contract'

function responseForScope(data, businessId) {
  return data?.businessId === businessId ? data : null
}

function SourceState({ section, noun }) {
  if (section.state === 'UNAVAILABLE' || section.state === 'FORBIDDEN') return <UnavailableState title={`${noun}${section.state === 'FORBIDDEN' ? 'ไม่ได้รับอนุญาต' : 'ยังไม่พร้อมใช้งาน'}`} hint={section.warnings?.[0] || 'แหล่งข้อมูลของเจ้าของข้อมูลไม่อนุญาตให้แสดงข้อมูลนี้'} />
  if (section.state === 'STALE') return <InlineNotice>ข้อมูล{noun}ล้าสมัย โหลดแหล่งข้อมูลของเจ้าของข้อมูลใหม่ก่อนดำเนินการ</InlineNotice>
  if (section.state === 'PARTIAL') return <InlineNotice>ข้อมูล{noun}ไม่ครบ บางรายการจากแหล่งข้อมูลไม่พร้อมใช้งานและแสดงเป็นไม่พร้อมใช้งาน</InlineNotice>
  if (!section.rows?.length) return <EmptyState title={`ยังไม่มี${noun}`} hint="สร้างหรือเชื่อมรายการของเจ้าของข้อมูลก่อน จึงจะแสดงข้อมูลในหน้านี้ได้" />
  return null
}

function IntakeView({ section, query }) {
  const rows = useMemo(() => section.rows.filter((row) => !query || [row.title, row.capability, row.objective, row.status].join(' ').toLowerCase().includes(query.toLowerCase())), [section.rows, query])
  const empty = SourceState({ section: { ...section, rows }, noun: 'คำของาน' })
  if (empty) return empty
  return <Card data-testid="marketing-operations-intake-list"><DataTable columns={[
    { key: 'title', label: 'คำขอ', render: (row) => <Link className="font-semibold underline-offset-2 hover:underline" href={intakePagePath(row.id)}>{row.title}</Link> },
    { key: 'capability', label: 'ความสามารถที่ต้องการ', render: (row) => row.capability },
    { key: 'requiredAt', label: 'ต้องการภายใน', render: (row) => formatOperationsDate(row.requiredAt) },
    { key: 'status', label: 'สถานะ', render: (row) => <PhasePill status={row.status} /> },
  ]} rows={rows} rowKey={(row) => row.id} /></Card>
}

function CalendarView({ section }) {
  const empty = SourceState({ section, noun: 'รายการส่งมอบในปฏิทิน' })
  if (empty) return empty
  return <Card data-testid="marketing-operations-calendar"><DataTable columns={[
    { key: 'title', label: 'รายการ PM', render: (row) => row.projectId ? <Link className="font-semibold underline-offset-2 hover:underline" href={`/projects/${encodeURIComponent(row.projectId)}/roadmap`}>{row.title}</Link> : row.title },
    { key: 'recordType', label: 'ประเภท', render: (row) => row.recordType },
    { key: 'targetAt', label: 'เป้าหมาย', render: (row) => formatOperationsDate(row.targetAt) },
    { key: 'status', label: 'สถานะ', render: (row) => <PhasePill status={row.status || 'UNKNOWN'} /> },
  ]} rows={section.rows} rowKey={(row) => row.id} /></Card>
}

function ApprovalsView({ section }) {
  const empty = SourceState({ section, noun: 'รายการอนุมัติ' })
  if (empty) return empty
  return <Card data-testid="marketing-operations-approvals"><DataTable columns={[
    { key: 'title', label: 'การอนุมัติ', render: (row) => row.title },
    { key: 'sourceType', label: 'แหล่งที่มา', render: (row) => row.sourceType },
    { key: 'revision', label: 'ฉบับ', render: (row) => `v${row.revision}` },
    { key: 'status', label: 'สถานะ', render: (row) => <PhasePill status={row.status} /> },
    { key: 'updatedAt', label: 'อัปเดตล่าสุด', render: (row) => formatOperationsDate(row.updatedAt) },
  ]} rows={section.rows} rowKey={(row) => row.id} /></Card>
}

function HandoffsView({ section }) {
  const empty = SourceState({ section, noun: 'ใบส่งมอบ' })
  if (empty) return empty
  return <Card data-testid="marketing-operations-handoffs"><DataTable columns={[
    { key: 'title', label: 'การส่งมอบ', render: (row) => <Link className="font-semibold underline-offset-2 hover:underline" href={handoffPagePath(row.id)}>{row.title}</Link> },
    { key: 'projectId', label: 'โปรเจกต์ PM', render: (row) => row.projectId || 'ไม่มีข้อมูล' },
    { key: 'status', label: 'ใบส่งมอบ', render: (row) => <PhasePill status={row.status} /> },
    { key: 'createdAt', label: 'ขอเมื่อ', render: (row) => formatOperationsDate(row.createdAt) },
  ]} rows={section.rows} rowKey={(row) => row.id} /></Card>
}

export default function OperationsCollection({ businessId, tab = 'intake' }) {
  const [query, setQuery] = useState('')
  const dataRequest = useFetch(businessId ? operationsCollectionPath(businessId, tab) : null, [businessId, tab])
  const data = responseForScope(dataRequest.data, businessId)
  const section = sectionFor(data, tab)
  const hrefForTab = (nextTab) => operationsPagePath(nextTab, query ? { q: query } : {})
  if (!businessId) return <ScopeNotice />
  return <main className="mx-auto max-w-6xl p-5 max-md:p-3">
    <PageHeader eyebrow="การตลาด / งานปฏิบัติการ" title="งานปฏิบัติการการตลาด" subtitle="ประสานคำขอและดูใบส่งมอบของเจ้าของข้อมูล โดยไม่ต้องสร้างระบบงานที่สอง" actions={data?.canWrite && <Link href="/growth/operations/new" className="btn btn-primary"><Plus size={14} aria-hidden /> สร้างคำของาน</Link>} />
    <MarketingTabs tabs={OPERATIONS_TABS} activeKey={tab} hrefForTab={hrefForTab} ariaLabel="ส่วนของงานปฏิบัติการการตลาด" />
    <MarketingDataState loading={dataRequest.loading && !data} error={dataRequest.error} retry={dataRequest.reload}>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><label className="min-w-[220px] flex-1"><span className="mb-1 block text-[11px] font-bold text-muted">กรองรายการที่แสดงอยู่</span><input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ค้นหาชื่อ ความสามารถ หรือสถานะ" /></label><span className="text-[10px] text-muted">ข้อมูลอัปเดตเมื่อ {formatOperationsDate(section.lastUpdated || data?.generatedAt)}</span></div>
      {section.truncated && <TruncationNotice shown={section.rows.length} limit={100} noun="รายการ" hint="ค้นหาได้ในรายการที่เจ้าของข้อมูลส่งมาสำหรับธุรกิจนี้" />}
      {tab === 'intake' && <IntakeView section={section} query={query} />}
      {tab === 'calendar' && <CalendarView section={section} />}
      {tab === 'approvals' && <ApprovalsView section={section} />}
      {tab === 'handoffs' && <HandoffsView section={section} />}
    </MarketingDataState>
  </main>
}
