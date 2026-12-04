// @req FR-159 — Strategy URL state, payload validation, immutable versions,
// and independent review controls are covered by executable unit assertions.
// @req FR-158 — PM handoff body, same-Business Workspace filtering, and KPI
// guardrails are covered by source and contract assertions.
// @spec SDD-086
// @tested tests/unit/marketing-strategy-ui.test.js

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  STRATEGY_TABS,
  PROVIDER_METRICS,
  PROVIDER_PANELS,
  approvalState,
  canReviewPlan,
  providerReaderConnected,
  diffPlanPayload,
  emptyPlanPayload,
  normalizePlanPayload,
  strategyTabHref,
  validatePlanPayload,
} from '@/modules/marketing/components/marketing-contract'

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8')
const workspace = read('src/modules/marketing/components/StrategyWorkspace.jsx')
const strategyRoute = read('src/app/(pm)/growth/strategy/page.jsx')
const handoff = read('src/modules/marketing/components/PlanHandoff.jsx')
const reviewDecision = read('src/modules/marketing/components/PlanReviewDecision.jsx')
const dashboard = read('src/modules/marketing/components/MarketingDashboard.jsx')
const performance = read('src/modules/marketing/components/MarketingPerformance.jsx')
const tabs = read('src/modules/marketing/components/MarketingTabs.jsx')

const validPayload = {
  ...emptyPlanPayload(),
  objective: 'Increase qualified enquiries',
  situation: 'The current audience is not reaching the offer page.',
  audience: 'Thai SME owners',
  channels: ['META_ADS', 'SEO'],
  budget: 12000,
  successMetric: 'Qualified enquiries observed in PM KPI records',
  actions: [{ title: 'Publish campaign landing page' }],
}

describe('FR-159 Marketing Strategy UI contracts', () => {
  it('keeps the approved four URL-addressable sections in order', () => {
    expect(STRATEGY_TABS.map((item) => item.key)).toEqual(['situation', 'objectives', 'plans', 'scenarios'])
    expect(strategyTabHref('/growth/strategy', 'plans', { planId: 'plan-1' })).toBe('/growth/strategy?tab=plans&plan=plan-1')
    expect(strategyTabHref('/growth/strategy', 'plans', { newPlan: true })).toBe('/growth/strategy?tab=plans&new=1')
  })

  it('validates the strict form payload without manufacturing KPI observations', () => {
    expect(validatePlanPayload(validPayload, 'Launch plan')).toEqual([])
    expect(validatePlanPayload({ ...validPayload, channels: [] }, 'Launch plan')).toContain('เลือกช่องทางอย่างน้อยหนึ่งช่องทาง')
    expect(validatePlanPayload({ ...validPayload, budget: -1 }, 'Launch plan')).toContain('งบประมาณต้องเป็น 0 หรือมากกว่า')
    expect(validatePlanPayload({ ...validPayload, currency: 'baht' }, 'Launch plan')).toContain('สกุลเงินต้องเป็นรหัสตัวอักษร 3 ตัว')
    expect(validatePlanPayload({ ...validPayload, actions: [{ title: '' }] }, 'Launch plan')).toContain('ทุกกิจกรรมต้องมีชื่อ')
    expect(normalizePlanPayload({ ...validPayload, channels: ['SEO', 'SEO'] }).channels).toEqual(['SEO'])
    expect(normalizePlanPayload(validPayload)).not.toHaveProperty('kpiTarget')
    expect(normalizePlanPayload(validPayload)).not.toHaveProperty('observations')
  })

  it('reports only fields that changed between immutable revisions', () => {
    expect(diffPlanPayload(validPayload, { ...validPayload, audience: 'Retail founders' })).toEqual(['audience'])
    expect(diffPlanPayload(validPayload, validPayload)).toEqual([])
  })

  it('requires another real user for review and an exact PASS review plus future expiry for approval', () => {
    const plan = {
      version: 3,
      currentVersion: { id: 'v2', createdBy: 'author', payloadHash: 'hash-2', payload: validPayload },
      versions: [{ id: 'v2', revision: 2, createdBy: 'author', payloadHash: 'hash-2', payload: validPayload }],
      reviews: [{ id: 'r1', planVersionId: 'v2', payloadHash: 'hash-2', verdict: 'PASS', createdAt: '2026-09-06T00:00:00.000Z' }],
      decisions: [],
    }
    expect(canReviewPlan(plan, 'author')).toBe(false)
    expect(canReviewPlan(plan, 'reviewer')).toBe(true)
    expect(approvalState(plan, new Date('2026-09-06T01:00:00.000Z')).approved).toBe(false)
    const approved = { ...plan, decisions: [{ planVersionId: 'v2', payloadHash: 'hash-2', verdict: 'APPROVE', expiresAt: '2026-09-07T00:00:00.000Z', createdAt: '2026-09-06T00:30:00.000Z' }] }
    expect(approvalState(approved, new Date('2026-09-06T01:00:00.000Z')).approved).toBe(true)
    const staleHash = { ...approved, decisions: [{ ...approved.decisions[0], payloadHash: 'other-hash' }] }
    expect(approvalState(staleHash, new Date('2026-09-06T01:00:00.000Z')).approved).toBe(false)
    const changesRequiredAfterPass = { ...approved, reviews: [...plan.reviews, { id: 'r2', planVersionId: 'v2', payloadHash: 'hash-2', verdict: 'CHANGES_REQUIRED', createdAt: '2026-09-06T01:30:00.000Z' }] }
    expect(approvalState(changesRequiredAfterPass, new Date('2026-09-06T01:00:00.000Z')).review).toBe(null)
  })
})

describe('FR-159/FR-158 Marketing UI integration seams', () => {
  it('keys Strategy reads by the shell Business and preserves plan state in the URL', () => {
    expect(strategyRoute).toContain('scope.shell.activeBusinessId')
    expect(workspace).toContain('useSearchParams()')
    expect(strategyRoute).toContain("key={businessId || 'no-business'}")
    expect(workspace).toContain('expectedVersion: plan.version')
    expect(workspace).toContain("action: 'revise'")
    expect(workspace).toContain("action: 'review'")
    expect(workspace).toContain("action: 'decide'")
    expect(workspace).toContain("action: 'archive'")
    expect(workspace).toContain('const loadedPlan = detail.data?.plan || detail.data || null')
    expect(workspace).toContain('loadedPlan?.id === planId')
    expect(workspace).toContain('key={`review-${plan.id}`}')
    expect(workspace).toContain('planCanWrite')
    expect(workspace).toContain('TruncationNotice')
    expect(workspace).toContain('Situation')
    expect(workspace).toContain('Objectives')
    expect(workspace).toContain('Scenarios')
  })

  it('keeps the PM handoff same-Business and binds preview to commit hash/version', () => {
    expect(handoff).toContain('workspace.businessId === businessId')
    expect(handoff).toContain("action: 'preview'")
    expect(handoff).toContain("action: 'commit'")
    expect(handoff).toContain('expectedVersion: plan.version')
    expect(handoff).toContain('previewHash: preview.previewHash')
    expect(handoff).toContain('preview.envelope')
    expect(handoff).toContain('ChangeGroup')
    expect(handoff).toContain('เปิดโปรเจกต์ PM')
    expect(handoff).toContain('ความคืบหน้า KPI ต้องมีเป้าหมายและค่าที่วัดได้จาก PM')
    expect(handoff).toContain('การทำกิจกรรมเสร็จอย่างเดียวไม่ได้แปลว่าการตลาดสำเร็จ')
    expect(handoff).toContain('const pmPreview = pmState?.preview')
    expect(handoff).toContain('marketing-handoff-history')
    expect(handoff).toContain('การดูตัวอย่างและยืนยันส่งมอบไป PM ต้องมีสิทธิ์เจ้าของธุรกิจ')
    expect(handoff).not.toContain('successMetric')
    expect(reviewDecision).toContain('canWrite = false')
    expect(reviewDecision).toContain("plan.status !== 'ARCHIVED'")
  })

  it('keeps dashboard numbers grounded in plan records', () => {
    expect(dashboard).toContain('Array.isArray(data?.plans)')
    expect(dashboard).toContain('TruncationNotice')
    // Every number the Dashboard prints itself is counted from plan records.
    expect(dashboard).not.toContain('conversionRate')
  })

  // The Dashboard now reserves the approved provider performance layout, so the
  // guard can no longer be "the file must not mention a metric name". It is
  // replaced by the rule that was actually meant: a metric with no connected
  // reader must render an unavailable state and never a number.
  it('reserves provider metric slots that cannot express a measurement', () => {
    expect(PROVIDER_METRICS.length).toBeGreaterThan(0)
    for (const metric of PROVIDER_METRICS) {
      expect(Object.keys(metric).sort()).toEqual(['help', 'key', 'label'])
      expect(metric).not.toHaveProperty('value')
      expect(metric).not.toHaveProperty('default')
    }
    for (const panel of PROVIDER_PANELS) {
      expect(Object.keys(panel).sort()).toEqual(['help', 'key', 'label'])
    }
  })

  it('treats any incomplete provider source as not connected', () => {
    expect(providerReaderConnected(null)).toBe(false)
    expect(providerReaderConnected(undefined)).toBe(false)
    expect(providerReaderConnected({})).toBe(false)
    expect(providerReaderConnected({ connected: true })).toBe(false)
    expect(providerReaderConnected({ providerName: 'Meta Ads' })).toBe(false)
    expect(providerReaderConnected({ connected: 'yes', providerName: 'Meta Ads' })).toBe(false)
    expect(providerReaderConnected({ connected: true, providerName: 'Meta Ads' })).toBe(true)
  })

  it('renders unavailable provider metrics without zeros or fabricated charts', () => {
    expect(performance).toContain('ยังไม่มีตัวเลขจากผู้ให้บริการ')
    expect(performance).toContain('ยังไม่ได้เชื่อมต่อ')
    expect(performance).toContain('providerReaderConnected(source)')
    expect(performance).toContain('source = null')
    // No number formatting exists in the waiting state, so no metric can be
    // rendered as 0, 0.00x or 0.00% while its reader is missing.
    expect(performance).not.toContain('toFixed')
    expect(performance).not.toContain('toLocaleString')
    expect(performance).not.toContain('Intl.NumberFormat')
    // No charting dependency may be introduced for data that does not exist.
    expect(performance).not.toMatch(/from '(recharts|chart\.js|d3|victory|@nivo)/)
  })

  it('keeps raw scope ids and hashes out of primary Marketing copy', () => {
    expect(workspace).not.toContain('Plan list is scoped to Business {businessId}')
    expect(handoff).toContain('รายละเอียดทางเทคนิคของตัวอย่าง')
    expect(handoff).toContain('รายละเอียดทางเทคนิคของใบส่งมอบ')
  })

  it('uses one accessible tab bar with keyboard navigation and no nested tabs', () => {
    expect(tabs).toContain('role="tablist"')
    expect(tabs).toContain('aria-selected={active}')
    expect(tabs).toContain("['ArrowRight', 'ArrowLeft', 'Home', 'End']")
    expect(tabs).not.toContain('role="tabpanel"')
  })
})
