// @req FR-299 — the Business overview below 768px: the date line, the attention
//   rows, the domain rows and when a Business counts as empty.
// @req FR-060 — presentation of the existing Business Home read model only.
// @spec ADR-125 D1, D4, open item 1 — no attention row is added here: pending
//   payments and low stock have no read-model data, so none is shown.
// @spec SDD-033 — pure: no I/O, nothing persisted.
// @tested tests/unit/overview-phone.test.js

import { DOMAINS, isDomainAllowedForBusiness, isDomainVisible } from '@/config/domains'
import { BOTTOM_BAR_PRIORITY, domainRootPath } from '@/lib/mobile-nav'

export const ATTENTION_PREVIEW = 3
export const DOMAIN_PREVIEW = 3

/** "อังคาร 22 ธ.ค." in Asia/Bangkok, whatever the device's time zone is. */
export function overviewDateTh(value) {
  const parts = new Intl.DateTimeFormat('th-TH', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' })
    .formatToParts(value)
  const part = (type) => parts.find((item) => item.type === type)?.value || ''
  return `${part('weekday').replace(/^วัน/, '')} ${part('day')} ${part('month')}`
}

// The read model's item ids carry the source; a weekly-session row is the only
// one with no prefix. `section` is where this page itself shows the source.
const KINDS = [
  { prefix: 'gate:', kind: 'gate' },
  { prefix: 'milestone:', kind: 'milestone' },
  { prefix: 'goal:', kind: 'goal', section: 'plan' },
  { prefix: 'goal-unlinked:', kind: 'goal', section: 'plan' },
  { prefix: 'key-result:', kind: 'keyResult', section: 'plan' },
  { prefix: 'business-kpi:', kind: 'kpi', section: 'kpi' },
]

/**
 * One row per read-model item, in the read model's order. A project record row
 * links to the project only when the viewer may open that domain; a row whose
 * href is this page opens the matching section instead of linking to itself.
 */
export function attentionRows(attention, { canOpenProjects = false } = {}) {
  return (attention || []).map((item) => {
    const match = KINDS.find(({ prefix }) => item.id.startsWith(prefix))
    const split = item.title.indexOf(' — ')
    const heading = split < 0 ? item.title : item.title.slice(0, split)
    const subject = split < 0 ? '' : item.title.slice(split + 3)
    const detail = item.detail.replace(/^โปรเจกต์และงาน · /, '')
    const onPage = item.href === '/overview'
    return {
      id: item.id,
      kind: match?.kind || 'session',
      severity: item.severity,
      title: heading,
      detail: [subject, detail].filter(Boolean).join(' · '),
      href: !onPage && canOpenProjects ? item.href : null,
      section: onPage ? match?.section || 'wig' : null,
    }
  })
}

const rank = (key) => {
  const index = BOTTOM_BAR_PRIORITY.findIndex((item) => item.key === key)
  return index < 0 ? BOTTOM_BAR_PRIORITY.length : index
}

/**
 * The domains this viewer may open in this Business, bottom-bar priority first.
 * Only Projects & Work has a health signal, so only it can carry a status.
 */
export function overviewDomainRows({ grantedKeys, business, health, attention }) {
  const delivery = (attention || []).some((item) => item.id.startsWith('gate:') || item.id.startsWith('milestone:'))
  return DOMAINS
    .filter((domain) => !domain.soon && domain.key !== 'business-home'
      && isDomainAllowedForBusiness(domain, business) && isDomainVisible(domain.key, grantedKeys))
    .sort((left, right) => rank(left.key) - rank(right.key))
    .map((domain) => {
      const scored = health?.domains.find((row) => row.key === domain.key)?.score != null
      const status = domain.key === 'projects' && scored ? (delivery ? 'WATCH' : 'ON_PLAN') : null
      return { key: domain.key, label: domain.label, path: domainRootPath(domain), status }
    })
}

/** Nothing recorded yet that the overview could summarise. */
export function isEmptyBusiness({ projects, strategy, attention }) {
  if (!projects || !strategy) return false
  return projects.length === 0
    && !(strategy.roadmaps || []).length
    && !(strategy.kpis || []).some((group) => (group.kpis || []).length)
    && !(attention || []).length
}

/** Only an OWNER creates a Project (FR-072), so others are not offered that step. */
export function phoneChecklist(checklist, { isOwner }) {
  if (!checklist?.visible || isOwner) return checklist
  const steps = checklist.steps.filter((step) => step.id !== 'create-project')
  const doneCount = steps.filter((step) => step.done).length
  return { steps, doneCount, total: steps.length, visible: doneCount < steps.length }
}
