'use client'

// @req FR-300 — the chrome of the point of sale from 768px to 1279px: one
// compact header, a narrow icon rail and a menu drawer that keeps everything the
// desktop chrome offers at that width.
// @spec ADR-125 D2, D8 — presentation only. The rail is the D2 projection of the
// grants; the drawer renders the domain bar and section menu themselves.
// @tested tests/e2e/fr300-tablet-pos.spec.js

import { createContext } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Bell, Menu, Search } from 'lucide-react'
import BottomSheet from './BottomSheet'
import DomainBar from './DomainBar'
import Sidebar from './Sidebar'
import { ShellAccount } from './MobileShell'
import { DOMAINS, domainForPath, groupForDomainKey } from '@/config/domains'
import { composeBottomBar } from '@/lib/mobile-nav'
import { domainsForBusiness } from '@/modules/identity/viewer-domains'
import { PosLockControls } from '@/modules/identity/ui/PosLock'
import { useScope } from '@/context/ScopeContext'
import { useFetch } from '@/modules/project-manager/components/useApi'

/** The header element the page puts its own controls into. */
export const TabletHeaderSlot = createContext(null)

const iconButton = 'grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl'

export function TabletHeader({ slotRef, onOpenMenu }) {
  const scope = useScope()
  const domain = domainForPath(usePathname() || '')
  return (
    <header className="nav-glass flex h-[56px] shrink-0 items-center gap-2 px-2.5 text-white">
      <button type="button" className={iconButton} aria-label="เปิดเมนู" aria-haspopup="dialog" onClick={onOpenMenu}>
        <Menu size={22} aria-hidden />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-extrabold leading-tight">{scope.shell.activeBusiness?.name || 'เลือกธุรกิจ'}</p>
        <p className="truncate text-[11px] text-white/60">{groupForDomainKey(domain.key)?.label ?? domain.label} · POS</p>
      </div>
      <div ref={slotRef} className="flex min-w-0 items-center gap-2" />
      {/* @req FR-301 */}
      <PosLockControls />
      <Link href="/notifications" aria-label="การแจ้งเตือน" className={iconButton}>
        <Bell size={20} aria-hidden />
      </Link>
    </header>
  )
}

export function TabletRail({ onOpenMenu }) {
  const scope = useScope()
  const viewer = useFetch('/api/viewer')
  const activeKey = domainForPath(usePathname() || '').key
  // Until the viewer lands the rail holds only the two slots everyone has.
  const granted = viewer.data ? domainsForBusiness(viewer.data, scope.selection?.businessId) : []
  return (
    <nav aria-label="เมนูด่วน" className="nav-glass flex w-[64px] shrink-0 flex-col items-center gap-1.5 overflow-y-auto pt-2">
      {composeBottomBar(granted, scope.shell.activeBusiness).map((item) => {
        const active = item.key === activeKey
        const Icon = item.key === 'menu' ? Menu : DOMAINS.find((domain) => domain.key === item.key).icon
        const cls = `flex h-[56px] w-[56px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-bold ${active ? 'bg-[var(--brand)] text-[#1A1710]' : 'text-white/60'}`
        const content = <><Icon size={20} aria-hidden /><span className="max-w-full truncate">{item.label}</span></>
        return item.path
          ? <Link key={item.key} href={item.path} aria-current={active ? 'page' : undefined} className={cls}>{content}</Link>
          : <button key={item.key} type="button" aria-haspopup="dialog" className={cls} onClick={onOpenMenu}>{content}</button>
      })}
    </nav>
  )
}

export function TabletDrawer({ onClose, onOpenPalette }) {
  const scope = useScope()
  const viewer = useFetch('/api/viewer')
  const { currentPortfolio, currentTenant, currentBusiness } = scope
  // A link inside the reused navigation also closes the drawer, including the
  // one that points at this page.
  const closeOnLink = (event) => { if (event.target.closest('a[href]')) onClose() }
  return (
    <BottomSheet title="เมนู" placement="left" onClose={onClose}>
      {/* The reused desktop controls are shorter than a finger needs. */}
      <div className="grid gap-3 [&_a]:min-h-[44px]">
        <button type="button" onClick={() => { onClose(); onOpenPalette() }} className="flex h-[48px] w-full items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-left text-base text-muted">
          <Search size={18} aria-hidden /> ค้นหาเมนูหรือหน้า
        </button>
        <div className="rounded-xl border border-[var(--border)] px-3 py-1">
          <p className="truncate pt-1 text-xs text-muted">{currentPortfolio?.name}</p>
          <Link href="/businesses" onClick={onClose} aria-label="เลือกธุรกิจจากองค์กร" className="flex min-h-[44px] items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="block truncate text-xs text-muted">{currentTenant?.name}</span>
              <span className="block truncate text-sm font-bold">{currentBusiness?.name || 'เลือกธุรกิจ'}</span>
            </span>
            <span className="shrink-0 text-xs font-bold text-[var(--brand-dark)]">เปลี่ยน</span>
          </Link>
        </div>
        <div className="nav-glass rounded-xl" onClick={closeOnLink}>
          <DomainBar vertical />
        </div>
        <div className="flex overflow-hidden rounded-xl [&>aside]:w-full [&>aside]:shadow-none" onClick={closeOnLink}>
          <Sidebar />
        </div>
      </div>
      <div className="[&_.btn]:min-h-[44px]">
        <ShellAccount viewer={viewer.data} onClose={onClose} />
      </div>
    </BottomSheet>
  )
}
