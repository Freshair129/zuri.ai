'use client'

// @req FR-160 — the Brief tab displays and revises the current immutable
// Strategy revision, including the required Campaign brief extension.
// @spec SDD-087 — dates describe intent and stay separate from PM scheduling
// and measured source windows.
// @tested tests/unit/marketing-campaign-ui.test.js, tests/e2e/marketing-campaigns.spec.js

import { Card, SectionTitle } from '@/components/ui'
import { InlineNotice } from '../MarketingState'
import { PhasePill } from '../PhasePill'
import { PlanVersionHistory } from '../PlanVersionHistory'
import { campaignBudget, campaignChannelLabel, campaignCurrentBrief, campaignIsMutable, campaignPhase, campaignPlanIsArchived } from './campaign-contract'
import CampaignForm from './CampaignForm'

function BriefRead({ campaign }) {
  const version = campaign?.plan?.currentVersion
  const payload = version?.payload || {}
  const brief = campaignCurrentBrief(campaign)
  return (
    <div className="space-y-4">
      <Card data-testid="marketing-campaign-brief">
        <div className="flex flex-wrap items-start justify-between gap-3"><SectionTitle caption="เนื้อหาที่บันทึกจากกลยุทธ์ฉบับปัจจุบันซึ่งแก้ย้อนหลังไม่ได้">บรีฟแคมเปญ</SectionTitle><PhasePill status={campaignPhase(campaign)} /></div>
        <dl className="grid gap-x-4 gap-y-3 text-xs sm:grid-cols-2">
          <div><dt className="text-[10px] text-muted">วัตถุประสงค์</dt><dd className="mt-1 font-semibold">{payload.objective || 'ไม่มีข้อมูลวัตถุประสงค์'}</dd></div>
          <div><dt className="text-[10px] text-muted">กลุ่มเป้าหมาย</dt><dd className="mt-1 font-semibold">{payload.audience || 'ไม่มีข้อมูลกลุ่มเป้าหมาย'}</dd></div>
          <div><dt className="text-[10px] text-muted">สถานการณ์</dt><dd className="mt-1 whitespace-pre-wrap">{payload.situation || 'ไม่มีข้อมูลสถานการณ์'}</dd></div>
          <div><dt className="text-[10px] text-muted">ข้อเสนอ</dt><dd className="mt-1 whitespace-pre-wrap">{brief.offer || 'ไม่มีข้อมูลข้อเสนอ'}</dd></div>
          <div><dt className="text-[10px] text-muted">เงื่อนไข</dt><dd className="mt-1 whitespace-pre-wrap">{brief.conditions || 'ไม่มีข้อมูลเงื่อนไข'}</dd></div>
          <div><dt className="text-[10px] text-muted">ช่วงเวลาแคมเปญ</dt><dd className="mt-1 font-semibold">{brief.startDate || 'ไม่มีวันเริ่ม'} → {brief.endDate || 'ไม่มีวันสิ้นสุด'}</dd></div>
          <div><dt className="text-[10px] text-muted">ช่องทาง</dt><dd className="mt-1 font-semibold">{(payload.channels || []).map(campaignChannelLabel).join(' · ') || 'ไม่มีข้อมูลช่องทาง'}</dd></div>
          <div><dt className="text-[10px] text-muted">งบประมาณที่วางแผน</dt><dd className="mt-1 font-semibold">{campaignBudget({ ...campaign, budget: payload.budget, currency: payload.currency })}</dd></div>
          <div className="sm:col-span-2"><dt className="text-[10px] text-muted">เจตนาของตัวชี้วัดความสำเร็จ</dt><dd className="mt-1 whitespace-pre-wrap">{payload.successMetric || 'ไม่มีข้อมูลตัวชี้วัดความสำเร็จ เป้าหมายและค่าที่วัดได้ของ PM แยกต่างหาก'}</dd></div>
        </dl>
      </Card>
      <PlanVersionHistory plan={campaign.plan} />
    </div>
  )
}

export default function CampaignBriefTab({ campaign, busy, onRevise }) {
  const mutable = campaignIsMutable(campaign)
  const planArchived = campaignPlanIsArchived(campaign)
  if (!campaign?.plan) return <InlineNotice tone="error">ไม่พบแผนกลยุทธ์ที่เชื่อมกับแคมเปญนี้</InlineNotice>
  return (
    <div>
      {mutable && !planArchived ? <CampaignForm plan={campaign.plan} busy={busy} onSubmit={onRevise} /> : <InlineNotice>{planArchived ? 'แผนกลยุทธ์ที่เชื่อมไว้ถูกเก็บถาวรแล้ว จึงแก้ไขแคมเปญไม่ได้ แต่ยังปิดหรือยกเลิกแคมเปญได้ตราบที่ยังเปิดอยู่' : campaign.status === 'CLOSED' || campaign.status === 'CANCELLED' ? 'แคมเปญที่ปิดหรือยกเลิกแล้วอ่านได้อย่างเดียว' : 'แคมเปญนี้อ่านได้อย่างเดียวตามสิทธิ์ธุรกิจปัจจุบัน'}</InlineNotice>}
      <BriefRead campaign={campaign} />
    </div>
  )
}
