'use client'

// @req FR-310 — staff issue walk-in queue numbers and call, skip, seat or cancel.
// @spec ADR-130
// @tested tests/integration/fr310-walk-in-queue.test.js
import { useEffect, useState } from 'react'
import { Card, EmptyState, ErrorState, Field, SectionTitle, StatusPill } from '@/components/ui'
import { OPEN_QUEUE_TICKET_STATUSES } from '@/lib/validation/enums'
import BookingScreen from '@/modules/booking/components/BookingScreen'
import { bangkokDate, bangkokTime, thaiError, useSubmit } from '@/modules/booking/components/booking-client'
import { api, LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'

const STATUS_TEXT = { WAITING: 'รอ', CALLED: 'เรียกแล้ว', SEATED: 'เข้านั่งแล้ว', SKIPPED: 'ข้าม', CANCELLED: 'ยกเลิก' }
const STATUS_TONE = { WAITING: 'PLANNED', CALLED: 'IN_PROGRESS', SEATED: 'DONE', SKIPPED: 'BLOCKED', CANCELLED: 'CANCELLED' }

function IssuedSlip({ ticket, onClose }) {
  const [qr, setQr] = useState(null)
  // The token sits after '#', which a browser never sends to the server.
  const link = `${window.location.origin}/queue-ticket#${ticket.publicToken}`
  useEffect(() => {
    let active = true
    import('qrcode').then((module) => (module.default ?? module).toDataURL(link, { width: 220, margin: 1 }))
      .then((url) => { if (active) setQr(url) })
      .catch(() => {})
    return () => { active = false }
  }, [link])

  return (
    <div role="status" className="mt-3 rounded-xl border border-[var(--border)] p-3 text-center">
      <p className="text-xs text-muted">หมายเลขคิวของ {ticket.callingName}</p>
      <p className="text-6xl font-bold leading-tight">{ticket.number}</p>
      <p className="text-xs">ก่อนหน้า {ticket.ahead} คิว</p>
      {qr && <img src={qr} alt="คิวอาร์ดูคิวของตัวเอง" className="mx-auto mt-2 h-44 w-44" />}
      <p className="text-[10px] text-muted">ให้ลูกค้าสแกนเพื่อดูคิวของตัวเอง (แสดงครั้งเดียว)</p>
      <button type="button" className="btn mt-2" onClick={onClose}>ปิด</button>
    </div>
  )
}

function IssueForm({ business, branch, onIssued }) {
  const [partySize, setPartySize] = useState(2)
  const [callingName, setCallingName] = useState('')
  const [phone, setPhone] = useState('')
  const [issued, setIssued] = useState(null)
  const submit = useSubmit()

  const issue = (event) => {
    event.preventDefault()
    submit.run(async () => {
      try {
        const ticket = await api('/api/booking/queue-tickets', {
          method: 'POST',
          body: { businessId: business.id, branchId: branch.id, partySize, callingName, phone: phone || null },
        })
        setIssued(ticket)
        setCallingName('')
        setPhone('')
        setPartySize(2)
        onIssued()
      } catch (failure) {
        submit.fail(failure)
      }
    })
  }

  return (
    <Card>
      <SectionTitle>ออกคิวใหม่</SectionTitle>
      <form onSubmit={issue}>
        <p className="mb-1 text-[11px] font-bold text-muted">จำนวนคน</p>
        <div className="mb-3 flex items-center gap-3">
          <button type="button" className="btn h-12 w-12 text-xl" aria-label="ลดจำนวนคน" onClick={() => setPartySize(Math.max(1, partySize - 1))}>−</button>
          <span className="w-12 text-center text-2xl font-bold" aria-live="polite">{partySize}</span>
          <button type="button" className="btn h-12 w-12 text-xl" aria-label="เพิ่มจำนวนคน" onClick={() => setPartySize(partySize + 1)}>+</button>
        </div>
        <Field label="ชื่อเรียก"><input className="input w-full" required maxLength={60} value={callingName} onChange={(e) => setCallingName(e.target.value)} /></Field>
        <Field label="เบอร์โทร (ไม่บังคับ)"><input className="input w-full" inputMode="tel" maxLength={40} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        {submit.error && <p role="alert" className="mb-2 text-xs text-red-700">{submit.error}</p>}
        <button type="submit" className="btn btn-primary min-h-[44px] w-full" disabled={submit.busy}>{submit.busy ? 'กำลังออกคิว…' : 'ออกคิว'}</button>
      </form>
      {issued && <IssuedSlip ticket={issued} onClose={() => setIssued(null)} />}
    </Card>
  )
}

function TicketRow({ ticket, onChanged }) {
  const submit = useSubmit()
  const move = (status) => submit.run(async () => {
    if (status === 'CANCELLED' && !window.confirm(`ยกเลิกคิว ${ticket.number}?`)) return
    try {
      await api(`/api/booking/queue-tickets/${ticket.id}`, { method: 'PATCH', body: { version: ticket.version, status } })
    } catch (failure) {
      submit.fail(failure)
    }
    await onChanged()
  })
  const old = ticket.serviceDay !== bangkokDate()
  const button = (status, label, primary) => (
    <button type="button" className={`btn min-h-[40px] ${primary ? 'btn-primary' : ''}`} disabled={submit.busy} onClick={() => move(status)}>{label}</button>
  )

  return (
    <li className="border-t border-[var(--border)] py-3 first:border-t-0">
      <div className="flex items-center gap-3">
        <span className="w-14 text-3xl font-bold">{ticket.number}</span>
        <div className="min-w-0 flex-1 text-xs">
          <p className="text-sm font-bold">{ticket.callingName} · {ticket.partySize} คน</p>
          <p className="text-muted">
            ออกเมื่อ {bangkokTime(ticket.createdAt)}{old ? ` · ค้างจากวันที่ ${ticket.serviceDay}` : ''}{ticket.phone ? ` · ${ticket.phone}` : ''}
          </p>
        </div>
        <StatusPill status={STATUS_TONE[ticket.status]} label={STATUS_TEXT[ticket.status]} />
      </div>
      <div className="mt-2 flex flex-wrap justify-end gap-2">
        {button('CALLED', ticket.status === 'WAITING' ? 'เรียก' : 'เรียกซ้ำ', ticket.status === 'WAITING')}
        {ticket.status !== 'SKIPPED' && button('SEATED', 'เข้านั่ง', ticket.status === 'CALLED')}
        {ticket.status !== 'SKIPPED' && button('SKIPPED', 'ข้าม')}
        {button('CANCELLED', 'ยกเลิก')}
      </div>
      {submit.error && <p role="alert" className="mt-1 text-xs text-red-700">{submit.error}</p>}
    </li>
  )
}

function Queue({ business, branch }) {
  const list = useFetch(`/api/booking/queue-tickets?businessId=${business.id}&branchId=${branch.id}`)
  const { reload } = list
  useEffect(() => {
    const timer = setInterval(reload, 5000)
    return () => clearInterval(timer)
  }, [reload])

  const rows = list.data ?? []
  const open = rows.filter((row) => OPEN_QUEUE_TICKET_STATUSES.includes(row.status))
  const skipped = rows.filter((row) => row.status === 'SKIPPED')
  const closed = rows.length - open.length - skipped.length

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-start gap-4 max-md:grid-cols-1">
      <IssueForm business={business} branch={branch} onIssued={reload} />
      <div className="space-y-4">
        <Card>
          <SectionTitle caption={`เข้านั่ง/ยกเลิกแล้ววันนี้ ${closed} คิว`}>คิวที่รอ ({open.length})</SectionTitle>
          {list.error ? <ErrorState title="โหลดคิวไม่ได้" detail={thaiError(list.error)} retry={reload} />
            : !list.data ? <LoadingCard />
              : !open.length ? <EmptyState title="ไม่มีคิวรอ" />
                : <ul>{open.map((row) => <TicketRow key={row.id} ticket={row} onChanged={reload} />)}</ul>}
        </Card>
        {skipped.length > 0 && (
          <Card>
            <SectionTitle>คิวที่ข้าม ({skipped.length})</SectionTitle>
            <ul>{skipped.map((row) => <TicketRow key={row.id} ticket={row} onChanged={reload} />)}</ul>
          </Card>
        )}
      </div>
    </div>
  )
}

export default function QueuePage() {
  return (
    <BookingScreen title="คิวหน้าร้าน" modules={['walkInQueue']}>
      {(context) => <Queue key={context.branch.id} {...context} />}
    </BookingScreen>
  )
}
