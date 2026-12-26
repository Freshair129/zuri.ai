'use client'

// @req FR-310 — the customer's own place from the QR link: their number, how many
//   are ahead and the number being called. Nothing about anyone else.
// @spec ADR-130; SEC-001 — the token sits in the URL fragment and travels in a header.
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { useEffect, useState } from 'react'
import { bangkokTime } from '@/modules/booking/components/booking-client'

const POLL_MS = 10000
const STATUS_TEXT = {
  WAITING: 'รอเรียก', CALLED: 'ถึงคิวของคุณแล้ว เชิญที่หน้าร้าน', SEATED: 'เข้านั่งแล้ว', SKIPPED: 'คิวถูกข้าม ติดต่อพนักงาน', CANCELLED: 'คิวถูกยกเลิก',
}

export default function QueueTicketPage() {
  const [place, setPlace] = useState(null)
  const [state, setState] = useState('loading')

  useEffect(() => {
    let active = true
    let timer
    const token = window.location.hash.slice(1)
    const poll = async () => {
      try {
        const response = await fetch('/api/display/ticket', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
        if (!active) return
        if (response.status === 404) { setState('gone'); return }
        if (!response.ok) throw new Error(String(response.status))
        const next = await response.json()
        if (!active) return
        setPlace(next)
        setState('ok')
      } catch {
        if (active) setState('stale')
      }
      timer = setTimeout(poll, POLL_MS)
    }
    if (token) poll()
    else setState('gone')
    return () => { active = false; clearTimeout(timer) }
  }, [])

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="card w-full max-w-sm p-6 text-center">
        {state === 'gone' && <p role="alert" className="text-sm">ลิงก์คิวนี้ใช้ไม่ได้หรือหมดอายุแล้ว</p>}
        {state !== 'gone' && !place && <p role="status" className="text-sm text-muted">{state === 'stale' ? 'เชื่อมต่อไม่ได้ กำลังลองใหม่…' : 'กำลังโหลด…'}</p>}
        {state !== 'gone' && place && (
          <>
            <p className="text-xs text-muted">หมายเลขคิวของคุณ</p>
            <p className="text-8xl font-bold">{place.number}</p>
            <p role="status" className="mt-2 text-base font-bold">{STATUS_TEXT[place.status]}</p>
            {place.status === 'WAITING' && <p className="mt-1 text-sm">ก่อนหน้าคุณ {place.ahead} คิว</p>}
            <p className="mt-3 text-xs text-muted">กำลังเรียกคิว {place.current ?? '–'}</p>
            <p className="mt-1 text-[10px] text-muted">
              {state === 'stale' ? 'ข้อมูลไม่อัปเดต' : 'อัปเดต'} {bangkokTime(place.updatedAt)}
            </p>
          </>
        )}
      </div>
    </main>
  )
}
