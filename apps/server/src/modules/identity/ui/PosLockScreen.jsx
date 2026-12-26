'use client'

// @req FR-301 — the lock screen: staff by name, then that person's own PIN.
// Password sign-in is always available.
// @spec SDD-115, ADR-127; approved mockup docs/architecture/pos-screen-lock/approved-mockup-20261225.html
// @tested tests/e2e/fr301-pos-screen-lock.spec.js

import { useCallback, useEffect, useRef, useState } from 'react'
import { Delete, Lock } from 'lucide-react'
import { readStoredCart } from '@/lib/pos-lock-client'

const tile = 'rounded-2xl bg-[#2E3A4E] font-extrabold text-white transition hover:brightness-125 disabled:opacity-40'
const toLogin = () => window.location.assign('/login')

function message(status, data) {
  if (data.error === 'PIN_INVALID') {
    return data.attemptsLeft === 0
      ? 'PIN ไม่ถูกต้อง — ต้องเข้าสู่ระบบด้วยรหัสผ่าน'
      : data.attemptsLeft > 0 ? `PIN ไม่ถูกต้อง — เหลืออีก ${data.attemptsLeft} ครั้ง` : 'PIN ไม่ถูกต้อง'
  }
  if (status === 429) return 'ใส่ PIN ผิดครบแล้ว — ต้องเข้าสู่ระบบด้วยรหัสผ่าน'
  if (data.error === 'PIN_UNAVAILABLE') return 'ยังใช้ PIN ไม่ได้ — เข้าสู่ระบบด้วยรหัสผ่าน'
  return 'ปลดล็อกไม่สำเร็จ ลองอีกครั้ง'
}

export default function PosLockScreen({ onUnlocked, waiting = false }) {
  const [status, setStatus] = useState(null)
  const [person, setPerson] = useState(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const done = useRef(onUnlocked)
  done.current = onUnlocked

  // Reading the status is not activity; polling it notices another tab's unlock.
  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/auth/pos-lock/status', { cache: 'no-store' })
      if (response.status === 401) return toLogin()
      if (!response.ok) return
      const next = await response.json()
      if (!next.locked) return done.current()
      setStatus(next)
    } catch {}
  }, [])
  useEffect(() => {
    // Until the lock request lands the server still says "not locked".
    if (waiting) return undefined
    load()
    const timer = setInterval(load, 5000)
    return () => clearInterval(timer)
  }, [load, waiting])

  const type = useCallback((digit) => { setError(''); setPin((value) => (value.length < 6 ? value + digit : value)) }, [])
  const erase = () => setPin((value) => value.slice(0, -1))
  const back = () => { setPerson(null); setPin(''); setError('') }

  async function unlock() {
    if (busy || pin.length < 4) return
    setBusy(true)
    try {
      const response = await fetch('/api/auth/pos-lock/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ personId: person.personId, pin }),
      })
      const data = await response.json().catch(() => ({}))
      if (response.ok) return done.current()
      if (response.status === 401 && data.error === 'AUTH_REQUIRED') return toLogin()
      if (data.error === 'POS_NOT_LOCKED') return done.current()
      setPin('')
      setError(message(response.status, data))
      load()
    } catch {
      setError('เชื่อมต่อไม่ได้ ลองอีกครั้ง')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!person) return undefined
    const onKey = (event) => {
      if (/^\d$/.test(event.key)) type(event.key)
      else if (event.key === 'Backspace') erase()
      else if (event.key === 'Enter' && event.target.tagName !== 'BUTTON') unlock()
      else if (event.key === 'Escape') back()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function passwordSignIn() {
    try { await fetch('/api/auth/logout', { method: 'POST' }) } catch {}
    toLogin()
  }

  const cart = status?.businessId ? readStoredCart(status.businessId) : null
  const selected = person && (status?.staff?.find((entry) => entry.personId === person.personId) ?? person)

  return (
    <div role="dialog" aria-modal="true" aria-label="จอล็อก" className="fixed inset-0 z-[100] overflow-y-auto bg-[#222B3A] text-white">
      <div className="flex min-h-full flex-col items-center justify-center gap-4 p-4 text-center">
        {!selected ? (
          <>
            <Lock size={34} aria-hidden />
            <h1 className="text-2xl font-extrabold">จอล็อกอยู่</h1>
            <p className="text-sm text-white/60">{status?.businessName ? `${status.businessName} — ` : ''}แตะชื่อของคุณเพื่อใช้งาน</p>
            {cart?.lines.length > 0 && <p className="rounded-xl bg-[#FFF3E2] px-4 py-2 text-sm font-bold text-[#7A4400]">มีบิลค้าง {cart.lines.length} รายการ{cart.by ? ` ของ ${cart.by}` : ''} — ยังอยู่ครบ</p>}
            <div className="grid w-full max-w-[640px] grid-cols-2 gap-3 sm:grid-cols-3">
              {(status?.staff ?? []).map((entry) => (
                <button key={entry.personId} type="button" disabled={entry.blocked} onClick={() => { setError(''); setPerson(entry) }} className={`${tile} flex min-h-[120px] flex-col items-center justify-center gap-2 p-2`}>
                  <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--brand)] text-xl" aria-hidden>{entry.displayName.charAt(0)}</span>
                  <span className="max-w-full break-words">{entry.displayName}{entry.isOwner ? ' (ผู้จัดการ)' : ''}</span>
                  {entry.blocked && <span className="text-[11px] text-[#FFB4AE]">ใช้รหัสผ่านก่อน</span>}
                </button>
              ))}
            </div>
            {status && !status.staff?.length && <p className="text-sm text-white/70">ยังไม่มีพนักงานที่ตั้ง PIN</p>}
          </>
        ) : (
          <>
            <h1 className="text-2xl font-extrabold">{selected.displayName}</h1>
            <div className="flex gap-3" role="status" aria-label={`ใส่แล้ว ${pin.length} หลัก`}>
              {Array.from({ length: Math.max(4, pin.length) }, (_, index) => <i key={index} className={`h-4 w-4 rounded-full border-2 border-white ${index < pin.length ? 'bg-white' : ''}`} />)}
            </div>
            {error && <p role="alert" className="font-extrabold text-[#FFB4AE]">{error}</p>}
            <div className="grid grid-cols-3 gap-3">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => <button key={digit} type="button" className={`${tile} h-16 w-[88px] text-2xl`} onClick={() => type(digit)}>{digit}</button>)}
              <button type="button" className={`${tile} h-16 w-[88px] text-sm`} onClick={back}>ย้อนกลับ</button>
              <button type="button" className={`${tile} h-16 w-[88px] text-2xl`} onClick={() => type('0')}>0</button>
              <button type="button" className={`${tile} grid h-16 w-[88px] place-items-center`} onClick={erase} aria-label="ลบ"><Delete size={24} aria-hidden /></button>
            </div>
            <button type="button" className="h-12 w-full max-w-[288px] rounded-2xl bg-[var(--brand)] font-extrabold text-[#1A1710] disabled:opacity-40" onClick={unlock} disabled={busy || pin.length < 4 || selected.blocked}>{busy ? 'กำลังตรวจ…' : 'ปลดล็อก'}</button>
          </>
        )}
        <button type="button" className="min-h-[44px] text-[13px] text-white/60 underline" onClick={passwordSignIn}>เข้าสู่ระบบด้วยรหัสผ่าน / ออกจากระบบ</button>
      </div>
    </div>
  )
}
