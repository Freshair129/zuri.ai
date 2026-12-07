// @req FR-086 — owner-facing navigation copy is Thai; presentation only.
// @spec NFR-008
// @tested tests/unit/thai-nav-labels.test.js
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { DOMAINS, DOMAIN_GROUPS } from '@/config/domains'
import { INVENTORY_TABS, PROCUREMENT_TABS, COMMERCE_TABS } from '@/lib/module-tabs'
import { PM_MODULES, PM_WORK_VIEWS } from '@/modules/project-manager/navigation'
import { BASE_CONTEXT_LEVELS, SCOPE_VIEWS } from '@/config/scope-views'
import { MODE_LABELS } from '@/lib/validation/enums'
import {
  unitLabelTh, modeLabelTh, employmentTypeLabelTh, employmentStatusLabelTh, roleLabelTh,
} from '@/lib/presentation/labels-th'
import { formatNumberTh } from '@/lib/presentation/format-th'

const FORBIDDEN = [
  'Business Home', 'SCM', 'CRM', 'Marketing', 'HR / People', 'Projects & Work', 'Asset Management',
  'LINE OA Studio', 'Knowledge (GKS)', 'Platform', 'Dashboard', 'Procurement', 'Locations', 'Work Orders',
  'Recipes', 'Reservations', 'Stocktake', 'SKU Hygiene', 'Receiving & Inspection', 'Asset Register',
  'Sales Tasks', 'Market Intelligence', 'Knowledge console', 'Documents',
  'All Work', 'Strategy', 'Campaigns', 'Content & Creative', 'Orders', 'Billing', 'Cost Sheets', 'Goods Receipts',
  'Users', 'Audit', 'Backup', 'Settings', 'Integrations', 'Timeline', 'Execution', 'Dependencies', 'Milestones & Gates',
  'Files', 'Repositories', 'People Directory', 'Product Readiness', 'Templates', 'Data Pipeline Map',
  'LINE FAQ candidates', 'Operations',
]

describe('Thai navigation labels', () => {
  const labels = [
    ...DOMAINS.flatMap((d) => [d.label, ...d.sub.map((s) => s.label)]),
    ...DOMAIN_GROUPS.map((g) => g.label),
    ...INVENTORY_TABS.map((t) => t.label),
    ...PROCUREMENT_TABS.map((t) => t.label),
    ...COMMERCE_TABS.map((t) => t.label),
  ]
  it.each(FORBIDDEN)('no nav label equals the English "%s"', (english) => {
    expect(labels).not.toContain(english)
  })
  it('nav config source contains none of the listed English labels', () => {
    const src = readFileSync('src/config/domains.js', 'utf8') + readFileSync('src/lib/module-tabs.js', 'utf8')
    for (const english of FORBIDDEN) {
      expect(src.includes(`label: '${english}'`)).toBe(false)
    }
  })
})

describe('Projects & Work navigation, scope bar and sidebar copy', () => {
  it('translates the six module names and Business tabs', () => {
    const labels = PM_MODULES.flatMap((m) => [m.label, ...(m.businessTabs || []).map((t) => t.label)])
    for (const english of ['Work Management', 'Resource Coordination', 'Delivery Design', 'Delivery Governance', 'Agent Delivery', 'All Work', 'Milestones & Gates', 'Files', 'Repositories', 'Projects']) {
      expect(labels).not.toContain(english)
    }
    expect(PM_MODULES.find((m) => m.id === 'module.work-management').label).toBe('การจัดการงาน')
    expect(PM_MODULES.find((m) => m.id === 'module.resource-coordination').label).toBe('การประสานทรัพยากร')
  })
  it('keeps projects sidebar group headers Thai', () => {
    const groups = new Set(DOMAINS.find((d) => d.key === 'projects').sub.map((s) => s.group).filter(Boolean))
    expect([...groups]).toEqual(['ทุกโปรเจกต์', 'ธุรกิจ'])
  })
  it('scope bar levels and placeholders are Thai', () => {
    expect(BASE_CONTEXT_LEVELS.map((l) => l.label)).toEqual(['กลุ่ม', 'องค์กร', 'ธุรกิจ'])
    expect(SCOPE_VIEWS.pm.levels.map((l) => l.label)).toEqual(['กลุ่ม', 'ธุรกิจ', 'พื้นที่ทำงาน', 'โปรเจกต์'])
  })
  it('aria-labels in the shell chrome are Thai', () => {
    const sidebar = readFileSync('src/components/layouts/Sidebar.jsx', 'utf8')
    const topbar = readFileSync('src/components/layouts/Topbar.jsx', 'utf8')
    expect(sidebar).toContain('aria-label="สลับเมนูโปรเจกต์และงาน"')
    expect(sidebar).toContain('aria-label="ทุกโปรเจกต์"')
    expect(topbar).toContain('aria-label="เลือกธุรกิจจากองค์กร"')
    expect(sidebar).not.toContain('Toggle Projects & Work navigation')
    expect(topbar).not.toContain('Select Business from Organization')
  })
})

describe('project work views, child tabs and execution modes', () => {
  const thai = /[฀-๿]/
  const isEnglishOnly = (text) => !thai.test(text)
  const tabLabels = () => PM_MODULES.flatMap((m) => [
    m.label,
    ...(m.businessTabs || []).map((t) => t.label),
    ...(m.projectTabs || []).map((t) => t.label),
    ...(m.plannedBusinessTabs || []).map((t) => t.label),
    ...(m.plannedProjectTabs || []).map((t) => t.label),
  ])
  it('project work view tabs are Thai', () => {
    expect(PM_WORK_VIEWS.map((v) => v.label)).toEqual([
      'แผนการดำเนินงาน', 'โครงสร้างงาน', 'บอร์ด', 'รายการงาน', 'ตารางเวลา', 'หมุดหมาย', 'แผนผังความเชื่อมโยง',
    ])
  })
  it('every module, business tab, project tab and planned tab label is Thai except API', () => {
    const english = tabLabels().filter((label) => isEnglishOnly(label) && label !== 'API')
    expect(english).toEqual([])
  })
  it('keeps tab ids and routes untouched', () => {
    expect(PM_WORK_VIEWS.map((v) => v.suffix)).toEqual([
      '/roadmap', '/structure', '/board', '/all-work', '/timeline', '/milestones', '/dependencies',
    ])
    expect(PM_MODULES.find((m) => m.id === 'module.delivery-design').projectTabs.map((t) => t.id)).toEqual(['dd.domains', 'dd.features'])
  })
  it('execution mode names are Thai while stored values stay English enums', () => {
    for (const mode of ['SOFTWARE_SPRINT', 'DATA_MIGRATION', 'B2B_SALES', 'B2C_CAMPAIGN', 'PRODUCT_LAUNCH', 'OPERATIONS', 'BUSINESS_EXPANSION']) {
      expect(modeLabelTh(mode)).toMatch(thai)
    }
    expect(MODE_LABELS.SOFTWARE_SPRINT).toBe('Software Sprint')
  })
  it('owner pages no longer render the raw English mode label', () => {
    for (const file of [
      'src/app/(pm)/projects/new/page.jsx',
      'src/app/(pm)/projects/[projectId]/roadmap/page.jsx',
      'src/app/(pm)/workspaces/[workspaceId]/page.jsx',
      'src/modules/project-manager/components/HumanPlanBuilderModal.jsx',
      'src/modules/project-manager/components/WorkstreamModal.jsx',
    ]) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/\{MODE_LABELS\[/)
    }
  })
  it('project-scoped page headings, eyebrows and empty states are Thai', () => {
    const forbidden = {
      'src/app/(pm)/projects/[projectId]/all-work/page.jsx': ['eyebrow="Project Work"', 'title="All Work"', '>All projects<'],
      'src/app/(pm)/projects/[projectId]/timeline/page.jsx': ['title="Schedule"'],
      'src/app/(pm)/projects/[projectId]/dependencies/page.jsx': ['title="Dependency Map"'],
      'src/app/(pm)/projects/[projectId]/milestones/page.jsx': ['title="Milestones & Gates"'],
      'src/app/(pm)/projects/[projectId]/board/page.jsx': ['Work Execution'],
      'src/app/(pm)/projects/[projectId]/team/page.jsx': ['title="Team"', 'Add team member', '>Choose a person<'],
      'src/app/(pm)/projects/[projectId]/files/page.jsx': ['title="Files"'],
      'src/app/(pm)/projects/[projectId]/repositories/page.jsx': ['title="Linked repositories"', 'No repositories linked'],
      'src/app/(pm)/projects/[projectId]/structure/page.jsx': ['Project Structure Plan'],
      'src/app/(pm)/projects/[projectId]/roadmap/page.jsx': ['title="Project not found"', 'No work recorded.'],
      'src/app/(pm)/projects/[projectId]/inventory/page.jsx': ['title="Recent activity"', 'label="Work items"'],
      'src/modules/project-manager/components/ProjectTabs.jsx': ['Seven Work views below', 'Back to Project', 'Return to Project overview', 'project sections', 'planned capabilities', '(read only)'],
      'src/modules/project-manager/views/DependencyMap.jsx': ['Correct handoff', 'Retry handoff', 'Reload Project', 'Connection source', 'Undo last handoff', 'Dependency edges'],
      'src/modules/project-manager/views/universal/TimelineView.jsx': ['Nothing scheduled'],
      'src/modules/people/components/PeopleDirectory.jsx': ['eyebrow="HR / People"', 'Members with access', 'Add Employment'],
      'src/components/ui/index.jsx': ['Nothing here yet'],
    }
    for (const [file, bad] of Object.entries(forbidden)) {
      const src = readFileSync(file, 'utf8')
      for (const text of bad) expect(src.includes(text), `${file} still has ${text}`).toBe(false)
    }
  })
  it('employment and role helpers map known values and pass unknown ones through', () => {
    expect(employmentTypeLabelTh('EMPLOYEE')).toBe('พนักงานประจำ')
    expect(employmentStatusLabelTh('ON_LEAVE')).toBe('ลาพัก')
    expect(roleLabelTh('OWNER')).toBe('เจ้าของ')
    expect(roleLabelTh('CUSTOM_ROLE')).toBe('CUSTOM_ROLE')
  })
})

describe('presentation helpers', () => {
  it('maps unit codes without altering unknown ones', () => {
    expect(unitLabelTh('BAG')).toBe('ถุง')
    expect(unitLabelTh('ZZ9')).toBe('ZZ9')
  })
  it('formats numbers with thousands separators', () => {
    expect(formatNumberTh(150000)).toBe('150,000')
    expect(formatNumberTh(306000)).toBe('306,000')
  })
})
