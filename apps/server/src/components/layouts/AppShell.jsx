'use client'

// @req FR-250 — Projects & Work composes module-local Business navigation and
// a compact mobile module menu inside the existing guarded shell.
// @req FR-299 — below 768px the same guarded shell presents one header, the
// bottom navigation and local tabs instead of the desktop chrome.
// @req FR-300 — on /commerce/pos from 768px to 1279px a compact header, rail and
// drawer replace the desktop chrome. The page itself keeps its place in the
// tree, so a width change never remounts a sale.
// @req FR-301 — the screen lock overlays the shell without unmounting the page.
// The chrome remounts when the person at the counter changes; the page does not.
// @spec ADR-096, ADR-125 (D8), ADR-127, SDD-019, SDD-115
// @tested tests/e2e/fr250-navigation.spec.js, tests/e2e/navigation-reachability.spec.js, tests/e2e/fr299-mobile-shell.spec.js, tests/e2e/fr300-tablet-pos.spec.js

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import Sidebar from './Sidebar'
import Topbar from './Topbar'
import DomainBar from './DomainBar'
import Breadcrumb from './Breadcrumb'
import CommandPalette from './CommandPalette'
import { MobileBottomNav, MobileHeader } from './MobileShell'
import MobileSectionNav from './MobileSectionNav'
import { TabletDrawer, TabletHeader, TabletHeaderSlot, TabletRail } from './TabletShell'
import { useIsTablet } from '@/lib/use-is-phone'
import ProjectManagerBusinessNav from '@/modules/project-manager/components/ProjectManagerBusinessNav'
import { domainForPath } from '@/config/domains'
import { PosLockProvider, usePosLock } from '@/modules/identity/ui/PosLock'

export default function AppShell({ children }) {
  return (
    <PosLockProvider>
      <ShellLayout>{children}</ShellLayout>
    </PosLockProvider>
  )
}

function ShellLayout({ children }) {
  const sessionKey = usePosLock()?.epoch ?? 0
  const [paletteOpen, setPaletteOpen] = useState(false)
  const pathname = usePathname()
  const isProjectsPath = domainForPath(pathname || '').key === 'projects'
  const isTablet = useIsTablet()
  const tabletPos = isTablet && pathname === '/commerce/pos'
  const [headerSlot, setHeaderSlot] = useState(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  useEffect(() => setDrawerOpen(false), [pathname, tabletPos])

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        // The palette opens over the page, not behind the tablet drawer (FR-300).
        setDrawerOpen(false)
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <TabletHeaderSlot.Provider value={headerSlot}>
    <div className={`flex flex-col ${tabletPos ? 'h-[100dvh]' : 'h-screen max-md:h-[100dvh]'}`}>
      {/* Row 1 — workspace/scope bar, full width, topmost layer (carries the viewed domain icon). */}
      {!tabletPos && <Topbar key={`Topbar-${sessionKey}`} onOpenPalette={() => setPaletteOpen(true)} />}
      {/* Row 2 — domain bar, full width horizontal, no longer split by the sidebar. */}
      {!tabletPos && <DomainBar key={`DomainBar-${sessionKey}`} />}
      {tabletPos && <TabletHeader key={`TabletHeader-${sessionKey}`} slotRef={setHeaderSlot} onOpenMenu={() => setDrawerOpen(true)} />}
      {/* Below 768px these two rows give way to one header (ADR-125 D1). */}
      <MobileHeader key={`MobileHeader-${sessionKey}`} onOpenPalette={() => setPaletteOpen(true)} />
      {/* Row 3 — sidebar (in-flow) + content. Expanding the rail pushes content, never overlays it. */}
      <div className={`flex min-h-0 flex-1 ${isProjectsPath ? 'max-md:flex-col' : ''}`}>
        {tabletPos && <TabletRail key={`TabletRail-${sessionKey}`} onOpenMenu={() => setDrawerOpen(true)} />}
        {!tabletPos && <Sidebar key={`Sidebar-${sessionKey}`} />}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* "You are here" strip — scope › domain › page. */}
          {!tabletPos && (
            <div className="flex h-9 shrink-0 items-center border-b border-[var(--border)] bg-[var(--surface)] px-6 max-md:hidden">
              <Breadcrumb />
            </div>
          )}
          <main className={`flex-1 overflow-y-auto ${tabletPos ? 'min-h-0 p-0' : 'p-6 max-md:p-4'}`}>
            <MobileSectionNav />
            <ProjectManagerBusinessNav />
            {children}
          </main>
          {/* The two badges that used to sit here — a green "● local" dot and
              "SQLite · offline-first" — were literals with nothing behind them.
              On the production deployment they told every operator the console
              was on a local offline store while it was serving Supabase
              Postgres; `requireProductionDatabaseUrl` in src/lib/db.js throws
              unless a Postgres URL is configured in production, so the claim
              was not merely stale but impossible to be true there.

              Nothing accurate replaced them on purpose. `GET /api/health`
              deliberately reports states and counts with **no provider name**
              (SEC-009), because which datastore backs an installation is not a
              fact to hand every visitor. A truthful badge here would disclose
              in the page footer exactly what that route is careful to withhold.
              An operator who needs the runtime picture has the health probe and
              the platform surfaces; a footer is not where that belongs. */}
          {!tabletPos && (
            <footer className="flex h-7 items-center gap-3 border-t border-[var(--border)] bg-white px-3 text-[10px] text-[#7B8490] max-md:hidden">
              <span className="ml-auto">zuri-ai</span>
            </footer>
          )}
        </div>
      </div>
      <MobileBottomNav onOpenPalette={() => setPaletteOpen(true)} />
      <CommandPalette key={`CommandPalette-${sessionKey}`} open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      {tabletPos && drawerOpen && <TabletDrawer onClose={() => setDrawerOpen(false)} onOpenPalette={() => setPaletteOpen(true)} />}
    </div>
    </TabletHeaderSlot.Provider>
  )
}
