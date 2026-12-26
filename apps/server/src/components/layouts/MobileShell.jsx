'use client'

// @req FR-299 — below 768px: one 56px header, a labelled bottom navigation, the
// menu sheet and the Business quick-switch sheet.
// @req FR-105 — the Roadmap control lives in the menu sheet on phones, behind
// the same installation-operator capability as the topbar control (FR-075).
// @req FR-046, FR-095 — sign-out stays available from the shell on phones.
// @spec ADR-125 D1, D2, D3, ADR-048 D2, SEC-020
// @tested tests/unit/mobile-nav.test.js, tests/unit/mobile-shell-render.test.js, tests/e2e/fr299-mobile-shell.spec.js
//
// Everything here is `md:hidden`; at 768px and above the Topbar, DomainBar,
// Sidebar and breadcrumb are the shell, unchanged. No grant or route guard is
// decided here: BusinessShellGuard still does that.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { Bell, Check, ChevronDown, LogOut, Map as MapIcon, Menu, Search } from 'lucide-react'
import BottomSheet from './BottomSheet'
import { DOMAINS, domainForPath } from '@/config/domains'
import { SCOPE_VIEWS } from '@/config/scope-views'
import { composeBottomBar, composeMenu, domainRootPath, switchDestination } from '@/lib/mobile-nav'
import { domainsForBusiness } from '@/modules/identity/viewer-domains'
import { isInstallationOperator } from '@/modules/identity/viewer-authority'
import { performSignOut } from '@/modules/identity/sign-out'
import { PosLockControls } from '@/modules/identity/ui/PosLock'
import { useScope } from '@/context/ScopeContext'
import { useFetch } from '@/modules/project-manager/components/useApi'

const NOTICE_KEY = 'zuri-v2-switch-notice'

const initialOf = (name) => (name || 'Z').trim().charAt(0)

/** The Business the header names: the selected one, else a deep-linked Project's owner. */
function useShellBusiness(scope, pathname) {
  const projectId = pathname.match(/^\/projects\/([^/]+)/)?.[1]
  const project = scope.projects.find((item) => item.id === projectId)
  const business = scope.currentBusiness
    || scope.businesses.find((item) => item.id === project?.businessId)
    || null
  const tenant = scope.tenants.find((item) => item.id === business?.tenantId) || null
  return { business, tenant }
}

export function MobileHeader({ onOpenPalette }) {
  const scope = useScope()
  const pathname = usePathname() || ''
  const viewer = useFetch('/api/viewer')
  const [switcherOpen, setSwitcherOpen] = useState(false)
  const [notice, setNotice] = useState(null)
  const { business, tenant } = useShellBusiness(scope, pathname)

  useEffect(() => setSwitcherOpen(false), [pathname])

  // The guard can unmount the shell while it redirects, so the switch notice is
  // handed over through sessionStorage rather than component state.
  useEffect(() => {
    try {
      const pending = sessionStorage.getItem(NOTICE_KEY)
      if (!pending) return
      sessionStorage.removeItem(NOTICE_KEY)
      setNotice(pending)
    } catch {}
  }, [pathname, business?.id])

  return (
    <>
      <header className="nav-glass flex h-[56px] shrink-0 items-center gap-1 pl-2 pr-1 text-white md:hidden">
        <button
          type="button"
          onClick={() => setSwitcherOpen(true)}
          aria-haspopup="dialog"
          aria-label={`เปลี่ยนธุรกิจ — ${business?.name || 'ยังไม่ได้เลือก'}`}
          className="flex h-[44px] min-w-0 flex-1 items-center gap-2 rounded-xl bg-white/10 pl-1.5 pr-2 text-left"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--brand)] font-extrabold text-[#1A1710]" aria-hidden>
            {initialOf(business?.name)}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-bold">{business?.name || 'เลือกธุรกิจ'}</span>
          <ChevronDown size={16} aria-hidden className="shrink-0 opacity-70" />
        </button>
        {/* @req FR-301 */}
        <PosLockControls compact />
        <button type="button" onClick={onOpenPalette} aria-label="ค้นหา" className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl">
          <Search size={20} aria-hidden />
        </button>
        <Link href="/notifications" aria-label="การแจ้งเตือน" className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl">
          <Bell size={20} aria-hidden />
        </Link>
      </header>
      {notice && (
        <div role="status" className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--warning-bg)] pl-4 pr-1 text-xs text-[var(--text)] md:hidden">
          <span className="min-w-0 flex-1 py-2">{notice}</span>
          <button type="button" className="h-[44px] shrink-0 px-3 font-bold" onClick={() => setNotice(null)}>ปิด</button>
        </div>
      )}
      {switcherOpen && (
        <BusinessSwitchSheet business={business} tenant={tenant} viewer={viewer.data} onClose={() => setSwitcherOpen(false)} />
      )}
    </>
  )
}

function BusinessSwitchSheet({ business, tenant, viewer, onClose }) {
  const scope = useScope()
  const pathname = usePathname() || ''
  const router = useRouter()
  const visible = Array.isArray(viewer?.visibleBusinessIds) ? viewer.visibleBusinessIds : []
  const owned = Array.isArray(viewer?.ownedBusinessIds) ? viewer.ownedBusinessIds : []
  const choices = scope.businesses.filter((item) => item.tenantId === business?.tenantId && visible.includes(item.id))
  const portfolio = scope.portfolios.find((item) => item.id === tenant?.portfolioId) || scope.currentPortfolio

  const switchTo = (target) => {
    onClose()
    if (target.id === business?.id) return
    const destination = switchDestination({
      pathname,
      grantedKeys: domainsForBusiness(viewer, target.id),
      business: target,
    })
    if (destination.denied) {
      try {
        sessionStorage.setItem(NOTICE_KEY, `หน้าที่เปิดอยู่ไม่มีให้ใช้ใน ${target.name} จึงพามาที่ภาพรวมธุรกิจ`)
      } catch {}
    }
    scope.select({ businessId: target.id })
    if (destination.path !== pathname) router.push(destination.path)
  }

  return (
    <BottomSheet title="เปลี่ยนธุรกิจ" onClose={onClose}>
      <p className="mb-2 text-xs text-muted">{[portfolio?.name, tenant?.name].filter(Boolean).join(' › ')}</p>
      <ul className="divide-y divide-[var(--border)]">
        {choices.map((item) => {
          const current = item.id === business?.id
          const role = owned.includes(item.id) ? 'เจ้าของ' : 'สมาชิก'
          return (
            <li key={item.id}>
              <button type="button" onClick={() => switchTo(item)} aria-current={current || undefined} className="flex min-h-[52px] w-full items-center gap-3 py-1.5 text-left">
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg font-extrabold ${current ? 'bg-[var(--brand)] text-[#1A1710]' : 'bg-[var(--surface-mid)] text-muted'}`} aria-hidden>
                  {initialOf(item.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold text-[var(--text)]">{item.name}</span>
                  <span className="block text-xs text-muted">{current ? `${role} · กำลังใช้งาน` : role}</span>
                </span>
                {current && <Check size={18} aria-hidden className="shrink-0 text-[var(--brand-dark)]" />}
              </button>
            </li>
          )
        })}
      </ul>
      <Link href="/businesses" onClick={onClose} className="btn mt-3 flex w-full items-center justify-center">
        ดูทุกองค์กรและธุรกิจ
      </Link>
      <p className="mt-2 text-xs text-muted">สลับแล้วยังอยู่หน้าเดิม ถ้าธุรกิจนั้นเปิดโดเมนนี้และคุณมีสิทธิ์</p>
    </BottomSheet>
  )
}

export function MobileBottomNav({ onOpenPalette }) {
  const scope = useScope()
  const pathname = usePathname() || ''
  const viewer = useFetch('/api/viewer')
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => setMenuOpen(false), [pathname])

  const business = scope.shell.activeBusiness
  // Until the viewer lands the bar holds only the two slots everyone has, so it
  // never offers a domain the guard would then refuse.
  const granted = viewer.data ? domainsForBusiness(viewer.data, scope.selection?.businessId) : []
  const items = composeBottomBar(granted, business)
  // `/profile` and `/notifications` belong to no bar slot, and `domainForPath`
  // answers `projects` for any path it does not know.
  const activeDomain = domainForPath(pathname).key
  const activeKey = pathname !== '/profile' && pathname !== '/notifications' && items.some((item) => item.key === activeDomain)
    ? activeDomain
    : 'menu'

  return (
    <>
      <nav aria-label="แถบล่าง" className="grid shrink-0 auto-cols-fr grid-flow-col border-t border-[var(--border)] bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {items.map((item) => {
          const active = item.key === activeKey
          const Icon = item.key === 'menu' ? Menu : DOMAINS.find((domain) => domain.key === item.key).icon
          const content = (
            <>
              <span className={`grid h-[30px] w-[54px] place-items-center rounded-full ${active ? 'bg-[var(--brand-tint)] text-[var(--brand-dark)]' : ''}`}>
                <Icon size={20} aria-hidden />
              </span>
              <span className="max-w-full truncate text-[11.5px] leading-4">{item.label}</span>
            </>
          )
          const cls = `flex h-[64px] min-w-0 flex-col items-center justify-center gap-0.5 ${active ? 'font-extrabold text-[var(--text)]' : 'font-semibold text-muted'}`
          return item.path ? (
            <Link key={item.key} href={item.path} aria-current={active ? 'page' : undefined} className={cls}>{content}</Link>
          ) : (
            <button key={item.key} type="button" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} className={cls}>{content}</button>
          )
        })}
      </nav>
      {menuOpen && (
        <MenuSheet
          sections={composeMenu(granted, business)}
          viewer={viewer.data}
          onClose={() => setMenuOpen(false)}
          onOpenPalette={onOpenPalette}
        />
      )}
    </>
  )
}

export function MenuSheet({ sections, viewer, onClose, onOpenPalette }) {
  return (
    <BottomSheet title="เมนู" onClose={onClose}>
      <button
        type="button"
        onClick={() => { onClose(); onOpenPalette() }}
        className="flex h-[48px] w-full items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-left text-base text-muted"
      >
        <Search size={18} aria-hidden /> ค้นหาเมนูหรือหน้า
      </button>
      {!viewer && <p role="status" className="mt-3 text-xs text-muted">กำลังโหลดเมนู…</p>}
      <nav aria-label="โดเมนทั้งหมด">
        {sections.map((section) => (
          <div key={section.key} role="group" aria-label={section.label}>
            <p className="mb-1 mt-3 text-xs font-extrabold text-muted">{section.label}</p>
            <div className="grid grid-cols-4 gap-1">
              {section.domains.map((domain) => {
                const Icon = domain.icon
                const tile = (
                  <>
                    <span className={`grid h-[42px] w-[42px] place-items-center rounded-[13px] ${domain.soon ? 'bg-[var(--surface-mid)]' : 'bg-[var(--brand-surface)] text-[var(--brand-dark)]'}`}>
                      <Icon size={20} aria-hidden />
                    </span>
                    <span className="max-w-full break-words">{domain.label}</span>
                    {domain.soon && <span className="text-[10px]">เร็ว ๆ นี้</span>}
                  </>
                )
                const cls = 'flex min-h-[78px] min-w-0 flex-col items-center gap-1 rounded-xl px-px py-1.5 text-center text-[11.5px] font-semibold leading-tight'
                return domain.soon ? (
                  <span key={domain.key} aria-disabled="true" className={`${cls} text-[#9CA3AF]`}>{tile}</span>
                ) : (
                  <Link key={domain.key} href={domainRootPath(domain)} onClick={onClose} className={`${cls} text-[var(--text)]`}>{tile}</Link>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      <ShellAccount viewer={viewer} onClose={onClose} />
    </BottomSheet>
  )
}

// @req FR-300 — the same lens, Roadmap, language, profile and sign-out controls
// close the tablet POS drawer.
export function ShellAccount({ viewer, onClose }) {
  const scope = useScope()
  const router = useRouter()
  const [signingOut, setSigningOut] = useState(false)
  const isOwner = viewer?.ownedBusinessIds?.includes(scope.selection?.businessId)
  const name = viewer?.principal?.displayName || 'โปรไฟล์ของฉัน'

  // @req FR-046, FR-095 — the redirect always happens; a failed revoke is
  // surfaced, not swallowed (same contract as the Topbar control).
  const handleSignOut = async () => {
    setSigningOut(true)
    try {
      const { path, warning } = await performSignOut()
      if (warning) window.alert(warning)
      router.replace(path)
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
        <div className="flex items-center rounded-xl border border-[var(--border)] p-0.5" role="group" aria-label="Scope view">
          {Object.values(SCOPE_VIEWS).map((view) => {
            const Icon = view.icon
            const active = view.key === scope.viewMode
            return (
              <button
                key={view.key}
                type="button"
                onClick={() => scope.setViewMode(view.key)}
                aria-pressed={active}
                className={`flex h-[44px] min-w-[56px] items-center justify-center gap-1 rounded-lg px-3 text-xs font-bold ${active ? 'bg-[var(--brand)] text-[#1A1710]' : 'text-muted'}`}
              >
                <Icon size={14} aria-hidden /> {view.label}
              </button>
            )
          })}
        </div>
        {isInstallationOperator(viewer) && (
          <Link href="/control/roadmap" onClick={onClose} aria-label="Open the programme roadmap" className="btn flex items-center gap-1.5">
            <MapIcon size={14} aria-hidden /> Roadmap
          </Link>
        )}
        <span className="ml-auto text-xs font-bold tracking-wider">
          <span style={{ color: 'var(--brand-dark)' }}>TH</span>
          <span className="opacity-30"> | </span>
          <span className="opacity-50">EN</span>
        </span>
      </div>

      <div className="mt-3 flex items-center gap-3 border-t border-[var(--border)] pt-3">
        <Link href="/profile" onClick={onClose} aria-label="My profile" className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--brand-tint)] font-extrabold text-[var(--brand-dark)]" aria-hidden>
            {initialOf(name)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-[var(--text)]">{name}</span>
            <span className="block text-xs text-muted">{isOwner ? 'เจ้าของ' : 'สมาชิก'} · โปรไฟล์ของฉัน</span>
          </span>
        </Link>
        <button type="button" onClick={handleSignOut} disabled={signingOut} className="btn flex shrink-0 items-center gap-1.5">
          <LogOut size={14} aria-hidden /> ออกจากระบบ
        </button>
      </div>
    </>
  )
}
