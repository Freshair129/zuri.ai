'use client'

// @req FR-299 — the project work header and view switch below 768px: board,
//   list, and every other view folded into "มุมมองอื่น" with the plan import.
// @req FR-040, FR-065 — all seven work views and the import action stay
//   reachable.
// @spec ADR-125 D1, D4 — presentation only; an inline panel, not an overlay.
// @tested tests/e2e/fr299-mobile-work.spec.js

import { useState } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronLeft } from 'lucide-react'
import { useScope } from '@/context/ScopeContext'
import { PM_SHARED_ACTIONS, PM_WORK_VIEWS, authorizedProjectFromScope, projectActionPath, projectPath } from '@/modules/project-manager/navigation'

export const PHONE_WORK_SUFFIXES = ['/board', '/all-work']
const SHORT_LABEL = { '/board': 'บอร์ด', '/all-work': 'รายการ' }

export default function PhoneWorkViews({ projectId, pathname }) {
  const [open, setOpen] = useState(false)
  const project = authorizedProjectFromScope(useScope(), projectId)
  const main = PM_WORK_VIEWS.filter((view) => PHONE_WORK_SUFFIXES.includes(view.suffix))
  const others = PM_WORK_VIEWS.filter((view) => !PHONE_WORK_SUFFIXES.includes(view.suffix))
  const seg = 'flex h-[44px] items-center justify-center gap-1.5 rounded-lg text-[13px] font-bold'

  return (
    <div className="mb-3">
      <div className="mb-2 flex items-center gap-1">
        <Link href={projectPath(projectId)} aria-label="กลับไปภาพรวมโปรเจกต์" className="-ml-2 grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl">
          <ChevronLeft size={22} aria-hidden />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[18px] font-extrabold leading-tight">{project?.name || 'โปรเจกต์'}</h1>
          <p className="truncate text-[12px] text-muted">{[project?.code, pathname.endsWith('/board') ? 'การทำงาน' : 'งานทั้งหมด'].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      <nav aria-label="Project work views">
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-mid)] p-1">
          {main.map((view) => {
            const Icon = view.icon
            const active = pathname === projectPath(projectId, view.suffix)
            return (
              <Link key={view.key} href={projectPath(projectId, view.suffix)} aria-current={active ? 'page' : undefined} className={`${seg} ${active ? 'bg-white shadow-sm' : 'text-muted'}`}>
                <Icon size={15} aria-hidden /> {SHORT_LABEL[view.suffix]}
              </Link>
            )
          })}
          <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={`${seg} text-muted`}>
            มุมมองอื่น <ChevronDown size={15} aria-hidden />
          </button>
        </div>
        {open && (
          <ul className="mt-1.5 rounded-xl border border-[var(--border)] bg-white px-3">
            {[...others.map((view) => [projectPath(projectId, view.suffix), view.label]), [projectActionPath(projectId), PM_SHARED_ACTIONS.importPlan.label]].map(([href, text]) => (
              <li key={href} className="border-t border-[var(--border)] first:border-t-0">
                <Link href={href} className="flex min-h-[44px] items-center text-[14px]">{text}</Link>
              </li>
            ))}
          </ul>
        )}
      </nav>
    </div>
  )
}
