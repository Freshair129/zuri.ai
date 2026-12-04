'use client'

// @req FR-185 — Paid Media is an honest owner projection: unavailable metrics
// are visible without fixture rows or false zeros.
// @spec SDD-086, ADR-065
// @tested tests/unit/marketing/paid-media-revenue-render.test.js, tests/e2e/marketing-p5.spec.js

import { Card, EmptyState, PageHeader, SectionTitle } from '@/components/ui'
import { marketingStatusLabelTh } from '../marketing-labels-th'
import { useFetch } from '@/modules/project-manager/components/useApi'
import { MarketingDataState, ScopeNotice, SourceNote } from '../MarketingState'
import { PhasePill } from '../PhasePill'

function metricValue(metric) {
  if (metric?.state !== 'READY' || metric.value === null || metric.value === undefined) return 'ไม่มีข้อมูล'
  return String(metric.value)
}

// Commerce's revenue DTO already exposes baht (FR-163), so display without rescaling.
function formatThb(value) {
  if (value === null || value === undefined || value === '') return 'ไม่มีข้อมูล'
  const baht = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? Number(value)
      : Number.NaN
  if (!Number.isFinite(baht)) return 'ไม่มีข้อมูล'
  return `${baht.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท`
}

function measurementWindowLabel(window) {
  if (!window || typeof window !== 'object') return 'ไม่มีข้อมูล (ไม่มีหลักฐานช่วงเวลา)'
  const from = window.from ?? null
  const to = window.to ?? null
  if (from === null && to === null) return 'ตลอดช่วงเวลา (ไม่จำกัดวันเริ่มและสิ้นสุด)'
  if (from === null) return `ตั้งแต่ข้อมูลแรกสุดจนถึง ${to}`
  if (to === null) return `ตั้งแต่ ${from} เป็นต้นไป (ไม่จำกัดวันสิ้นสุด)`
  return `${from} ถึง ${to}`
}

export default function PaidMediaWorkspace({ businessId }) {
  const endpoint = businessId ? `/api/growth/paid-media?businessId=${encodeURIComponent(businessId)}` : null
  const { data, loading, error, reload } = useFetch(endpoint, [businessId])
  if (!businessId) return <ScopeNotice />
  const metrics = Array.isArray(data?.metrics) ? data.metrics : []
  const sources = Array.isArray(data?.sources) ? data.sources : []
  const revenue = data?.verifiedRevenue
  return (
    <main className="mx-auto max-w-6xl p-5 max-md:p-3">
      <PageHeader eyebrow="การตลาด" title="สื่อโฆษณา (Paid Media)" subtitle="ตัวเลขที่วัดได้จากผู้ให้บริการจะแสดงเมื่อมีแหล่งข้อมูลของเจ้าของข้อมูลส่งมาเท่านั้น" />
      <MarketingDataState loading={loading} error={error} retry={reload}>
        <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {metrics.map((metric) => <Card key={metric.key}><p className="break-words text-[10px] font-semibold text-muted">{metric.key}</p><p className="mt-1 text-lg font-bold">{metricValue(metric)}</p><p className="mt-1 break-all text-[10px] text-muted">{metric.reasonCode || 'ไม่มีแหล่งวัดผล'}</p></Card>)}
        </div>
        <Card className="mb-5">
          <SectionTitle caption="ตัวเลขจากผู้ให้บริการอยู่นอกสัญญาแหล่งข้อมูลที่อนุมัติ">สถานะการวัดผล</SectionTitle>
          <p className="break-words rounded-lg bg-[var(--brand-tint)] p-3 text-xs" role="status">{marketingStatusLabelTh(data?.state || 'UNKNOWN')} — ยังไม่มีตัวเลขสื่อโฆษณา หน้านี้ไม่ใช้เลขศูนย์แทนค่าที่ไม่มี</p>
          {revenue ? <div className="mt-3 min-w-0 text-xs"><p className="break-words">รายได้จากการขายที่ยืนยันแล้ว: {formatThb(revenue.verifiedNet)}</p><p className="mt-1 break-words text-muted">ช่วงเวลาที่วัดผล: {measurementWindowLabel(revenue)}</p></div> : <p className="mt-3 break-words text-xs text-muted">ยังไม่มีรายได้จากการขายที่ยืนยันแล้วในขอบเขตนี้</p>}
          <SourceNote>ข้อมูลจากเจ้าของข้อมูล: การตลาด Integration และการขาย ไม่ได้เรียกกลุ่มลูกค้าจาก CRM หรือผู้ให้บริการโฆษณา</SourceNote>
        </Card>
        <Card>
          <SectionTitle caption="แต่ละแหล่งเก็บสถานะและหลักฐานอ้างอิงของตัวเอง">แหล่งข้อมูลของเจ้าของข้อมูล</SectionTitle>
          {sources.length === 0 ? <EmptyState title="ไม่มีแหล่งข้อมูล" hint="ไม่มีการอ่านข้อมูลที่ได้รับอนุญาตส่งแหล่งข้อมูลกลับมาในธุรกิจนี้" /> : <div className="space-y-2">{sources.map((item) => <div key={`${item.owner}-${item.source}`} className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border)] p-3"><div className="min-w-0 flex-1"><p className="break-words text-xs font-bold">{item.owner} · {item.source}</p><p className="mt-1 break-all text-[10px] text-muted">{item.reasonCode || item.ref || 'ไม่มีข้อมูลอ้างอิงเพิ่มเติม'}</p><p className="mt-1 break-words text-[10px] text-muted">ช่วงเวลาที่วัดผล: {measurementWindowLabel(item.window)}</p></div><PhasePill status={item.state || 'UNKNOWN'} /></div>)}</div>}
        </Card>
      </MarketingDataState>
    </main>
  )
}
