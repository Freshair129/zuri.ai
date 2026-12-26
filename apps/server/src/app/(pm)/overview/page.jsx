'use client'

// @req FR-035, FR-041, FR-060 - this page is the Business Home Dashboard: the
// shell-level cross-domain surface for the selected Business. FR-060 promoted it
// into the Business Home Tier-2 slot rather than adding a second Business-scoped
// page beside it; Development now roots at /projects.
// @spec SDD-033 - a non-owning projection. Figures are computed by the pure
// read model and recomputed on every render; nothing is persisted here.
// @req FR-059 - OWNER-scoped Business Strategy editing (roadmap/horizons, goals,
// Project link/unlink) lives on this same StrategyCard; MEMBER/DEV viewers see
// the FR-041 read-only card with no edit affordance at all.
// @spec ADR-013, SDD-014, SDD-020 - Organization/Portfolio is ancestry/reporting only.
// @spec SDD-032, BR-001 - writes go through the mutation service; this page
// gates the affordance on the current Business's membership in
// viewer.ownedBusinessIds (never the global `role` label alone — see
// resolve-viewer.js) and re-reads via the unchanged FR-041 GET after every
// mutation.
// @tested tests/unit/overview-split.test.js, tests/e2e/fr041-business-first.spec.js
// @tested tests/unit/fr059-strategy-edit-ui.test.js, tests/e2e/fr059-strategy-edit.spec.js
// @tested tests/unit/fr060-business-home-read-model.test.js, tests/unit/fr060-business-home-visibility.test.js
// @req FR-299 — below 768px the same data renders through PhoneOverview.
// @spec ADR-125 D1, D4, D5
// @tested tests/unit/overview-phone.test.js, tests/e2e/fr299-mobile-overview.spec.js

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Pencil, Plus, Link2 } from 'lucide-react'
import { PageHeader, Card, Kpi, SectionTitle, StatusPill, ProgressBar, EmptyState, ErrorState } from '@/components/ui'
import { MODE_LABELS, SLUG_BY_MODE } from '@/lib/validation/enums'
import { modeLabelTh, domainLabelTh } from '@/lib/presentation/labels-th'
import { formatDateTh, formatNumberTh } from '@/lib/presentation/format-th'
import { useScope } from '@/context/ScopeContext'
import { useFetch, LoadingCard } from '@/modules/project-manager/components/useApi'
import FirstRunChecklistCard from '@/modules/project-manager/components/FirstRunChecklistCard'
import { buildFirstRunChecklist, countBusinessMembers } from '@/modules/business/application/first-run-checklist'
import BusinessKpiScorecard from '@/modules/project-manager/components/BusinessKpiScorecard'
import BusinessWigExecution from '@/modules/project-manager/components/BusinessWigExecution'
import { RoadmapModal, GoalModal, LinkProjectModal, KeyResultModal, CheckInModal } from '@/modules/project-manager/components/StrategyEditModals'
import { DOMAINS, isDomainAllowedForBusiness } from '@/config/domains'
import { buildBusinessHomeReadModel, DOMAIN_STATE } from '@/modules/business/application/business-home-read-model'
// @req FR-268 — the same pure status calculator the attention queue uses for
// its Key-Result row (business-home-read-model.js), so a card's pill and an
// attention-queue entry about the same Key Result never disagree.
import { keyResultStatus } from '@/modules/project-manager/progress/key-result-progress'
import PhoneOverview from '@/modules/project-manager/components/phone/PhoneOverview'
import { isEmptyBusiness, overviewDateTh, overviewDomainRows } from '@/lib/overview-phone-view'
import { useIsPhone } from '@/lib/use-is-phone'
import { domainsForBusiness } from '@/modules/identity/viewer-domains'
import { isDomainVisible } from '@/config/domains'

// @req FR-060 — the cross-domain half of Business Home: briefing, per-domain
// health and the attention queue. Every figure comes from the pure projection in
// `business/application/business-home-read-model`; this file renders, it does
// not compute (SDD-033).

const SEVERITY_LABEL_TH = { HIGH: 'เร่งด่วน', MED: 'ควรดู', INFO: 'ทราบไว้' }
const KR_STATUS_LABEL_TH = { OK: 'ตามแผน', WARN: 'ช้ากว่าแผน', BAD: 'หลุดเป้า' }
const SEVERITY_PILL = { HIGH: 'pill-blocked', MED: 'pill-active', INFO: 'pill-planned' }
const KR_STATUS_PILL = { OK: 'pill-active', WARN: 'pill-review', BAD: 'pill-blocked' }

function BriefingCard({ briefing }) {
  return (
    <Card className="mb-4">
      <SectionTitle caption="สรุปจากข้อมูลจริงด้านล่าง ไม่ใช่ข้อความที่ AI แต่งขึ้น">สรุปจาก Zuri</SectionTitle>
      <p className="text-xs leading-relaxed">{briefing.line}</p>
    </Card>
  )
}

function DomainHealthCard({ health }) {
  return (
    <Card className="mb-4">
      <SectionTitle caption={health.score === null ? 'ยังไม่มีด้านใดรายงานสุขภาพธุรกิจ' : `คะแนนรวมครอบคลุม ${health.coverageLabel}`}>
        สุขภาพธุรกิจ
      </SectionTitle>
      <div className="mb-3 flex items-baseline gap-2">
        <span className="text-2xl font-bold">{health.score === null ? '—' : health.score}</span>
        <span className="text-[10px] text-muted">คะแนนสุขภาพเต็ม 100 · {health.coverageLabel}</span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {health.domains.map((domain) => {
          const reserved = domain.state === DOMAIN_STATE.RESERVED
          return (
            <div
              key={domain.key}
              className={`rounded-xl border p-3 ${reserved ? 'border-dashed border-[var(--border)] opacity-60' : 'border-[var(--border)]'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">{domainLabelTh(domain.key, domain.label)}</span>
                {/* A reserved domain shows no number at all. A zero here would
                    read as "measured and bad" rather than "not built" (FR-060). */}
                <span className="text-xs font-bold">{domain.score === null ? '—' : domain.score}</span>
              </div>
              <p className="mt-1 text-[10px] text-muted">{domain.signal}</p>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function AttentionCard({ attention }) {
  return (
    <Card className="mb-4" data-testid="business-attention-queue">
      <SectionTitle caption="เรื่องที่ควรดูจากข้อมูลจริงทุกด้าน เรียงตามความสำคัญ">เรื่องที่ต้องดูแล</SectionTitle>
      {attention.length === 0 ? (
        <EmptyState title="ไม่มีเรื่องที่ต้องดูแล" hint="ไม่มีด่านตรวจ เหตุการณ์สำคัญ เป้าหมาย หรือตัวชี้วัดที่เลยกำหนดหรือหลุดเป้าในธุรกิจนี้" />
      ) : (
        <ul className="space-y-2">
          {attention.map((item) => (
            <li key={item.id}>
              <Link href={item.href} className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-3 hover:bg-[var(--brand-surface)]">
                <span className={`pill ${SEVERITY_PILL[item.severity]} shrink-0`}>{SEVERITY_LABEL_TH[item.severity] || item.severity}</span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-bold">{item.title}</span>
                  <span className="block text-[10px] text-muted">{item.detail}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function ProjectProgressRow({ project }) {
  const { data } = useFetch(`/api/progress/project/${project.id}`)
  return (
    <Link href={`/projects/${project.id}`} className="block rounded-xl border border-[#ECEEF1] bg-[#FAFBFC] p-3 hover:border-[#F0BE81]">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-bold">{project.name}</p>
        </div>
        <StatusPill status={project.status} />
      </div>
      <div className="mt-2 flex items-center gap-2">
        <div className="flex-1"><ProgressBar percent={data?.percent ?? 0} label={`ความคืบหน้า ${project.name}`} /></div>
        <span className="w-12 text-right text-xs font-bold">{data ? `${data.percent}%` : '…'}</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {(project.workstreams || []).map((ws) => <span key={ws.id} className="pill pill-planned">{modeLabelTh(ws.executionMode)}</span>)}
      </div>
    </Link>
  )
}

function ExecutionModesCard({ projects }) {
  return (
    <Card>
      <SectionTitle caption="รูปแบบการทำงานมาตรฐาน 7 แบบ">รูปแบบการทำงาน</SectionTitle>
      <div className="space-y-1.5">
        {Object.entries(MODE_LABELS).map(([mode, label], i) => (
          <Link key={mode} href={`/execution/${SLUG_BY_MODE[mode]}`} className="flex items-center justify-between rounded-xl border border-[#ECEEF1] p-2.5 hover:bg-brand-surface">
            <span className="text-[11px] font-bold">{i + 1}. {modeLabelTh(mode)}</span>
            <span className="pill pill-planned">{(projects || []).reduce((s, p) => s + (p.workstreams || []).filter((w) => w.executionMode === mode).length, 0)} กลุ่มงาน</span>
          </Link>
        ))}
      </div>
    </Card>
  )
}

function StrategyCard({ strategy, loading, error, reload, businessId, isOwner, projects }) {
  // Non-OWNER viewers (MEMBER, DEV) never see an edit control here at all —
  // not disabled, not hidden-by-CSS, simply not rendered (FR-059 §1).
  const [editingRoadmap, setEditingRoadmap] = useState(false)
  // Store an id, not the goal object itself: after a mutation, `reload()`
  // replaces `strategy` wholesale, so a captured object reference would go
  // stale (e.g. a just-linked Project would not show in an already-open Link
  // modal until it was closed and reopened). Re-deriving the live goal by id
  // from the freshly-reloaded `strategy` on every render keeps an open modal
  // in sync with its own mutation.
  const [goalModalState, setGoalModalState] = useState(null) // { goalId, horizonId } | null
  const [linkingGoalId, setLinkingGoalId] = useState(null)
  const [krModalState, setKrModalState] = useState(null) // { goalId, keyResultId } | null
  const [checkInKrId, setCheckInKrId] = useState(null)

  const roadmap = strategy?.roadmaps?.[0] || null
  const horizonOptions = roadmap ? roadmap.horizons.map((h) => ({ id: h.id, key: h.key, label: h.label })) : []
  const allGoals = roadmap ? roadmap.horizons.flatMap((h) => h.goals) : []
  const editingGoal = goalModalState?.goalId ? allGoals.find((g) => g.id === goalModalState.goalId) || null : null
  const linkingGoal = linkingGoalId ? allGoals.find((g) => g.id === linkingGoalId) || null : null
  const krModalGoal = krModalState?.goalId ? allGoals.find((g) => g.id === krModalState.goalId) || null : null
  const editingKeyResult = krModalState?.keyResultId
    ? (krModalGoal?.keyResults || []).find((kr) => kr.id === krModalState.keyResultId) || null
    : null
  const checkInKeyResult = checkInKrId
    ? allGoals.flatMap((g) => g.keyResults || []).find((kr) => kr.id === checkInKrId) || null
    : null
  const onMutated = () => reload()

  return (
    <Card className="mb-4" data-testid="business-strategy">
      <div className="mb-3 flex items-center justify-between gap-3">
        <SectionTitle caption="ทิศทางของธุรกิจ เหนือการทำงานของแต่ละโปรเจกต์">ทิศทางธุรกิจ · แผนและเป้าหมาย</SectionTitle>
        {isOwner && roadmap && (
          <button type="button" className="btn px-2 py-1 text-[11px]" onClick={() => setEditingRoadmap(true)}>
            <Pencil size={12} className="mr-1 inline" aria-hidden /> แก้ไขแผน
          </button>
        )}
      </div>
      {loading && <LoadingCard />}
      {error && <ErrorState detail={error} retry={reload} />}
      {!loading && !error && strategy && strategy.roadmaps.length === 0 && (
        <EmptyState
          title="ยังไม่มีแผนธุรกิจ"
          hint="กำหนดทิศทางธุรกิจก่อนแตกงานเป็นโปรเจกต์เพิ่ม"
          action={isOwner && (
            <button type="button" className="btn btn-primary" onClick={() => setEditingRoadmap(true)}>
              <Plus size={13} className="mr-1 inline" aria-hidden /> สร้างแผนธุรกิจ
            </button>
          )}
        />
      )}
      {!loading && !error && roadmap && (
        <div>
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold">{roadmap.title}</p>
              {roadmap.description && <p className="mt-1 text-xs text-muted">{roadmap.description}</p>}
            </div>
            <span className="pill pill-planned">{strategy.summary.horizonCount} ช่วงเวลา</span>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {roadmap.horizons.map((horizon) => (
              <div key={horizon.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3" data-testid={`strategy-horizon-${horizon.key.toLowerCase()}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold">{horizon.label}</p>
                  {horizon.targetAt && <span className="text-[10px] text-muted">{formatDateTh(horizon.targetAt)}</span>}
                </div>
                <div className="mt-3 space-y-2">
                  {horizon.goals.length === 0 && <p className="text-[10px] text-muted">ยังไม่มีเป้าหมาย</p>}
                  {horizon.goals.map((goal) => (
                    <div key={goal.id} className="rounded-lg border border-[var(--border)] bg-white p-2.5" data-testid={`strategy-goal-${goal.code}`}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[11px] font-bold">{goal.title}</p>
                        <StatusPill status={goal.status} />
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="flex-1"><ProgressBar percent={goal.progress} label={`ความคืบหน้า ${goal.title}`} /></div>
                        <span className="text-[10px] font-bold">{goal.progress}%</span>
                      </div>
                      {goal.projects.length > 0 && <p className="mt-1 text-[10px] text-muted">เชื่อมกับ {goal.projects.length} โปรเจกต์</p>}
                      {goal.keyResults && goal.keyResults.length > 0 && (
                        <div className="mt-2 space-y-1.5 border-t border-dashed border-[var(--border)] pt-2">
                          {goal.keyResults.map((kr) => {
                            const status = keyResultStatus(kr.progress, kr.expectedProgress, kr.confidence)
                            return (
                              <div key={kr.id} className="rounded-lg bg-[var(--surface-muted)] p-2" data-testid={`strategy-kr-${kr.code}`}>
                                <div className="flex items-start justify-between gap-2">
                                  <p className="truncate text-[10px] font-bold">{kr.title}</p>
                                  <span className={`pill ${KR_STATUS_PILL[status]} shrink-0`}>{KR_STATUS_LABEL_TH[status] || status}</span>
                                </div>
                                <div className="mt-1 flex items-center gap-2">
                                  <div className="flex-1"><ProgressBar percent={kr.progress} label={`ความคืบหน้า ${kr.title}`} /></div>
                                  <span className="text-[9px] font-bold">{kr.progress}%</span>
                                </div>
                                <p className="mt-0.5 text-[9px] text-muted">{formatNumberTh(kr.current)} / {formatNumberTh(kr.target)} {kr.unit}</p>
                                {isOwner && (
                                  <div className="mt-1.5 flex gap-1.5">
                                    <button
                                      type="button"
                                      className="btn px-1.5 py-0.5 text-[10px]"
                                      onClick={() => setKrModalState({ goalId: goal.id, keyResultId: kr.id })}
                                      aria-label={`แก้ไข ${kr.title}`}
                                    >
                                      <Pencil size={10} className="mr-1 inline" aria-hidden /> แก้ไข
                                    </button>
                                    <button type="button" className="btn px-1.5 py-0.5 text-[10px]" onClick={() => setCheckInKrId(kr.id)}>
                                      อัปเดตผล
                                    </button>
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                      {isOwner && (
                        <button
                          type="button"
                          className="mt-1.5 w-full rounded-lg border border-dashed border-[var(--border)] py-1 text-[9px] font-semibold text-muted hover:bg-[var(--brand-surface)]"
                          onClick={() => setKrModalState({ goalId: goal.id, keyResultId: null })}
                        >
                          <Plus size={10} className="mr-1 inline" aria-hidden /> ตัวชี้วัดผลลัพธ์
                        </button>
                      )}
                      {isOwner && (
                        <div className="mt-2 flex gap-1.5">
                          <button
                            type="button"
                            className="btn px-1.5 py-0.5 text-[10px]"
                            onClick={() => setGoalModalState({ goalId: goal.id, horizonId: horizon.id })}
                            aria-label={`แก้ไข ${goal.title}`}
                          >
                            <Pencil size={11} className="mr-1 inline" aria-hidden /> แก้ไข
                          </button>
                          <button
                            type="button"
                            className="btn px-1.5 py-0.5 text-[10px]"
                            onClick={() => setLinkingGoalId(goal.id)}
                            aria-label={`เชื่อมโปรเจกต์กับ ${goal.title}`}
                          >
                            <Link2 size={11} className="mr-1 inline" aria-hidden /> เชื่อมโปรเจกต์
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                  {isOwner && (
                    <button
                      type="button"
                      className="w-full rounded-lg border border-dashed border-[var(--border)] py-1.5 text-[10px] font-semibold text-muted hover:bg-[var(--brand-surface)]"
                      onClick={() => setGoalModalState({ goalId: null, horizonId: horizon.id })}
                    >
                      <Plus size={11} className="mr-1 inline" aria-hidden /> เพิ่มเป้าหมาย
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* T3b-1 FIX 3: rendered conditionally on `editingRoadmap` (like GoalModal
          and LinkProjectModal below), not unconditionally-with-`open`-toggled.
          RoadmapModal's form/horizons state is a `useState(() => ...)`
          initializer that only re-runs on mount — leaving it permanently
          mounted with only `open` flipping meant Cancel discarded nothing
          (reopening showed the previously-typed, supposedly-cancelled text)
          and a goal created while the modal was closed still showed the
          horizon's stale goalCount on reopen. Unmounting on close (the shared
          `Modal` already no-ops while `open` is false, so this changes
          nothing about the closed-state rendering) forces a fresh initializer
          run — and therefore fresh form state and a fresh goalCount — on
          every open. */}
      {isOwner && editingRoadmap && (
        <RoadmapModal
          key={roadmap ? roadmap.id : `new-roadmap-${businessId}`}
          open
          onClose={() => setEditingRoadmap(false)}
          businessId={businessId}
          roadmap={roadmap}
          onSaved={onMutated}
        />
      )}
      {isOwner && goalModalState && (
        <GoalModal
          key={goalModalState.goalId || `new-${goalModalState.horizonId}`}
          open
          onClose={() => setGoalModalState(null)}
          businessId={businessId}
          roadmapId={roadmap?.id}
          horizons={horizonOptions}
          goal={editingGoal}
          currentHorizonId={goalModalState.horizonId}
          onSaved={onMutated}
        />
      )}
      {isOwner && linkingGoal && (
        <LinkProjectModal
          key={linkingGoal.id}
          open
          onClose={() => setLinkingGoalId(null)}
          goal={linkingGoal}
          projects={projects}
          onSaved={onMutated}
        />
      )}
      {isOwner && krModalState && krModalGoal && (
        <KeyResultModal
          key={krModalState.keyResultId || `new-kr-${krModalState.goalId}`}
          open
          onClose={() => setKrModalState(null)}
          goal={krModalGoal}
          keyResult={editingKeyResult}
          onSaved={onMutated}
        />
      )}
      {isOwner && checkInKeyResult && (
        <CheckInModal
          key={checkInKeyResult.id}
          open
          onClose={() => setCheckInKrId(null)}
          keyResult={checkInKeyResult}
          onSaved={onMutated}
        />
      )}
    </Card>
  )
}

function BusinessOverview({ scope }) {
  // BusinessShellGuard resolves BUSINESS_REQUIRED/FORBIDDEN and redirects to
  // `/businesses` before this page mounts, so an authorized `activeBusinessId`
  // is a precondition here (FR-044; ADR-015 Consequences). The page owning a
  // second "choose a Business" empty state was a pre-FR-044 leftover that no
  // route could reach.
  const businessId = scope.shell.activeBusinessId
  const params = new URLSearchParams()
  // Overview is the Business strategy surface. A module-local Workspace
  // selection must not turn a portfolio-shared Project into Business-owned work.
  if (businessId) {
    params.set('businessId', businessId)
    // The Overview projection still needs relation-rich Project rows. Keep it
    // explicit while the /projects page uses the stable list DTO.
    params.set('view', 'overview')
  }
  const { data: projects, loading, error, errorStatus, reload } = useFetch(
    businessId ? `/api/projects?${params.toString()}` : null,
    [businessId],
  )
  const strategy = useFetch(
    businessId ? `/api/business/strategy?businessId=${encodeURIComponent(businessId)}` : null,
    [businessId],
  )
  const router = useRouter()
  const isPhone = useIsPhone()
  const refreshStrategy = async () => {
    // The strategy response owns the grouped KPI projection and attention rows.
    // Re-read it after every write; refresh the route projection as well.
    await strategy.reload()
    router.refresh()
  }
  // @req FR-059 - edit affordances are gated on the resolved viewer's
  // per-Business OWNER grant (`ownedBusinessIds`), the same `/api/viewer`
  // contract DomainBar/BusinessShellGuard already use for the rest of the
  // shell. `viewer.data?.role === 'OWNER'` is a *global* per-principal label
  // (resolve-viewer.js) — true for any principal who owns any single
  // Business — so it would wrongly show edit affordances for this Business
  // to an OWNER-of-somewhere-else who is only a MEMBER here. Gating on
  // membership of the *current* Business in ownedBusinessIds is the correct,
  // per-Business check; a MEMBER or platform DEV grant (ownedBusinessIds: [])
  // still never renders an edit control.
  const viewer = useFetch('/api/viewer')
  const isOwner = Boolean(viewer.data?.ownedBusinessIds?.includes(businessId))
  // @req FR-060 — composed from the owning domains' read models (FR-042 people,
  // FR-040 projects, FR-041 strategy), never by querying their tables (SDD-033).
  const people = useFetch(
    businessId ? `/api/people?businessId=${encodeURIComponent(businessId)}` : null,
    [businessId],
  )

  // First-run checklist inputs: cheap existing GET reads. A failed read (e.g. a
  // viewer without the inventory/line-oa domain) leaves the count undefined and
  // buildFirstRunChecklist omits that step.
  const products = useFetch(
    businessId ? `/api/inventory/products?businessId=${encodeURIComponent(businessId)}` : null,
    [businessId],
  )
  const lineAccounts = useFetch(
    businessId ? `/api/line-oa/accounts?businessId=${encodeURIComponent(businessId)}` : null,
    [businessId],
  )

  const workstreamCount = (projects || []).reduce((s, p) => s + (p.workstreams?.length || 0), 0)
  const openGates = (projects || []).reduce((s, p) => s + (p.gates || []).filter((g) => g.required && !['PASSED', 'WAIVED'].includes(g.status)).length, 0)
  const milestonesDone = (projects || []).reduce((s, p) => s + (p.milestones || []).filter((m) => m.status === 'DONE').length, 0)
  const milestonesTotal = (projects || []).reduce((s, p) => s + (p.milestones || []).length, 0)

  const home = buildBusinessHomeReadModel({
    projects: projects || [],
    strategy: strategy.data,
    domains: DOMAINS,
    peopleCount: Array.isArray(people.data) ? people.data.length : people.data?.people?.length,
  })

  // @req FR-060 — the invite step counts members, the thing inviting creates.
  const members = useFetch(
    businessId && isOwner ? '/api/platform/users' : null,
    [businessId, isOwner],
  )

  const arrayLength = (r) => (!r.error && Array.isArray(r.data) ? r.data.length : undefined)
  const firstRun = buildFirstRunChecklist({
    projectCount: projects ? projects.length : undefined,
    productCount: arrayLength(products),
    lineAccountCount: arrayLength(lineAccounts),
    memberCount: countBusinessMembers(members.data, { businessId, viewerId: viewer.data?.principal?.id }),
  })

  const activeProjects = (projects || []).filter((p) => p.status === 'ACTIVE').length
  const kpiScorecard = (
    <BusinessKpiScorecard
      businessId={businessId}
      kpiGroups={strategy.data?.kpis || []}
      canManage={isOwner}
      loading={strategy.loading}
      error={strategy.error}
      retry={strategy.reload}
      onSaved={refreshStrategy}
    />
  )
  const wigExecution = (
    <BusinessWigExecution
      businessId={businessId}
      execution={strategy.data?.wigExecution}
      goals={strategy.data?.goals || []}
      canManage={isOwner}
      onSaved={refreshStrategy}
    />
  )
  const strategyCard = (
    <StrategyCard
      strategy={strategy.data}
      loading={strategy.loading}
      error={strategy.error}
      reload={strategy.reload}
      businessId={businessId}
      isOwner={isOwner}
      projects={projects}
    />
  )

  if (isPhone) {
    // Offer no domain until the viewer lands, so no row is one the guard refuses.
    const granted = viewer.data ? domainsForBusiness(viewer.data, businessId) : []
    const empty = isEmptyBusiness({ projects, strategy: strategy.data, attention: home.attention })
    const sections = [
      { key: 'plan', title: 'ทิศทางธุรกิจ · แผนและเป้าหมาย', content: strategyCard },
      strategy.data && { key: 'kpi', title: 'ตัวชี้วัดธุรกิจ', content: kpiScorecard },
      strategy.data && { key: 'wig', title: 'ติดตามเป้าหมายประจำสัปดาห์', content: wigExecution },
      !empty && { key: 'health', title: 'สรุปและสุขภาพธุรกิจ', content: <><BriefingCard briefing={home.briefing} /><DomainHealthCard health={home.health} /></> },
      !empty && {
        key: 'projects',
        title: 'โปรเจกต์ทั้งหมด',
        content: (projects || []).length === 0
          ? <p className="rounded-2xl border border-[var(--border)] bg-white p-3 text-[13px] text-muted">ยังไม่มีโปรเจกต์ในธุรกิจนี้</p>
          : <div className="space-y-2">{(projects || []).map((p) => <ProjectProgressRow key={p.id} project={p} />)}</div>,
      },
      !empty && { key: 'modes', title: 'รูปแบบการทำงาน', content: <ExecutionModesCard projects={projects} /> },
    ].filter(Boolean)

    return (
      <PhoneOverview
        key={businessId}
        dateLabel={overviewDateTh(new Date())}
        // A first strategy read is waited for only when there is no Project to show.
        loading={loading || (!viewer.data && viewer.loading) || (!projects?.length && strategy.loading && !strategy.data)}
        error={error}
        errorStatus={errorStatus}
        onRetry={() => { reload(); strategy.reload() }}
        strategyState={{ loading: strategy.loading && !strategy.data, error: strategy.error, reload: strategy.reload }}
        attention={home.attention}
        canOpenProjects={Boolean(viewer.data) && isDomainVisible('projects', granted)}
        figures={[
          { label: 'โปรเจกต์ที่กำลังดำเนินการ', value: activeProjects },
          { label: 'กลุ่มงาน', value: workstreamCount },
          { label: 'ด่านตรวจที่ยังไม่ผ่าน', value: openGates, warn: openGates > 0 },
          { label: 'เหตุการณ์สำคัญที่เสร็จ', value: `${milestonesDone}/${milestonesTotal}` },
        ]}
        empty={empty}
        isOwner={isOwner}
        domainRows={overviewDomainRows({ grantedKeys: granted, business: scope.shell.activeBusiness, health: home.health, attention: home.attention })}
        checklist={firstRun}
        sections={sections}
      />
    )
  }

  return (
    <div>
      <PageHeader
        eyebrow="ภาพรวมธุรกิจ"
        title={`${scope.shell.activeBusiness.name} — ภาพรวมธุรกิจ`}
        subtitle="สุขภาพธุรกิจ ผลลัพธ์ และสิ่งที่ควรทำต่อ เปิดดูรายละเอียดของแต่ละด้านเมื่อจำเป็นเท่านั้น"
      />
      {loading && <LoadingCard />}
      {error && <ErrorState detail={error} retry={reload} />}
      {!loading && !error && (
        <>
          <FirstRunChecklistCard checklist={firstRun} />
          <BriefingCard briefing={home.briefing} />
          <div className="mb-4 grid grid-cols-4 gap-3 max-md:grid-cols-2">
            <Kpi label="โปรเจกต์ที่กำลังดำเนินการ" value={(projects || []).filter((p) => p.status === 'ACTIVE').length} meta={`ทั้งหมด ${(projects || []).length} โปรเจกต์ในธุรกิจนี้`} />
            <Kpi label="กลุ่มงาน" value={workstreamCount} meta="รวมทุกรูปแบบการทำงาน" />
            <Kpi label="ด่านตรวจที่ยังไม่ผ่าน" value={openGates} tone={openGates > 0 ? 'warn' : 'good'} meta="ต้องผ่านก่อนนับความคืบหน้า" />
            <Kpi label="เหตุการณ์สำคัญที่เสร็จแล้ว" value={`${milestonesDone}/${milestonesTotal}`} meta="ในธุรกิจนี้" />
          </div>
          <DomainHealthCard health={home.health} />
          <AttentionCard attention={home.attention} />
          {kpiScorecard}
          {wigExecution}
          {strategyCard}
          <Card className="mb-4">
            <SectionTitle caption="เปิดแต่ละด้านโดยไม่เปลี่ยนธุรกิจที่เลือก">ด้านของธุรกิจ</SectionTitle>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {/* Business Home is this page — linking to itself would be a
                  no-op tile, so the slot is excluded from its own shortcut list. */}
              {DOMAINS.filter((domain) => !domain.soon && domain.key !== 'business-home').filter((domain) => isDomainAllowedForBusiness(domain, scope.shell.activeBusiness)).map((domain) => {
                const Icon = domain.icon
                return (
                  <Link key={domain.key} href={domain.sub[0].path} className="flex items-center gap-3 rounded-xl border border-[var(--border)] p-3 transition hover:bg-[var(--brand-surface)]">
                    <span className="grid h-9 w-9 place-items-center rounded-lg bg-[var(--brand-tint)] text-[var(--brand-dark)]" aria-hidden><Icon size={17} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold">{domainLabelTh(domain.key, domain.label)}</span>
                      <span className="block text-[10px] text-muted">{domain.key === 'projects' ? 'โปรเจกต์ งาน และความคืบหน้าการส่งมอบ' : domain.key === 'people' ? 'รายชื่อทีมงานและสมาชิก' : 'แดชบอร์ดของด้านนี้'}</span>
                    </span>
                  </Link>
                )
              })}
            </div>
          </Card>
          <div className="grid grid-cols-[1.5fr_1fr] gap-4 max-md:grid-cols-1">
            <Card>
              <SectionTitle caption="โปรเจกต์ของธุรกิจนี้ กดเพื่อเปิดดู">โปรเจกต์</SectionTitle>
              {(projects || []).length === 0 ? (
                <EmptyState title="ยังไม่มีโปรเจกต์ในธุรกิจนี้" hint="สร้างโปรเจกต์ใหม่เพื่อเริ่มวางแผนและติดตามงาน" action={<Link className="btn btn-primary" href="/projects/new">สร้างโปรเจกต์</Link>} />
              ) : (
                <div className="space-y-2.5">{(projects || []).map((p) => <ProjectProgressRow key={p.id} project={p} />)}</div>
              )}
            </Card>
            <ExecutionModesCard projects={projects} />
          </div>
        </>
      )}
    </div>
  )
}

export default function OverviewPage() {
  const scope = useScope()
  return <BusinessOverview scope={scope} />
}
