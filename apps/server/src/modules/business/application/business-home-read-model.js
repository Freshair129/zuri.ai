// @req FR-060 — Business Home Dashboard: cross-domain briefing, KPI tiles,
// per-domain health and an attention queue for the selected Business.
// @spec SDD-033 — a non-owning projection (architecture invariant 8). This file
// is a PURE calculator: it performs no I/O at all, so it cannot query another
// domain's tables even by accident. Callers hand it read models the owning
// domains already produced (FR-041 strategy, the FR-040 project payload) and it
// derives the view. Nothing here is persisted; every figure is recomputed.
// @spec BR-004 — progress-style figures are recomputed, never cached, so this
// surface can never disagree with the page that owns the number.
// @tested tests/unit/fr060-business-home-read-model.test.js

// @req FR-268, ADR-101 D6 — the same pure status calculator project-manager's
// own StrategyCard uses for a Key Result's pill, so an attention-queue row
// and the card it links to can never disagree about whether it's off track.
// Same-domain import, not a cross-domain reach: `business` is a
// project-manager charter module (docs/domains/project-manager/CHARTER.md),
// and this calculator does zero I/O — importing it does not compromise the
// "no I/O at all" guarantee this file's own header states below.
import { keyResultStatus, KEY_RESULT_STATUS } from '@/modules/project-manager/progress/key-result-progress'
import { BUSINESS_KPI_RESULT_STATUS, kpiStatus } from '@/modules/business/application/business-kpi-status'
import { perspectiveLabelTh, sessionStepLabelTh } from '@/lib/presentation/labels-th'
import { formatDateTh } from '@/lib/presentation/format-th'

/**
 * Domain states. `RESERVED` and `NO_SIGNAL` are deliberately distinct: a
 * reserved slot has no module at all, while a live domain may simply have
 * nothing worth scoring yet. Collapsing them would either invent health for a
 * domain that does not exist, or hide that one does.
 */
export const DOMAIN_STATE = {
  SCORED: 'SCORED',
  NO_SIGNAL: 'NO_SIGNAL',
  RESERVED: 'RESERVED',
}

export const SEVERITY = { HIGH: 'HIGH', MED: 'MED', INFO: 'INFO' }

// Business Home is the surface doing the reporting, so it is never one of the
// rows it reports on — a slot scoring itself is noise, and it would also inflate
// the coverage denominator with a domain that owns nothing.
const SELF_KEY = 'business-home'
const SEVERITY_RANK = { HIGH: 0, MED: 1, INFO: 2 }

const isOpenGate = (gate) => !['PASSED', 'WAIVED'].includes(gate?.status)
const isDoneMilestone = (milestone) => milestone?.status === 'DONE'
const asTime = (value) => {
  if (!value) return null
  const t = new Date(value).getTime()
  return Number.isFinite(t) ? t : null
}
const overdue = (value, now) => {
  const t = asTime(value)
  return t !== null && t < now
}

/** Stable ordering: severity first, then a deterministic key so equal rows never swap. */
const compareAttention = (a, b) =>
  (SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]) || a.id.localeCompare(b.id)

/**
 * Development health, derived only from signals the Development domain owns.
 * Deliberately simple and explainable — a score nobody can reconstruct from the
 * page beneath it is worse than no score.
 */
function developmentHealth(projects, now) {
  const all = projects || []
  if (!all.length) return null

  const gates = all.flatMap((p) => p.gates || []).filter((g) => g.required)
  const openGates = gates.filter(isOpenGate)
  const overdueGates = openGates.filter((g) => overdue(g.targetAt, now))
  const milestones = all.flatMap((p) => p.milestones || [])
  const overdueMilestones = milestones.filter((m) => !isDoneMilestone(m) && overdue(m.targetAt, now))

  // Start at 100 and subtract for things a delivery lead would actually act on.
  const penalty = overdueGates.length * 12 + overdueMilestones.length * 8 + (openGates.length - overdueGates.length) * 3
  const score = Math.max(0, Math.min(100, 100 - penalty))

  const signal = overdueGates.length
    ? `${overdueGates.length} required gate${overdueGates.length > 1 ? 's' : ''} overdue`
    : openGates.length
      ? `${openGates.length} required gate${openGates.length > 1 ? 's' : ''} open`
      : `${all.length} project${all.length > 1 ? 's' : ''} on track`

  return { score, signal }
}

/**
 * One row per Tier-2 domain, in registry order. A domain the product has not
 * built yet is RESERVED and carries no number — never a zero, which would read
 * as "measured and bad" rather than "not built" (FR-060).
 */
function domainHealthRows({ domains, projects, peopleCount, now }) {
  return (domains || []).filter((domain) => domain.key !== SELF_KEY).map((domain) => {
    const base = { key: domain.key, label: domain.label }
    if (domain.soon) return { ...base, state: DOMAIN_STATE.RESERVED, score: null, signal: 'ยังไม่เปิดให้ใช้งาน' }

    if (domain.key === 'projects') {
      const health = developmentHealth(projects, now)
      return health
        ? { ...base, state: DOMAIN_STATE.SCORED, score: health.score, signal: health.signal }
        : { ...base, state: DOMAIN_STATE.NO_SIGNAL, score: null, signal: 'ยังไม่มีโปรเจกต์ในธุรกิจนี้' }
    }

    if (domain.key === 'people') {
      // A headcount is a fact, not a health score — so it is reported as a
      // signal and contributes nothing to the composite.
      return {
        ...base,
        state: DOMAIN_STATE.NO_SIGNAL,
        score: null,
        signal: typeof peopleCount === 'number'
          ? `${peopleCount} คนในขอบเขตนี้`
          : 'ยังไม่มีข้อมูลสุขภาพธุรกิจ',
      }
    }

    return { ...base, state: DOMAIN_STATE.NO_SIGNAL, score: null, signal: 'ยังไม่มีข้อมูลสุขภาพธุรกิจ' }
  })
}

/**
 * The FR-041 strategy payload nests goals under `roadmaps[].horizons[].goals[]`
 * (`business-strategy-service.js` `serializeRoadmap`/`serializeGoal`); it has no
 * top-level `goals` array. This flattens the real shape rather than assuming one
 * that was never produced.
 *
 * Correction, PRD-SDD 1.246.0b (2026-09-22): `attentionQueue` read `strategy?.goals`
 * directly, which is always `undefined` against the real payload — every
 * "Goal past target" / "Goal has no linked Project" row below was dead code in
 * production. The prior unit test passed only because it hand-fed a `{ goals: […] }`
 * fixture that production never sends. No behaviour beyond "these rows now actually
 * fire" changes; FR-060's statement is unchanged.
 */
function strategyGoals(strategy) {
  return (strategy?.roadmaps || []).flatMap((roadmap) => (roadmap.horizons || []).flatMap((horizon) => horizon.goals || []))
}

function strategyKpis(strategy) {
  return (strategy?.kpis || []).flatMap((group) => group.kpis || [])
}

/** Cross-domain exceptions, from real rows only. Empty is a valid, honest answer. */
function attentionQueue({ projects, strategy, now }) {
  const items = []

  for (const project of projects || []) {
    for (const gate of project.gates || []) {
      if (!gate.required || !isOpenGate(gate)) continue
      const late = overdue(gate.targetAt, now)
      items.push({
        id: `gate:${gate.id}`,
        severity: late ? SEVERITY.HIGH : SEVERITY.MED,
        title: late ? `ด่านตรวจที่ต้องผ่านเลยกำหนด — ${gate.title}` : `ด่านตรวจที่ต้องผ่านยังเปิดอยู่ — ${gate.title}`,
        detail: `โปรเจกต์และงาน · ${project.name || project.code}`,
        domainKey: 'projects',
        href: `/projects/${project.id}`,
      })
    }
    for (const milestone of project.milestones || []) {
      if (isDoneMilestone(milestone) || !overdue(milestone.targetAt, now)) continue
      items.push({
        id: `milestone:${milestone.id}`,
        severity: SEVERITY.HIGH,
        title: `เหตุการณ์สำคัญเลยกำหนด — ${milestone.title}`,
        detail: `โปรเจกต์และงาน · ${project.name || project.code}`,
        domainKey: 'projects',
        href: `/projects/${project.id}`,
      })
    }
  }

  for (const goal of strategyGoals(strategy)) {
    if (goal.status === 'DONE') continue
    if (overdue(goal.targetAt, now)) {
      items.push({
        id: `goal:${goal.id}`,
        severity: SEVERITY.HIGH,
        title: `เป้าหมายเลยกำหนด — ${goal.title}`,
        detail: 'ทิศทางธุรกิจ',
        domainKey: 'projects',
        href: '/overview',
      })
    } else if (!(goal.projects || []).length) {
      items.push({
        id: `goal-unlinked:${goal.id}`,
        severity: SEVERITY.INFO,
        title: `เป้าหมายยังไม่เชื่อมกับโปรเจกต์ — ${goal.title}`,
        detail: 'ทิศทางธุรกิจ · ยังไม่มีงานรองรับ',
        domainKey: 'projects',
        href: '/overview',
      })
    }

    // FR-268's DTO already filters `goal.keyResults` to non-archived rows
    // (business-strategy-service.js's GOAL_INCLUDE), so every row reached
    // here is a live Key Result. ON TRACK (OK) is not attention-worthy — only
    // WARN/BAD surface, mirroring the gate rows' open/overdue split above.
    for (const keyResult of goal.keyResults || []) {
      const status = keyResultStatus(keyResult.progress, keyResult.expectedProgress, keyResult.confidence)
      if (status === KEY_RESULT_STATUS.OK) continue
      items.push({
        id: `key-result:${keyResult.id}`,
        severity: status === KEY_RESULT_STATUS.BAD ? SEVERITY.HIGH : SEVERITY.MED,
        title: `${status === KEY_RESULT_STATUS.BAD ? 'ตัวชี้วัดผลลัพธ์หลุดเป้า' : 'ตัวชี้วัดผลลัพธ์ช้ากว่าแผน'} — ${keyResult.title}`,
        detail: `ทิศทางธุรกิจ · ${goal.title}`,
        domainKey: 'projects',
        href: '/overview',
      })
    }
  }

  // FR-269 — KPI health is actionable as its own scorecard signal, never an
  // input to `domainHealthRows` or the cross-domain composite above.
  for (const kpi of strategyKpis(strategy)) {
    const status = kpi.resultStatus || kpiStatus(kpi, kpi.latestObservation)
    if (status !== BUSINESS_KPI_RESULT_STATUS.WARN && status !== BUSINESS_KPI_RESULT_STATUS.BAD) continue
    items.push({
      id: `business-kpi:${kpi.id}`,
      severity: status === BUSINESS_KPI_RESULT_STATUS.BAD ? SEVERITY.HIGH : SEVERITY.MED,
      title: `${status === BUSINESS_KPI_RESULT_STATUS.BAD ? 'ตัวชี้วัดหลุดเป้า' : 'ตัวชี้วัดควรจับตา'} — ${kpi.name}`,
      detail: `ตัวชี้วัดธุรกิจ · ${perspectiveLabelTh(kpi.perspective)}`,
      domainKey: 'projects',
      href: '/overview',
    })
  }

  // FR-270 — only a persisted session row with unfinished steps becomes an
  // overdue attention item. The read model is pure; it neither creates empty
  // weeks nor hides an old incomplete session behind the current-week card.
  for (const session of strategy?.wigExecution?.overdueSessions || []) {
    items.push({
      id: session.id,
      severity: SEVERITY.MED,
      title: 'ประชุมติดตามเป้าหมายประจำสัปดาห์ยังไม่ครบ',
      detail: `สัปดาห์ที่เริ่ม ${formatDateTh(session.weekStartAt)} · ยังขาด ${session.missingSteps.map(sessionStepLabelTh).join(', ')}`,
      domainKey: 'projects',
      href: '/overview',
    })
  }

  return items.sort(compareAttention)
}

/**
 * A composed briefing line, not a generated one. FR-060 puts a genuinely
 * generated briefing out of scope precisely so this cannot quietly become a
 * place where a model asserts things the page cannot show.
 */
function briefingLine({ health, attention, projects }) {
  const scored = health.domains.filter((d) => d.state === DOMAIN_STATE.SCORED)
  const high = attention.filter((a) => a.severity === SEVERITY.HIGH).length
  const parts = []

  parts.push(
    scored.length
      ? `สุขภาพธุรกิจ ${health.score}/100 (วัดได้ ${scored.length} จาก ${health.domains.length} ด้าน)`
      : `ยังไม่มีด้านใดรายงานสุขภาพธุรกิจ (${health.domains.length} ด้าน)`,
  )
  if (high) parts.push(`มี ${high} เรื่องที่ต้องดูแลทันที`)
  else if (attention.length) parts.push(`มี ${attention.length} เรื่องให้ตรวจดู ไม่มีเรื่องเร่งด่วน`)
  else parts.push('ไม่มีงานค้างเลยกำหนด')

  const reserved = health.domains.filter((d) => d.state === DOMAIN_STATE.RESERVED).length
  if (reserved) parts.push(`${reserved} ด้านยังไม่เปิดให้ใช้งานจึงไม่มีข้อมูล`)

  return { line: parts.join(' '), projectCount: (projects || []).length }
}

/**
 * Build the Business Home Dashboard view.
 *
 * @param {object} input
 * @param {object[]} input.projects   FR-040 project payload for the Business
 * @param {object}   input.strategy   FR-041 strategy read model (may be null)
 * @param {object[]} input.domains    the Tier-2 registry (src/config/domains)
 * @param {number}  [input.peopleCount]
 * @param {number}  [input.now]       injected for deterministic tests
 */
export function buildBusinessHomeReadModel({ projects, strategy, domains, peopleCount, now = Date.now() }) {
  const rows = domainHealthRows({ domains, projects, peopleCount, now })
  const scored = rows.filter((d) => d.state === DOMAIN_STATE.SCORED)
  const composite = scored.length
    ? Math.round(scored.reduce((sum, d) => sum + d.score, 0) / scored.length)
    : null

  const health = {
    score: composite,
    // The coverage statement is part of the contract, not decoration: a single
    // number over 7 slots when only 1 is measurable would be a lie by omission.
    covers: scored.map((d) => d.key),
    coverageLabel: `${scored.length} จาก ${rows.length} ด้าน`,
    domains: rows,
  }

  const attention = attentionQueue({ projects, strategy, now })
  return { health, attention, briefing: briefingLine({ health, attention, projects }) }
}
