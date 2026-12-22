// @req FR-299 — the menu sheet carries the desktop chrome's controls, and the
// local tabs carry the sidebar's sub-pages.
// @req FR-105 — the Roadmap control stays operator-only in the sheet (FR-075).
// @spec ADR-125 D1, D2
// @tested tests/unit/mobile-shell-render.test.js
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { MenuSheet } from '@/components/layouts/MobileShell'
import { sectionNavItems } from '@/components/layouts/MobileSectionNav'
import { DOMAINS } from '@/config/domains'
import { composeMenu } from '@/lib/mobile-nav'
import { COMMERCE_TABS, INVENTORY_TABS, PROCUREMENT_TABS } from '@/lib/module-tabs'
import { ScopeProvider } from '@/context/ScopeContext'
import { sampleInventory } from '../factories/scope-context'
import { makeOperatorViewer, makeViewer } from '../factories/viewer'

globalThis.React = React

vi.mock('next/link', async () => {
  const { createElement } = await import('react')
  return {
    default: ({ href, children, ...rest }) => createElement('a', { href, ...rest }, children),
  }
})
vi.mock('next/navigation', () => ({
  usePathname: () => '/overview',
  useRouter: () => ({ push() {}, replace() {} }),
}))
vi.mock('@/context/ScopeContext', async () => {
  const { createScopeContextDouble } = await import('../factories/scope-context')
  return createScopeContextDouble()
})

const sheet = (viewer) => renderToStaticMarkup(createElement(
  ScopeProvider,
  { inventory: sampleInventory(), selection: { businessId: 'biz-1' } },
  createElement(MenuSheet, {
    sections: composeMenu(DOMAINS.map((d) => d.key), { id: 'biz-1' }),
    viewer,
    onClose: () => {},
    onOpenPalette: () => {},
  }),
))

describe('mobile menu sheet', () => {
  it('holds profile, sign-out, the ERP/PM lens and the language marker', () => {
    const html = sheet(makeViewer())
    expect(html).toContain('href="/profile"')
    expect(html).toContain('ออกจากระบบ')
    expect(html).toContain('aria-label="Scope view"')
    expect(html).toContain('>TH<')
    expect(html).toContain('Test Principal')
  })

  it('shows Roadmap to the installation operator only', () => {
    expect(sheet(makeViewer())).not.toContain('/control/roadmap')
    expect(sheet(makeOperatorViewer())).toContain('href="/control/roadmap"')
  })
})

describe('mobile section tabs', () => {
  it('keeps every sidebar sub-page reachable, in-canvas tabs included', () => {
    const inCanvas = { commerce: COMMERCE_TABS, inventory: INVENTORY_TABS, procurement: PROCUREMENT_TABS }
    for (const domain of DOMAINS.filter((d) => !d.soon && d.key !== 'projects' && d.sub.length > 1)) {
      const reachable = new Set([
        ...sectionNavItems(domain.sub[0].path).map((item) => item.path),
        ...(inCanvas[domain.key] || []).map((tab) => tab.path),
      ])
      for (const item of domain.sub) expect(reachable, `${domain.key} ${item.path}`).toContain(item.path)
    }
  })

  it('leaves Projects & Work to its own module menu (FR-250)', () => {
    expect(sectionNavItems('/projects')).toEqual([])
    expect(sectionNavItems('/work')).toEqual([])
  })
})
