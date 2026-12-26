'use client'

// @req FR-309 — staff enter, list and move reservations. No deposit or charge.
// @spec ADR-130
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { useState } from 'react'
import { Card, EmptyState, ErrorState, Field, SectionTitle, StatusPill } from '@/components/ui'
import { POOL_RESOURCE_KINDS, RESERVATION_TRANSITIONS } from '@/lib/validation/enums'
import BookingScreen from '@/modules/booking/components/BookingScreen'
import { bangkokDate, bangkokInstant, bangkokTime, thaiError, useSubmit } from '@/modules/booking/components/booking-client'
import { api, LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'

const STATUS_TEXT = {
  PENDING: 'รอยืนยัน', CONFIRMED: 'ยืนยันแล้ว', SEATED: 'เข้านั่งแล้ว', COMPLETED: 'เสร็จสิ้น', CANCELLED: 'ยกเลิก', NO_SHOW: 'ไม่มา',
}
const ACTION_TEXT = { CONFIRMED: 'ยืนยัน', SEATED: 'เข้านั่ง', COMPLETED: 'เสร็จสิ้น', CANCELLED: 'ยกเลิก', NO_SHOW: 'ไม่มา' }
const KIND_TEXT = { ZONE: 'ทั้งโซน', ROOM: 'ห้อง', TABLE: 'โต๊ะ', EXTRA_SEAT: 'เก้าอี้เสริม', EXTRA_TABLE: 'โต๊ะเสริม' }
const REASON_TEXT = {
  HELD: 'จองแล้ว', HELD_ANCESTOR: 'จองทั้งโซนหรือห้องแล้ว', HELD_DESCENDANT: 'มีโต๊ะข้างในถูกจอง', BLOCKED: 'ปิดใช้งาน', ARCHIVED: 'เก็บถาวร',
}
const DURATIONS = [[60, '1 ชั่วโมง'], [90, '1 ชม. 30 นาที'], [120, '2 ชั่วโมง'], [180, '3 ชั่วโมง'], [240, '4 ชั่วโมง']]

function NewReservation({ business, branch, date, onDate, onCreated }) {
  const [time, setTime] = useState('18:00')
  const [duration, setDuration] = useState(120)
  const [picked, setPicked] = useState({})
  const [form, setForm] = useState({ contactName: '', contactPhone: '', partySize: 2, note: '' })
  const [done, setDone] = useState(null)
  const submit = useSubmit()

  const valid = Boolean(date && time)
  const startAt = valid ? bangkokInstant(date, time) : null
  const endAt = valid ? bangkokInstant(date, time, duration) : null
  const availability = useFetch(valid
    ? `/api/booking/availability?businessId=${business.id}&branchId=${branch.id}&startAt=${encodeURIComponent(startAt)}&endAt=${encodeURIComponent(endAt)}`
    : null)
  const resources = availability.data?.resources ?? []
  const free = new Map(resources.map((row) => [row.id, row.available]))
  // Choices that stopped being free after the time changed are dropped.
  const items = Object.entries(picked)
    .filter(([id, quantity]) => quantity > 0 && (!availability.data || (free.get(id) ?? 0) > 0))
    .map(([resourceId, quantity]) => ({ resourceId, quantity: Math.min(quantity, free.get(resourceId) ?? quantity) }))
  const seats = items.reduce((sum, item) => sum + (resources.find((row) => row.id === item.resourceId)?.offeredSeats ?? 0), 0)
    + items.reduce((sum, item) => sum + (resources.find((row) => row.id === item.resourceId)?.kind === 'EXTRA_SEAT' ? item.quantity : 0), 0)
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value })

  const save = (event) => {
    event.preventDefault()
    submit.run(async () => {
      setDone(null)
      try {
        const created = await api('/api/booking/reservations', {
          method: 'POST',
          body: {
            businessId: business.id, branchId: branch.id, contactName: form.contactName,
            contactPhone: form.contactPhone || null, partySize: Number(form.partySize), note: form.note || null,
            startAt, endAt, items,
          },
        })
        setDone(`บันทึกการจอง ${created.code} แล้ว`)
        setPicked({})
        setForm({ contactName: '', contactPhone: '', partySize: 2, note: '' })
        availability.reload()
        onCreated()
      } catch (failure) {
        submit.fail(failure)
        availability.reload()
      }
    })
  }

  return (
    <Card>
      <SectionTitle caption="ระยะนี้ไม่มีการเก็บเงินหรือมัดจำ">จองใหม่</SectionTitle>
      <form onSubmit={save}>
        <div className="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
          <Field label="วันที่"><input type="date" className="input w-full" required value={date} onChange={(e) => onDate(e.target.value)} /></Field>
          <Field label="เวลาเริ่ม"><input type="time" className="input w-full" required value={time} onChange={(e) => setTime(e.target.value)} /></Field>
          <Field label="ระยะเวลา">
            <select className="input w-full" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
              {DURATIONS.map(([minutes, label]) => <option key={minutes} value={minutes}>{label}</option>)}
            </select>
          </Field>
        </div>

        <p className="mb-1 text-[11px] font-bold text-muted">เลือกที่นั่ง</p>
        {availability.error && <p role="alert" className="mb-2 text-xs text-red-700">{thaiError(availability.error)}</p>}
        {availability.data && !resources.length && <p className="mb-2 text-xs text-muted">ยังไม่มีโต๊ะหรือห้อง เพิ่มได้ที่หน้า “โต๊ะและเวลาเปิด”</p>}
        <div className="mb-3 grid grid-cols-3 gap-2 max-lg:grid-cols-2">
          {resources.filter((row) => row.status === 'ACTIVE').map((row) => {
            const pool = POOL_RESOURCE_KINDS.includes(row.kind)
            const chosen = (picked[row.id] ?? 0) > 0 && row.available > 0
            return (
              <label key={row.id} className={`card flex min-h-[56px] items-center gap-2 p-2 text-xs ${row.available ? '' : 'opacity-50'} ${chosen ? 'ring-2 ring-[var(--action-primary)]' : ''}`}>
                {pool ? (
                  <input
                    type="number" min="0" max={row.available} className="input !w-16" aria-label={`จำนวน ${row.name}`}
                    value={picked[row.id] ?? 0} disabled={!row.available}
                    onChange={(e) => setPicked({ ...picked, [row.id]: Number(e.target.value) })}
                  />
                ) : (
                  <input
                    type="checkbox" className="h-5 w-5" checked={chosen} disabled={!row.available}
                    onChange={(e) => setPicked({ ...picked, [row.id]: e.target.checked ? 1 : 0 })}
                  />
                )}
                <span className="min-w-0">
                  <span className="block font-bold">{row.name}</span>
                  <span className="block text-[10px] text-muted">
                    {KIND_TEXT[row.kind]}
                    {pool ? ` · ว่าง ${row.available}` : ` · ${row.offeredSeats} ที่นั่ง`}
                    {!row.available && row.reason ? ` · ${REASON_TEXT[row.reason]}` : ''}
                  </span>
                </span>
              </label>
            )
          })}
        </div>

        <div className="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
          <Field label="ชื่อผู้จอง"><input className="input w-full" required maxLength={120} value={form.contactName} onChange={set('contactName')} /></Field>
          <Field label="เบอร์โทร"><input className="input w-full" inputMode="tel" maxLength={40} value={form.contactPhone} onChange={set('contactPhone')} /></Field>
          <Field label="จำนวนคน" hint={items.length ? `ที่เลือกไว้ ${seats} ที่นั่ง` : undefined}>
            <input type="number" min="1" className="input w-full" required value={form.partySize} onChange={set('partySize')} />
          </Field>
        </div>
        <Field label="หมายเหตุ"><input className="input w-full" maxLength={1000} value={form.note} onChange={set('note')} /></Field>
        {items.length > 0 && seats < Number(form.partySize) && <p className="mb-2 text-xs text-amber-700">ที่นั่งที่เลือกน้อยกว่าจำนวนคน</p>}
        {submit.error && <p role="alert" className="mb-2 text-xs text-red-700">{submit.error}</p>}
        {done && <p role="status" className="mb-2 text-xs font-bold text-green-700">{done}</p>}
        <button type="submit" className="btn btn-primary min-h-[44px] w-full" disabled={submit.busy || !items.length}>
          {submit.busy ? 'กำลังบันทึก…' : 'ยืนยันการจอง'}
        </button>
      </form>
    </Card>
  )
}

function ReservationRow({ row, names, onChanged }) {
  const submit = useSubmit()
  const move = (status) => submit.run(async () => {
    if (['CANCELLED', 'NO_SHOW'].includes(status) && !window.confirm(`${ACTION_TEXT[status]}การจองของ ${row.contactName}?`)) return
    try {
      await api(`/api/booking/reservations/${row.id}/status`, { method: 'POST', body: { version: row.version, status } })
    } catch (failure) {
      submit.fail(failure)
    }
    await onChanged()
  })
  const held = row.allocations.map((a) => `${names.get(a.resourceId) ?? 'ที่นั่ง'}${a.quantity > 1 ? ` ×${a.quantity}` : ''}`).join(', ')

  return (
    <li className="border-t border-[var(--border)] py-3 first:border-t-0">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-xs">
          <p className="text-sm font-bold">{bangkokTime(row.startAt)}–{bangkokTime(row.endAt)} · {row.contactName} · {row.partySize} คน</p>
          <p className="text-muted">{row.code}{row.contactPhone ? ` · ${row.contactPhone}` : ''}{held ? ` · ${held}` : ''}</p>
          {row.note && <p className="text-muted">{row.note}</p>}
          {row.flaggedAt && <p className="font-bold text-red-700">ต้องตรวจสอบ: {row.flagReason}</p>}
        </div>
        <StatusPill status={row.status} label={STATUS_TEXT[row.status]} />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {RESERVATION_TRANSITIONS[row.status].map((status) => (
          <button key={status} type="button" className="btn" disabled={submit.busy} onClick={() => move(status)}>{ACTION_TEXT[status]}</button>
        ))}
      </div>
      {submit.error && <p role="alert" className="mt-1 text-xs text-red-700">{submit.error}</p>}
    </li>
  )
}

function Reservations({ business, branch }) {
  const [date, setDate] = useState(bangkokDate())
  const where = `businessId=${business.id}&branchId=${branch.id}`
  const day = date || bangkokDate()
  const list = useFetch(`/api/booking/reservations?${where}&from=${encodeURIComponent(bangkokInstant(day, '00:00'))}&to=${encodeURIComponent(bangkokInstant(day, '00:00', 1440))}`)
  const resources = useFetch(`/api/booking/resources?${where}`)
  const names = new Map((resources.data ?? []).map((row) => [row.id, row.name]))

  return (
    <div className="grid grid-cols-2 items-start gap-4 max-lg:grid-cols-1">
      <NewReservation business={business} branch={branch} date={date} onDate={setDate} onCreated={list.reload} />
      <Card>
        <SectionTitle caption="ตามวันที่เลือกในฟอร์ม">รายการจองวันที่ {day}</SectionTitle>
        {list.error ? <ErrorState title="โหลดรายการไม่ได้" detail={thaiError(list.error)} retry={list.reload} />
          : !list.data ? <LoadingCard />
            : !list.data.length ? <EmptyState title="ยังไม่มีการจอง" />
              : <ul>{list.data.map((row) => <ReservationRow key={row.id} row={row} names={names} onChanged={list.reload} />)}</ul>}
      </Card>
    </div>
  )
}

export default function ReservationsPage() {
  return (
    <BookingScreen title="การจอง" modules={['reservations']}>
      {(context) => <Reservations key={context.branch.id} {...context} />}
    </BookingScreen>
  )
}
