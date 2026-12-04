'use client'

// @req FR-160 — Campaign collection is a bounded Business-scoped projection
// with list/board presentation, phase filtering and a native create entry.
// @spec SDD-087, SEC-001 — no PM project or provider campaign is inferred from
// a title, label or mockup fixture.
// @tested tests/unit/marketing-campaign-ui.test.js, tests/e2e/marketing-campaigns.spec.js

import Link from 'next/link'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Card, DataTable, EmptyState, PageHeader, TruncationNotice } from '@/components/ui'
import { useFetch } from '@/modules/project-manager/components/useApi'
import { MarketingDataState, ScopeNotice, UnavailableState } from '../MarketingState'
import { PhasePill } from '../PhasePill'
import { marketingStatusLabelTh } from '../marketing-labels-th'
import { CAMPAIGN_PHASES, campaignBudget, campaignChannelLabel, campaignDateWindow, campaignPhase, growthCampaignPagePath, growthCampaignsPath } from './campaign-contract'

function campaignRows(data) {
  return Array.isArray(data?.campaigns) ? data.campaigns : []
}

function filteredCampaigns(campaigns, query, phase) {
  const needle = query.trim().toLowerCase()
  return campaigns.filter((campaign) => {
    if (phase && campaignPhase(campaign) !== phase) return false
    if (!needle) return true
    const text = [campaign.title, campaign.code, ...(campaign.channels || []).map(campaignChannelLabel)].join(' ').toLowerCase()
    return text.includes(needle)
  })
}

function listColumns() {
  return [
    {
      key: 'title',
      label: 'แคมเปญ',
      render: (campaign) => <Link className="font-semibold underline-offset-2 hover:underline" href={growthCampaignPagePath(campaign.id)}>{campaign.title || 'แคมเปญไม่มีชื่อ'}</Link>,
    },
    { key: 'channels', label: 'ช่องทาง', render: (campaign) => (campaign.channels || []).map(campaignChannelLabel).join(' · ') || 'ไม่มีข้อมูลช่องทาง' },
    { key: 'phase', label: 'ระยะ', render: (campaign) => <PhasePill status={campaignPhase(campaign)} /> },
    { key: 'window', label: 'ช่วงเวลา', render: campaignDateWindow },
    { key: 'budget', label: 'งบประมาณ', render: campaignBudget },
  ]
}

function Board({ campaigns }) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5" data-testid="marketing-campaign-board">
      {CAMPAIGN_PHASES.map((phase) => {
        const rows = campaigns.filter((campaign) => campaignPhase(campaign) === phase)
        return (
          <section key={phase} className="min-h-32 rounded-xl bg-[var(--surface-mid)] p-2" aria-labelledby={`campaign-phase-${phase}`}>
            <div className="mb-2 flex items-center justify-between gap-2 px-1"><h2 id={`campaign-phase-${phase}`} className="text-[11px] font-bold">{marketingStatusLabelTh(phase)}</h2><span className="text-[10px] text-muted">{rows.length}</span></div>
            <div className="space-y-2">
              {rows.map((campaign) => (
                <Link key={campaign.id} href={growthCampaignPagePath(campaign.id)} className="block rounded-lg border border-[var(--border)] bg-[var(--surface-card)] p-2 hover:bg-[var(--brand-surface)]">
                  <p className="truncate text-xs font-semibold">{campaign.title || 'แคมเปญไม่มีชื่อ'}</p>
                  <p className="mt-1 text-[10px] text-muted">{campaignDateWindow(campaign)}</p>
                  <p className="mt-1 text-[10px] text-muted">{campaignBudget(campaign)}</p>
                </Link>
              ))}
              {rows.length === 0 && <p className="px-1 py-3 text-[10px] text-muted">ไม่มีแคมเปญ</p>}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export default function CampaignCollection({ businessId }) {
  const [view, setView] = useState('list')
  const [phase, setPhase] = useState('')
  const [query, setQuery] = useState('')
  const { data, loading, error, reload } = useFetch(businessId ? growthCampaignsPath(businessId) : null, [businessId])
  const campaigns = useMemo(() => filteredCampaigns(campaignRows(data), query, phase), [data, phase, query])

  if (!businessId) return <ScopeNotice />
  const canWrite = data?.canWrite === true
  const truncated = data?.truncated === true

  return (
    <main className="mx-auto max-w-6xl p-5 max-md:p-3">
      <PageHeader
        eyebrow="การตลาด / แคมเปญ"
        title="แคมเปญ"
        subtitle="หนึ่งแคมเปญเชื่อมการวางแผนกับการทำงานใน PM ได้ แคมเปญของผู้ให้บริการโฆษณาเป็นรายการแยกต่างหาก"
        actions={canWrite && <Link href="/growth/campaigns/new" className="btn btn-primary"><Plus size={14} aria-hidden /> สร้างแคมเปญ</Link>}
      />
      <MarketingDataState loading={loading} error={error} retry={reload}>
        <div className="mb-4 flex flex-wrap items-end gap-2" data-testid="marketing-campaign-controls">
          <label className="min-w-[220px] flex-1"><span className="mb-1 block text-[11px] font-bold text-muted">ค้นหาแคมเปญ</span><input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ค้นหาแคมเปญที่แสดงอยู่" /></label>
          <label><span className="mb-1 block text-[11px] font-bold text-muted">ระยะ</span><select className="input" value={phase} onChange={(event) => setPhase(event.target.value)} aria-label="กรองตามระยะของแคมเปญ"><option value="">ทุกระยะ</option>{CAMPAIGN_PHASES.map((value) => <option key={value} value={value}>{marketingStatusLabelTh(value)}</option>)}</select></label>
          <div className="flex rounded-lg border border-[var(--border)] bg-[var(--surface-card)] p-1" role="group" aria-label="รูปแบบการแสดงแคมเปญ">
            {['list', 'board'].map((value) => <button key={value} type="button" className={`rounded-md px-3 py-2 text-xs font-semibold ${view === value ? 'bg-[var(--brand-tint)] text-[var(--brand-dark)]' : 'text-muted'}`} aria-pressed={view === value} onClick={() => setView(value)}>{value === 'list' ? 'รายการ' : 'บอร์ด'}</button>)}
          </div>
        </div>
        {truncated && <TruncationNotice shown={campaignRows(data).length} limit={100} noun="แคมเปญ" hint="ค้นหาและกรองได้ในรายการที่ได้รับสำหรับธุรกิจนี้" />}
        {campaignRows(data).length === 0 ? <UnavailableState title="ยังไม่มีแคมเปญ" hint={canWrite ? 'สร้างบรีฟแคมเปญเพื่อเชื่อมแคมเปญกับแผนกลยุทธ์หนึ่งแผน' : 'ไม่มีแคมเปญในธุรกิจนี้'} /> : campaigns.length === 0 ? <EmptyState title="ไม่พบแคมเปญที่ตรงกัน" hint="ลองเปลี่ยนคำค้นหรือตัวกรองระยะ" /> : view === 'list' ? <Card data-testid="marketing-campaign-list"><DataTable columns={listColumns()} rows={campaigns} rowKey={(row) => row.id} /></Card> : <Board campaigns={campaigns} />}
      </MarketingDataState>
    </main>
  )
}
