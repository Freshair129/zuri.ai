'use client'

// @req FR-310 — the paired queue display: numbers only, no names or phones, no
//   session. It holds only its device token and asks for nothing else.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { useCallback, useEffect, useState } from 'react'
import { bangkokTime } from '@/modules/booking/components/booking-client'

const TOKEN_KEY = 'zuri-queue-display'
const POLL_MS = 3000

function Pairing({ onPaired, notice }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/display/pair', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }),
      })
      if (response.ok) return onPaired((await response.json()).token)
      setError(response.status === 429 ? 'ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่' : 'รหัสไม่ถูกต้องหรือหมดอายุ')
    } catch {
      setError('เชื่อมต่อไม่ได้ ลองใหม่อีกครั้ง')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="card w-full max-w-sm p-6 text-center">
      <h1 className="text-xl font-bold">จับคู่จอเรียกคิว</h1>
      <p className="mt-1 text-xs text-muted">กรอกรหัส 8 หลักจากหน้า “จอเรียกคิว” ของพนักงาน</p>
      {notice && <p role="status" className="mt-2 text-xs text-red-700">{notice}</p>}
      <input
        className="input mt-4 w-full text-center text-3xl tracking-widest" aria-label="รหัสจับคู่" inputMode="numeric"
        autoComplete="off" pattern="\d{8}" maxLength={8} required value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
      />
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
      <button type="submit" className="btn btn-primary mt-4 min-h-[44px] w-full" disabled={busy || code.length !== 8}>จับคู่</button>
    </form>
  )
}

export default function QueueDisplayPage() {
  const [token, setToken] = useState(undefined)
  const [board, setBoard] = useState(null)
  const [stale, setStale] = useState(null)
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    let kept = null
    try { kept = localStorage.getItem(TOKEN_KEY) } catch {}
    setToken(kept)
  }, [])

  const keep = useCallback((value) => {
    try {
      if (value) localStorage.setItem(TOKEN_KEY, value)
      else localStorage.removeItem(TOKEN_KEY)
    } catch {}
    setBoard(null)
    setStale(null)
    setToken(value)
  }, [])

  useEffect(() => {
    if (!token) return undefined
    let active = true
    let timer
    const poll = async () => {
      try {
        const response = await fetch('/api/display/queue', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
        if (!active) return
        if (response.status === 401) {
          setNotice('จอนี้ถูกยกเลิกการจับคู่')
          keep(null)
          return
        }
        if (!response.ok) throw new Error(String(response.status))
        const next = await response.json()
        if (!active) return
        setBoard(next)
        setStale(null)
      } catch {
        if (active) setStale((since) => since ?? true)
      }
      timer = setTimeout(poll, POLL_MS)
    }
    poll()
    return () => { active = false; clearTimeout(timer) }
  }, [token, keep])

  if (token === undefined) return null
  if (!token) {
    return <main className="grid min-h-screen place-items-center p-4"><Pairing onPaired={(value) => { setNotice(null); keep(value) }} notice={notice} /></main>
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-neutral-950 p-6 text-center text-white">
      <p className="text-[clamp(2rem,6vw,4rem)] font-bold">เชิญคิว</p>
      <p className="font-bold leading-none text-amber-300 text-[clamp(8rem,32vw,24rem)]" data-testid="current-number" aria-live="assertive">
        {board?.current ?? '–'}
      </p>
      {board?.recent.length > 0 && (
        <div>
          <p className="text-[clamp(1rem,2.5vw,1.5rem)] text-neutral-400">เรียกก่อนหน้า</p>
          <p className="flex flex-wrap justify-center gap-8 font-bold text-[clamp(2.5rem,8vw,5rem)]" data-testid="recent-numbers">
            {board.recent.map((number) => <span key={number}>{number}</span>)}
          </p>
        </div>
      )}
      <p role="status" className={`text-sm ${stale ? 'font-bold text-red-400' : 'text-neutral-500'}`}>
        {stale
          ? `ข้อมูลไม่อัปเดต${board ? `ตั้งแต่ ${bangkokTime(board.updatedAt)}` : ''}`
          : board ? `อัปเดต ${bangkokTime(board.updatedAt)}` : 'กำลังโหลด…'}
      </p>
    </main>
  )
}
