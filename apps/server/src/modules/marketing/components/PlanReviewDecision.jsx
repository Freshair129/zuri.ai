'use client'

// @req FR-159 — authenticated human reviewers and decision actors operate on
// exact version/hash bindings with visible stale/conflict errors.
// @spec SDD-086 — independent review requires another real user; no simulated
// agent can satisfy the independence rule.
// @tested tests/unit/marketing-strategy-ui.test.js, tests/e2e/marketing-strategy.spec.js

import { useState } from 'react'
import { Card, Field, SectionTitle } from '@/components/ui'
import { marketingStatusLabelTh } from './marketing-labels-th'
import { approvalState, canReviewPlan, currentPlanVersion, formatMarketingDate } from './marketing-contract'
import { InlineNotice } from './MarketingState'
import { PhasePill } from './PhasePill'

export function PlanReviewDecision({ plan, viewerId, onReview, onDecision, canWrite = false, busy = false }) {
  const version = currentPlanVersion(plan)
  const [reviewRationale, setReviewRationale] = useState('')
  const [reviewVerdict, setReviewVerdict] = useState('PASS')
  const [decisionRationale, setDecisionRationale] = useState('')
  const [decisionVerdict, setDecisionVerdict] = useState('APPROVE')
  const [expiresAt, setExpiresAt] = useState('')
  const state = approvalState(plan)
  const independent = canReviewPlan(plan, viewerId)
  const passReview = state.review
  const approvalReady = Boolean(passReview && expiresAt && new Date(expiresAt).getTime() > Date.now())
  const mutable = canWrite && plan.status !== 'ARCHIVED'

  if (!version) return null
  return (
    <Card className="mb-4" data-testid="marketing-plan-review">
      <SectionTitle caption="บันทึกการตรวจทานและการตัดสินใจผูกกับฉบับและแฮชนี้โดยตรง">การตรวจทานและการตัดสินใจ</SectionTitle>
      {!mutable && <InlineNotice>บันทึกการตรวจทานและการตัดสินใจไม่ได้ เพราะสิทธิ์ธุรกิจนี้ไม่อนุญาตหรือแผนถูกเก็บถาวร</InlineNotice>}
      {mutable && !independent && <InlineNotice>การตรวจทานอิสระต้องทำโดยผู้ใช้จริงที่ไม่ใช่ผู้เขียนฉบับนี้ ตัวแทนจำลองให้การตรวจทานนี้ไม่ได้</InlineNotice>}
      {mutable && independent && (
        <form
          data-testid="marketing-independent-review"
          className="mt-3 rounded-xl border border-[var(--border)] p-3"
          onSubmit={(event) => { event.preventDefault(); onReview({ planVersionId: version.id, payloadHash: version.payloadHash, verdict: reviewVerdict, rationale: reviewRationale.trim() }) }}
        >
          <p className="mb-2 text-xs font-bold">ส่งผลการตรวจทานอิสระ</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="ผลการตรวจ"><select className="input" value={reviewVerdict} onChange={(event) => setReviewVerdict(event.target.value)} disabled={busy}><option value="PASS">ผ่าน</option><option value="CHANGES_REQUIRED">ต้องแก้ไข</option></select></Field>
            <Field label="เหตุผล"><textarea className="input min-h-20" value={reviewRationale} onChange={(event) => setReviewRationale(event.target.value)} required disabled={busy} /></Field>
          </div>
          <button type="submit" className="btn btn-primary text-[11px]" disabled={busy}>บันทึกผลการตรวจ</button>
        </form>
      )}
      {mutable && <form
        data-testid="marketing-human-decision"
        className="mt-3 rounded-xl border border-[var(--border)] p-3"
        onSubmit={(event) => {
          event.preventDefault()
          onDecision({ planVersionId: version.id, payloadHash: version.payloadHash, reviewId: passReview?.id, verdict: decisionVerdict, rationale: decisionRationale.trim(), expiresAt: decisionVerdict === 'APPROVE' ? new Date(expiresAt).toISOString() : undefined })
        }}
      >
        <p className="mb-2 text-xs font-bold">บันทึกการตัดสินใจของผู้ใช้</p>
        {decisionVerdict === 'APPROVE' && !passReview && <InlineNotice tone="error">ยังอนุมัติไม่ได้จนกว่าฉบับนี้จะมีผลตรวจ "ผ่าน" ที่ตรงกัน</InlineNotice>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="การตัดสินใจ"><select className="input" value={decisionVerdict} onChange={(event) => setDecisionVerdict(event.target.value)} disabled={busy}><option value="APPROVE">อนุมัติ</option><option value="REJECT">ไม่อนุมัติ</option><option value="REVOKE">ถอนการอนุมัติ</option></select></Field>
          <Field label="เหตุผล"><textarea className="input min-h-20" value={decisionRationale} onChange={(event) => setDecisionRationale(event.target.value)} required disabled={busy} /></Field>
          <Field label="วันหมดอายุของการอนุมัติ" hint="ต้องระบุเมื่อเลือกอนุมัติเท่านั้น"><input className="input" type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} disabled={busy || decisionVerdict !== 'APPROVE'} /></Field>
        </div>
        <button type="submit" className="btn btn-primary text-[11px]" disabled={busy || (decisionVerdict === 'APPROVE' && !approvalReady)}>บันทึกการตัดสินใจ</button>
      </form>}
      {(plan.reviews || []).length > 0 && <div className="mt-4"><p className="mb-2 text-[11px] font-bold">ประวัติการตรวจทาน</p><ul className="space-y-1 text-[10px] text-muted">{plan.reviews.map((review) => <li key={review.id}>{marketingStatusLabelTh(review.verdict)} · {formatMarketingDate(review.createdAt)} · {review.rationale}</li>)}</ul></div>}
      {(plan.decisions || []).length > 0 && <div className="mt-4"><p className="mb-2 text-[11px] font-bold">ประวัติการตัดสินใจ</p><ul className="space-y-1 text-[10px] text-muted">{plan.decisions.map((decision) => <li key={decision.id}><PhasePill status={decision.verdict} /> <span className="ml-1">{formatMarketingDate(decision.createdAt)} · {decision.rationale}</span></li>)}</ul></div>}
    </Card>
  )
}
