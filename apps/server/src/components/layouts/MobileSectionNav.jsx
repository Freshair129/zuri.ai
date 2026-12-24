'use client'

// @req FR-299 — sub-pages that live in the desktop sidebar stay reachable on a
// phone, as the domain's local tabs above the page.
// @spec ADR-125 D1, D4 — no page-wide horizontal scroll: extra tabs fold into
// "เพิ่มเติม". Presentation only; grants and guards are unchanged.
// @tested tests/unit/mobile-shell-render.test.js, tests/e2e/fr299-mobile-shell.spec.js
//
// Not used for Projects & Work, whose module menu is already its own mobile
// navigation (FR-250). Pages that render in-canvas module tabs (FR-170) only get
// the sidebar destinations those tabs do not carry. A redesigned page that draws
// its own phone tab row folds those destinations into it instead.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { domainForPath } from '@/config/domains'
import { COMMERCE_TABS, INVENTORY_TABS, PROCUREMENT_TABS } from '@/lib/module-tabs'

const IN_CANVAS_TABS = { commerce: COMMERCE_TABS, inventory: INVENTORY_TABS, procurement: PROCUREMENT_TABS }
const VISIBLE_TABS = 3
const OWN_TAB_ROW = new Set(['/commerce/orders', '/commerce/pos', '/inventory', '/procurement', '/procurement/purchase-orders', '/procurement/receipts'])

export function sectionNavItems(pathname) {
  const domain = domainForPath(pathname)
  if (domain.key === 'projects' || domain.sub.length < 2) return []
  const covered = new Set((IN_CANVAS_TABS[domain.key] || []).map((tab) => tab.path))
  const seen = new Set()
  return domain.sub.filter((item) => {
    if (covered.has(item.path) || seen.has(item.path)) return false
    seen.add(item.path)
    return true
  })
}

export default function MobileSectionNav() {
  const pathname = usePathname() || ''
  const [expanded, setExpanded] = useState(false)
  useEffect(() => setExpanded(false), [pathname])

  const items = sectionNavItems(pathname)
  if (items.length === 0 || OWN_TAB_ROW.has(pathname)) return null

  const isActive = (item) => pathname === item.path || (!item.exact && pathname.startsWith(`${item.path}/`))
  const fold = items.length > VISIBLE_TABS + 1
  let shown = items
  if (fold && !expanded) {
    shown = items.slice(0, VISIBLE_TABS)
    const active = items.find(isActive)
    if (active && !shown.includes(active)) shown = [...shown.slice(0, VISIBLE_TABS - 1), active]
  }
  const chip = 'flex min-h-[44px] items-center rounded-xl border px-3 text-xs font-semibold'

  return (
    <nav aria-label={`${domainForPath(pathname).label} sections`} className="mb-4 flex flex-wrap gap-1.5 md:hidden">
      {shown.map((item) => {
        const active = isActive(item)
        return (
          <Link
            key={item.path}
            href={item.path}
            aria-current={active ? 'page' : undefined}
            className={`${chip} ${active ? 'border-[var(--brand)] bg-[var(--brand)] text-[#1A1710]' : 'border-[var(--border)] bg-white text-muted'}`}
          >
            {item.label}
          </Link>
        )
      })}
      {fold && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)} className={`${chip} border-[var(--border)] bg-white text-muted`}>
          {expanded ? 'ย่อ' : 'เพิ่มเติม'}
        </button>
      )}
    </nav>
  )
}
