'use client'

// @req FR-160 — Campaign Decisions reuses Strategy review/decision evidence,
// explicitly binds one persisted PM receipt, and records required closure text.
// @spec SDD-087, FR-159 — no Campaign-specific approval history or implicit
// latest-receipt switching.
// @tested tests/unit/marketing-campaign-ui.test.js, tests/e2e/marketing-campaigns.spec.js

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Card, Field, SectionTitle } from '@/components/ui'
import { InlineNotice, UnavailableState } from '../MarketingState'
import { PhasePill } from '../PhasePill'
import { strategyTabHref } from '../marketing-contract'
import { campaignHandoffs, campaignIsMutable, campaignPlanIsArchived, formatMarketingDate } from './campaign-contract'

function planVersion(plan, planVersionId) {
  return (plan?.versions || []).find((version) => version.id === planVersionId) || null
}

function revisionLabel(plan, planVersionId, fallbackRevision) {
  const version = planVersion(plan, planVersionId)
  const revision = version?.revision || fallbackRevision || 'ไม่มีข้อมูล'
  const current = version && plan?.currentVersion?.id === version.id ? 'ปัจจุบัน' : 'ฉบับเดิม'
  return `ฉบับที่ ${revision} · ${current}`
}

function actorLabel(record, role) {
  return record?.displayName || record?.actorName || record?.reviewerName || record?.[role] || record?.actorId || record?.reviewerId || record?.createdBy || 'ไม่มีข้อมูลผู้ดำเนินการ'
}

function targetLabel(handoff) {
  const workspace = handoff?.workspaceName || handoff?.workspaceId || 'ไม่มีข้อมูลเวิร์กสเปซ'
  const project = handoff?.projectName || handoff?.projectId || 'ไม่มีข้อมูลโปรเจกต์'
  return `${workspace} · ${project}`
}

export default function CampaignDecisionsTab({ campaign, busy, onBindHandoff, onClosure }) {
  const [selectedHandoffId, setSelectedHandoffId] = useState('')
  const [closureAction, setClosureAction] = useState('close')
  const [reason, setReason] = useState('')
  const handoffs = campaignHandoffs(campaign)
  const plan = campaign?.plan
  const mutable = campaignIsMutable(campaign)
  const planArchived = campaignPlanIsArchived(campaign)

  useEffect(() => {
    setSelectedHandoffId(campaign?.handoffId || '')
    setClosureAction('close')
    setReason('')
  }, [campaign?.id, campaign?.handoffId, campaign?.version])

  return (
    <div className="space-y-4" data-testid="marketing-campaign-decisions">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3"><SectionTitle caption="หลักฐานของกลยุทธ์ฉบับเดียวกันยังเป็นผู้มีอำนาจอนุมัติ">การตัดสินใจเรื่องกลยุทธ์</SectionTitle>{plan?.id && <Link className="btn text-[11px]" href={strategyTabHref('/growth/strategy', 'plans', { planId: plan.id })}>เปิดการควบคุมกลยุทธ์</Link>}</div>
        {!plan ? <UnavailableState title="ไม่มีหลักฐานของกลยุทธ์" hint="อ่านแผนกลยุทธ์ที่เชื่อมไว้ไม่ได้ในธุรกิจนี้" /> : <>
          {(plan.reviews || []).length === 0 && (plan.decisions || []).length === 0 && <p className="text-xs text-muted">ยังไม่มีการตรวจทานหรือการตัดสินใจสำหรับแผนแคมเปญปัจจุบัน</p>}
           {(plan.reviews || []).length > 0 && <section><h3 className="mb-2 text-[11px] font-bold">ประวัติการตรวจทาน</h3><ul className="space-y-2">{plan.reviews.map((review) => <li key={review.id} className="rounded-lg border border-[var(--border)] p-2 text-[10px]"><div className="flex flex-wrap items-center gap-2"><PhasePill status={review.verdict} /><span className="text-muted">{formatMarketingDate(review.createdAt)}</span></div><p className="mt-1">{review.rationale || 'ไม่ได้ระบุเหตุผล'}</p><p className="mt-1 text-muted">ผู้ตรวจทาน: {actorLabel(review, 'reviewerId')} · {revisionLabel(plan, review.planVersionId)}</p><p className="text-muted">แฮชเนื้อหา: {review.payloadHash || 'ไม่มีข้อมูล'}</p></li>)}</ul></section>}
           {(plan.decisions || []).length > 0 && <section className="mt-4"><h3 className="mb-2 text-[11px] font-bold">ประวัติการตัดสินใจ</h3><ul className="space-y-2">{plan.decisions.map((decision) => <li key={decision.id} className="rounded-lg border border-[var(--border)] p-2 text-[10px]"><div className="flex flex-wrap items-center gap-2"><PhasePill status={decision.verdict} /><span className="text-muted">{formatMarketingDate(decision.createdAt)}</span></div><p className="mt-1">{decision.rationale || 'ไม่ได้ระบุเหตุผล'}</p><p className="mt-1 text-muted">ผู้ตัดสินใจ: {actorLabel(decision, 'actorId')} · {revisionLabel(plan, decision.planVersionId)}</p><p className="text-muted">แฮชเนื้อหา: {decision.payloadHash || 'ไม่มีข้อมูล'} · หมดอายุ: {decision.expiresAt ? formatMarketingDate(decision.expiresAt) : 'ไม่เกี่ยวข้อง'}</p></li>)}</ul></section>}
        </>}
      </Card>

      <Card>
        <SectionTitle caption="แคมเปญใช้ใบส่งมอบที่บันทึกไว้และระบุชัดเจน การเปลี่ยนจะไม่เลือกการส่งมอบล่าสุดให้เองโดยไม่แจ้ง">เลือกใบส่งมอบ PM</SectionTitle>
        {handoffs.length === 0 ? <UnavailableState title="ยังไม่มีใบส่งมอบ PM ที่บันทึกไว้" hint="อนุมัติและยืนยันการส่งมอบกลยุทธ์ก่อน จึงจะผูกการดำเนินงานใน PM กับแคมเปญนี้ได้" /> : <>
           <Field label="ใบส่งมอบการดำเนินงาน" hint="การเลือกใบส่งมอบมีเวอร์ชันและจำกัดตามธุรกิจ"><select className="input" value={selectedHandoffId} onChange={(event) => setSelectedHandoffId(event.target.value)} disabled={busy || !mutable || planArchived} aria-label="ใบส่งมอบการดำเนินงาน"><option value="">เลือกใบส่งมอบที่บันทึกไว้</option>{handoffs.map((handoff) => <option key={handoff.id} value={handoff.id}>{revisionLabel(plan, handoff.planVersionId, handoff.revision)} · {targetLabel(handoff)} · {formatMarketingDate(handoff.createdAt)}</option>)}</select></Field>
          {planArchived && <InlineNotice>ผูกใบส่งมอบไม่ได้เพราะแผนกลยุทธ์ที่เชื่อมไว้ถูกเก็บถาวร แต่ยังปิดหรือยกเลิกแคมเปญได้ตราบที่ยังเปิดอยู่</InlineNotice>}
          {!mutable && !planArchived && <InlineNotice>การเลือกใบส่งมอบอ่านได้อย่างเดียวสำหรับแคมเปญหรือสิทธิ์ธุรกิจนี้</InlineNotice>}
          {mutable && !planArchived && <button type="button" className="btn btn-primary text-[11px]" disabled={busy || !selectedHandoffId || selectedHandoffId === campaign.handoffId} onClick={() => onBindHandoff(selectedHandoffId)}>ผูกใบส่งมอบที่เลือก</button>}
          {campaign.execution?.status === 'READY' && <p className="mt-2 text-[10px] text-muted">การดำเนินงานที่ผูกไว้: {campaign.execution.handoff?.revision ? `ฉบับที่ ${campaign.execution.handoff.revision}` : 'ใบส่งมอบที่บันทึกไว้'} · แผนงาน PM อ่านจากใบส่งมอบนี้โดยตรง</p>}
        </>}
      </Card>

       {mutable && <Card><SectionTitle caption="การปิดหรือยกเลิกจะบันทึกเหตุผล และไม่หยุดงานใน PM หรืองานภายนอก">วงจรชีวิตแคมเปญ</SectionTitle><form className="space-y-2" onSubmit={(event) => { event.preventDefault(); onClosure(closureAction, reason.trim()) }}><div className="grid gap-3 sm:grid-cols-2"><Field label="การดำเนินการ"><select className="input" value={closureAction} onChange={(event) => setClosureAction(event.target.value)} disabled={busy}><option value="close">ปิดแคมเปญ</option><option value="cancel">ยกเลิกแคมเปญ</option></select></Field><Field label="เหตุผลที่ปิด"><textarea className="input min-h-20" value={reason} onChange={(event) => setReason(event.target.value)} required maxLength={4000} disabled={busy} /></Field></div><button type="submit" className="btn btn-primary text-[11px]" disabled={busy || reason.trim().length < 1}>{busy ? 'กำลังบันทึก…' : closureAction === 'close' ? 'ปิดแคมเปญ' : 'ยกเลิกแคมเปญ'}</button></form></Card>}
       {(campaign.status === 'CLOSED' || campaign.status === 'CANCELLED') && <><InlineNotice>{campaign.status === 'CLOSED' ? 'แคมเปญนี้ปิดแล้วและอ่านได้อย่างเดียว' : 'แคมเปญนี้ถูกยกเลิกแล้วและอ่านได้อย่างเดียว'}</InlineNotice>{campaign.closureReason && <Card data-testid="marketing-campaign-closure-reason"><SectionTitle caption="บันทึกไว้พร้อมประวัติวงจรชีวิตของแคมเปญ">{campaign.status === 'CLOSED' ? 'สรุปเมื่อปิดแคมเปญ' : 'เหตุผลที่ยกเลิก'}</SectionTitle><p className="whitespace-pre-wrap text-xs">{campaign.closureReason}</p></Card>}</>}
    </div>
  )
}
