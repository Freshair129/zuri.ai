'use client'

// @req FR-299 — a redesigned phone surface draws one row of local tabs; the rest,
//   including the sidebar-only destinations, fold into "เพิ่มเติม".
// @spec ADR-125 D1, D4 — no floating chips over the tabs and no sideways scroll.
// @tested tests/unit/inventory-phone.test.js, tests/e2e/fr299-mobile-orders.spec.js,
//   tests/e2e/fr299-mobile-inventory.spec.js

import { useState } from 'react'
import Link from 'next/link'
import { sectionNavItems } from '@/components/layouts/MobileSectionNav'

/** `visible` names the tab keys on the row; without it every tab is on the row. */
export default function PhoneTabs({ path, tabs, visible }) {
  const [open, setOpen] = useState(false)
  const shown = visible ? tabs.filter((item) => visible.includes(item.key)) : tabs
  const extra = [...tabs.filter((item) => !shown.includes(item)), ...sectionNavItems(path)]
  const tab = 'flex h-[44px] shrink-0 items-center whitespace-nowrap border-b-[3px] px-1 text-[13px]'
  return (
    <div className="mb-3">
      <nav aria-label="Views" className="flex justify-between border-b border-[var(--border)]">
        {shown.map((item) => {
          const active = item.path === path
          return (
            <Link key={item.key} href={item.path} aria-current={active ? 'page' : undefined} className={`${tab} ${active ? 'border-[var(--brand)] font-extrabold text-[var(--text)]' : 'border-transparent font-semibold text-muted'}`}>
              {item.label}
            </Link>
          )
        })}
        {extra.length > 0 && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`${tab} border-transparent font-semibold text-muted`}>เพิ่มเติม</button>
        )}
      </nav>
      {open && (
        <div className="mt-1.5 flex flex-wrap justify-end gap-1.5">
          {extra.map((item) => <Link key={item.path} href={item.path} className="btn flex min-h-[44px] items-center">{item.label}</Link>)}
        </div>
      )}
    </div>
  )
}
