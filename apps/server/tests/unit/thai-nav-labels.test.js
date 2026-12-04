// @req FR-086 — owner-facing navigation copy is Thai; presentation only.
// @spec NFR-008
// @tested tests/unit/thai-nav-labels.test.js
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { DOMAINS, DOMAIN_GROUPS } from '@/config/domains'
import { INVENTORY_TABS, PROCUREMENT_TABS, COMMERCE_TABS } from '@/lib/module-tabs'
import { PM_MODULES } from '@/modules/project-manager/navigation'
import { BASE_CONTEXT_LEVELS, SCOPE_VIEWS } from '@/config/scope-views'
import { unitLabelTh } from '@/lib/presentation/labels-th'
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
