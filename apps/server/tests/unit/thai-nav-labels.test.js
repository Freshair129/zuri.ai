// @req FR-086 — owner-facing navigation copy is Thai; presentation only.
// @spec NFR-008
// @tested tests/unit/thai-nav-labels.test.js
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { DOMAINS, DOMAIN_GROUPS } from '@/config/domains'
import { INVENTORY_TABS, PROCUREMENT_TABS } from '@/lib/module-tabs'
import { unitLabelTh } from '@/lib/presentation/labels-th'
import { formatNumberTh } from '@/lib/presentation/format-th'

const FORBIDDEN = [
  'Business Home', 'SCM', 'CRM', 'Marketing', 'HR / People', 'Projects & Work', 'Asset Management',
  'LINE OA Studio', 'Knowledge (GKS)', 'Platform', 'Dashboard', 'Procurement', 'Locations', 'Work Orders',
  'Recipes', 'Reservations', 'Stocktake', 'SKU Hygiene', 'Receiving & Inspection', 'Asset Register',
  'Sales Tasks', 'Market Intelligence', 'Knowledge console', 'Documents',
]

describe('Thai navigation labels', () => {
  const labels = [
    ...DOMAINS.flatMap((d) => [d.label, ...d.sub.map((s) => s.label)]),
    ...DOMAIN_GROUPS.map((g) => g.label),
    ...INVENTORY_TABS.map((t) => t.label),
    ...PROCUREMENT_TABS.map((t) => t.label),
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
