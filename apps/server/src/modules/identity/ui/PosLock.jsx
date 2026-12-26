'use client'

// @req FR-301 — the shell's screen lock: idle timer with a 10 second warning,
// heartbeat on real input, the manual lock button and the lock overlay. Only the
// counter page stays mounted under it, so a pending cart survives; every other
// page is unmounted, and a tab that sees another person reloads.
// @spec SDD-115, ADR-127
// @tested tests/e2e/fr301-pos-screen-lock.spec.js

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Lock, UserRound } from 'lucide-react'
import { COUNTER_WARNING_SECONDS } from '@/modules/identity/counter-lock'
import { POS_ARMED_EVENT, SESSION_CHANGED_EVENT } from '@/lib/pos-lock-client'
import PosLockScreen from './PosLockScreen'

const HEARTBEAT_EVERY_MS = 5000
const HOLD_RESULT_MS = 30000
// Shared between tabs of one browser: an idle second tab must not lock a busy one.
const INPUT_KEY = 'zuri-pos-last-input'
const COUNTER_PAGE = '/commerce/pos'
// Writing it tells the other tabs of this browser to read the lock state now.
const CHANGED_KEY = 'zuri-pos-lock-changed'

const PosLockContext = createContext(null)
export const usePosLock = () => useContext(PosLockContext)

const lastInput = () => { try { return Number(localStorage.getItem(INPUT_KEY)) || 0 } catch { return 0 } }
const markInput = () => { try { localStorage.setItem(INPUT_KEY, String(Date.now())) } catch {} }
const tellOtherTabs = () => { try { localStorage.setItem(CHANGED_KEY, String(Date.now())) } catch {} }

export function PosLockProvider({ children }) {
  const pathname = usePathname()
  const [status, setStatus] = useState(null)
  const [held, setHeld] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(null)
  const [epoch, setEpoch] = useState(0)
  // A status read from before the lock landed must never uncover the screen.
  const [locking, setLocking] = useState(false)
  const lockCount = useRef(0)
  const person = useRef(null)
  const current = useRef({})
  const lastBeat = useRef(0)
  const holdTimer = useRef(null)
  const content = useRef(null)
  current.current = { status, held }

  const announce = useCallback(() => {
    setEpoch((value) => value + 1)
    window.dispatchEvent(new Event(SESSION_CHANGED_EVENT))
  }, [])

  const refresh = useCallback(async () => {
    const asked = lockCount.current
    try {
      const response = await fetch('/api/auth/pos-lock/status', { cache: 'no-store' })
      if (response.status === 401 && current.current.status?.armed) return window.location.assign('/login')
      if (!response.ok) return
      const next = await response.json()
      if (asked !== lockCount.current) return
      // Remembered from the first read, armed or not. Somebody else signed in
      // elsewhere: nothing on this page may stay on screen.
      const id = next.user?.personId ?? null
      if (id && person.current && id !== person.current) return window.location.reload()
      person.current = id ?? person.current
      if (next.armed && !current.current.status?.armed) markInput()
      setStatus(next)
    } catch {}
  }, [])

  useEffect(() => { refresh() }, [pathname, refresh])

  useEffect(() => {
    const original = window.fetch
    const watched = async (...args) => {
      const response = await original(...args)
      if (response.status === 423) refresh()
      return response
    }
    window.fetch = watched
    const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
    const onStorage = (event) => { if (event.key === CHANGED_KEY) refresh() }
    window.addEventListener('storage', onStorage)
    window.addEventListener(POS_ARMED_EVENT, refresh)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      if (window.fetch === watched) window.fetch = original
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(POS_ARMED_EVENT, refresh)
      document.removeEventListener('visibilitychange', onVisible)
      clearTimeout(holdTimer.current)
    }
  }, [refresh])

  const coverNow = () => setStatus((value) => (value?.armed ? { ...value, locked: true } : value))

  const lockNow = useCallback(async () => {
    setSecondsLeft(null)
    lockCount.current += 1
    setLocking(true)
    coverNow()
    try { await fetch('/api/auth/pos-lock/lock', { method: 'POST' }) } catch {}
    lockCount.current += 1
    setLocking(false)
    tellOtherTabs()
    refresh()
  }, [refresh])

  const armed = Boolean(status?.armed)
  const locked = Boolean(status?.locked)
  const covered = locked && !held

  useEffect(() => {
    if (!armed || locked || held) { setSecondsLeft(null); return undefined }
    const onInput = () => {
      markInput()
      setSecondsLeft(null)
      if (Date.now() - lastBeat.current < HEARTBEAT_EVERY_MS) return
      lastBeat.current = Date.now()
      fetch('/api/auth/pos-lock/heartbeat', { method: 'POST' }).catch(() => {})
    }
    const events = ['pointerdown', 'keydown']
    events.forEach((name) => window.addEventListener(name, onInput, true))
    const timer = setInterval(() => {
      const left = current.current.status.idleSeconds - (Date.now() - lastInput()) / 1000
      if (left <= 0) lockNow()
      else setSecondsLeft(left <= COUNTER_WARNING_SECONDS ? Math.ceil(left) : null)
    }, 500)
    return () => {
      events.forEach((name) => window.removeEventListener(name, onInput, true))
      clearInterval(timer)
    }
  }, [armed, locked, held, lockNow])

  useEffect(() => { if (content.current) content.current.inert = covered }, [covered])

  const holdForResult = useCallback(() => {
    setHeld(true)
    clearTimeout(holdTimer.current)
    holdTimer.current = setTimeout(() => { setHeld(false); refresh() }, HOLD_RESULT_MS)
    refresh()
  }, [refresh])

  const releaseHold = useCallback(() => {
    if (!current.current.held) return
    clearTimeout(holdTimer.current)
    setHeld(false)
    coverNow()
    refresh()
  }, [refresh])

  // The hold exists to show the change on the counter page. Off that page there
  // is nothing to show, and the lock screen must cover at once.
  useEffect(() => { if (pathname !== COUNTER_PAGE) releaseHold() }, [pathname, releaseHold])

  const onUnlocked = useCallback(() => {
    markInput()
    tellOtherTabs()
    // A status read still in flight describes the previous person.
    lockCount.current += 1
    lastBeat.current = 0
    setStatus((value) => (value ? { ...value, locked: false } : value))
    // Any other page still shows what the previous person could see.
    if (window.location.pathname !== COUNTER_PAGE) return window.location.assign(COUNTER_PAGE)
    person.current = null
    announce()
    refresh()
  }, [announce, refresh])

  const value = { armed, user: status?.user ?? null, epoch, lockNow, holdForResult, releaseHold }

  return (
    <PosLockContext.Provider value={value}>
      <div ref={content} className="contents">{locked && pathname !== COUNTER_PAGE ? null : children}</div>
      {secondsLeft != null && !covered && (
        <div role="alert" className="fixed bottom-20 left-1/2 z-[90] flex -translate-x-1/2 items-center gap-4 whitespace-nowrap rounded-2xl bg-[#1F2937] px-4 py-3 text-sm font-bold text-white shadow-lg">
          จะล็อกจอใน {secondsLeft} วินาที
          <button type="button" className="min-h-[44px] rounded-xl bg-[var(--brand)] px-4 text-[#1A1710]">ใช้งานต่อ</button>
        </div>
      )}
      {covered && <PosLockScreen waiting={locking} onUnlocked={onUnlocked} />}
    </PosLockContext.Provider>
  )
}

/** Who is using the counter, and the lock button. Renders nothing off a counter. */
export function PosLockControls({ compact = false }) {
  const lock = usePosLock()
  if (!lock?.armed) return null
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {!compact && lock.user?.displayName && (
        <span data-testid="pos-lock-user" className="flex h-[44px] min-w-0 items-center gap-1.5 rounded-full border border-white/25 px-3 text-xs font-bold">
          <UserRound size={14} aria-hidden /> <span className="max-w-32 truncate">{lock.user.displayName}</span>
        </span>
      )}
      <button type="button" onClick={lock.lockNow} aria-label="ล็อกจอ" className="flex h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--brand)] px-3 text-xs font-extrabold text-[#1A1710]">
        <Lock size={16} aria-hidden /> {!compact && <span>ล็อกจอ</span>}
      </button>
    </div>
  )
}
