'use client'

// @req FR-311, FR-312 — the floor staff side panel: seat, move, extend, close and
//   clear; today's arrivals and the queue; who is on duty.
// @spec ADR-130 sections 3 and 7
// @tested tests/e2e/fr311-restaurant-floor.spec.js

import { useState } from 'react'
import { ancestorIds } from '@/modules/booking/domain/availability'
import { TABLE_STATES } from '../domain/floor-state'

const button = 'btn min-h-[52px] w-full justify-center text-base'
const primary = `${button} btn-primary`
const time = (value) => new Date(value).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })
const SHIFTS = [{ key: 'day', label: 'กะกลางวัน', from: '11:00', to: '17:00' }, { key: 'eve', label: 'กะเย็น', from: '17:00', to: '23:00' }]

function Count({ label, value, min, max, onChange }) {
  return (
    <div className="grid grid-cols-[56px_1fr_56px] gap-1">
      <button type="button" className="btn min-h-[52px] justify-center text-xl" aria-label={`ลด${label}`} onClick={() => onChange(Math.max(min, value - 1))}>−</button>
      <output className="grid place-items-center text-base font-bold" aria-label={label}>{label} {value}</output>
      <button type="button" className="btn min-h-[52px] justify-center text-xl" aria-label={`เพิ่ม${label}`} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
    </div>
  )
}

function Staff({ view, resource, actions }) {
  const [shift, setShift] = useState(() => (new Date(view.now).getHours() < 17 ? SHIFTS[0] : SHIFTS[1]))
  const [times, setTimes] = useState({ from: shift.from, to: shift.to })
  const [person, setPerson] = useState('')
  const duty = view.staff[resource.id]
  const own = view.assignments.filter((row) => row.resourceId === resource.id)
  const from = duty && duty.fromResourceId !== resource.id ? view.resources.find((row) => row.id === duty.fromResourceId) : null
  const assign = () => {
    const day = new Date(view.now).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' })
    const startAt = new Date(`${day}T${times.from}:00+07:00`)
    let endAt = new Date(`${day}T${times.to}:00+07:00`)
    if (endAt <= startAt) endAt = new Date(+endAt + 86400000)
    actions.assign({ resourceId: resource.id, personId: person, startAt: startAt.toISOString(), endAt: endAt.toISOString() })
  }
  return (
    <section className="mt-4">
      <h3 className="text-sm font-bold">ผู้ดูแลตอนนี้</h3>
      <p className="text-sm" data-testid="on-duty">{duty ? duty.names.join(', ') : 'ยังไม่ได้จัด'}{from ? ` (ตาม${from.name})` : ''}</p>
      {view.permissions.editFloor && <>
        {own.map((row) => (
          <div key={row.id} className="mt-1 flex items-center justify-between gap-2 text-sm">
            <span>{row.displayName} · {time(row.startAt)}–{time(row.endAt)}</span>
            <button type="button" className="btn min-h-[44px]" aria-label={`เอา ${row.displayName} ออกจาก ${resource.name}`} onClick={() => actions.unassign(row.id)}>เอาออก</button>
          </div>
        ))}
        <details className="mt-2">
          <summary className="btn min-h-[48px] w-full cursor-pointer justify-center">มอบหมายพนักงาน</summary>
          <div className="mt-2 space-y-2">
            <div className="grid grid-cols-2 gap-1">{SHIFTS.map((item) => (
              <button key={item.key} type="button" className="btn min-h-[48px] justify-center" aria-pressed={shift.key === item.key} onClick={() => { setShift(item); setTimes({ from: item.from, to: item.to }) }}>{item.label}</button>
            ))}</div>
            <div className="grid grid-cols-2 gap-1 text-sm">
              <label>เริ่ม<input type="time" className="input min-h-[48px] w-full" value={times.from} onChange={(e) => setTimes({ ...times, from: e.target.value })} /></label>
              <label>ถึง<input type="time" className="input min-h-[48px] w-full" value={times.to} onChange={(e) => setTimes({ ...times, to: e.target.value })} /></label>
            </div>
            <select aria-label="พนักงาน" className="input min-h-[48px] w-full" value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">เลือกพนักงาน</option>
              {actions.assignable.map((row) => <option key={row.personId} value={row.personId}>{row.displayName}</option>)}
            </select>
            {!actions.assignable.length && <p className="text-xs text-muted">ยังไม่มีพนักงานที่ทำงานอยู่ของสาขานี้ เพิ่มได้ที่หน้าทีมงานและบุคลากร</p>}
            <button type="button" className={button} disabled={!person || actions.busy} onClick={assign}>มอบหมาย</button>
          </div>
        </details>
      </>}
    </section>
  )
}

export default function LivePanel({ view, floorElements, selected, picking, actions }) {
  const [party, setParty] = useState(null)
  const [extra, setExtra] = useState(0)
  const resources = new Map(view.resources.map((row) => [row.id, row]))
  const names = (ids) => ids.map((id) => resources.get(id)?.name).filter(Boolean).join(' + ')
  const pool = view.resources.find((row) => row.kind === 'EXTRA_SEAT' && row.status === 'ACTIVE')
  const element = floorElements.find((row) => row.key === selected)
  const resource = element ? resources.get(element.resourceId) : null
  const tree = resources
  const seatsOf = (ids) => ids.reduce((sum, id) => {
    const node = resources.get(id)
    if (node?.kind === 'TABLE') return sum + node.seatsPerUnit
    return sum + view.resources.filter((row) => row.kind === 'TABLE' && ancestorIds(tree, row.id).includes(id)).reduce((n, row) => n + row.seatsPerUnit, 0)
  }, 0)

  if (picking) {
    const ids = picking.ids
    const count = party ?? picking.partySize ?? 2
    const short = ids.length && seatsOf(ids) + extra < count
    return (
      <>
        <h2 className="text-lg font-bold">{picking.title}</h2>
        <p className="mb-2 text-sm">แตะโต๊ะบนผังเพื่อเลือกหรือเอาออก</p>
        <p className="mb-2 text-sm font-bold" data-testid="picked">{ids.length ? `${names(ids)} · ${seatsOf(ids)} ที่` : 'ยังไม่ได้เลือกโต๊ะ'}</p>
        {short ? <p role="alert" className="mb-2 text-sm text-amber-800">ที่นั่งน้อยกว่าจำนวนคน ({count} คน)</p> : null}
        <div className="space-y-2">
          {picking.kind !== 'move' && <Count label="คน" value={count} min={1} max={500} onChange={setParty} />}
          <button type="button" className={primary} disabled={!ids.length || actions.busy} onClick={() => actions.confirmPick({ partySize: count })}>{picking.kind === 'move' ? 'ย้ายไปโต๊ะที่เลือก' : 'เปิดโต๊ะ'}</button>
          <button type="button" className={button} onClick={actions.cancelPick}>ยกเลิก</button>
        </div>
      </>
    )
  }

  if (!resource) {
    const duty = view.assignments.filter((row) => floorElements.some((e) => e.resourceId === row.resourceId)
      && new Date(row.startAt) <= new Date(view.now) && new Date(view.now) < new Date(row.endAt))
    return (
      <>
        <p className="text-sm text-muted">แตะโต๊ะ ห้อง หรือโซน เพื่อเปิด ย้าย หรือเก็บโต๊ะ</p>
        <h3 className="mb-1 mt-3 text-sm font-bold">จองวันนี้</h3>
        {view.reservations.length ? view.reservations.map((row) => (
          <div key={row.id} className="mb-2 rounded-lg border border-[var(--border)] p-2 text-sm">
            <b>{time(row.startAt)} · {row.contactName} · {row.partySize} คน</b>
            <p className="text-muted">{names(row.resourceIds) || 'ยังไม่ได้เลือกโต๊ะ'}</p>
            {view.permissions.seat && <div className="mt-1 grid grid-cols-2 gap-1">
              <button type="button" className="btn min-h-[48px] justify-center" disabled={!row.resourceIds.length || actions.busy} onClick={() => actions.seatReservation(row)}>ลูกค้ามาถึง</button>
              <button type="button" className="btn min-h-[48px] justify-center" onClick={() => actions.startPick({ kind: 'reservation', id: row.id, partySize: row.partySize, ids: row.resourceIds, title: `จัดที่นั่ง ${row.contactName}` })}>เลือกโต๊ะอื่น</button>
            </div>}
          </div>
        )) : <p className="text-sm">ไม่มีการจองที่รอมาถึง</p>}
        <h3 className="mb-1 mt-3 text-sm font-bold">คิวรออยู่</h3>
        {view.queue.length ? view.queue.map((row) => (
          <div key={row.id} className="mb-1 flex items-center justify-between gap-2 text-sm">
            <span>คิว {row.number} · {row.callingName} · {row.partySize} คน</span>
            {view.permissions.seat && <button type="button" className="btn min-h-[48px]" onClick={() => actions.startPick({ kind: 'queue', id: row.id, partySize: row.partySize, ids: [], title: `จัดที่นั่งคิว ${row.number}` })}>จัดที่นั่ง</button>}
          </div>
        )) : <p className="text-sm">ไม่มีคิวรอ</p>}
        <h3 className="mb-1 mt-3 text-sm font-bold">พนักงานประจำตอนนี้</h3>
        {duty.length ? duty.map((row) => <p key={row.id} className="flex justify-between gap-2 text-sm"><span>{resources.get(row.resourceId)?.name}</span><b>{row.displayName}</b></p>) : <p className="text-sm">ยังไม่ได้จัดคนในชั้นนี้</p>}
        <p className="mt-2 text-xs text-muted">ชื่อพนักงานแสดงเฉพาะเครื่องของร้าน</p>
      </>
    )
  }

  const state = view.states[resource.id] ?? { state: 'FREE' }
  const meta = TABLE_STATES[state.state]
  const session = view.sessions.find((row) => row.id === state.sessionId)
  const reservation = view.reservations.find((row) => row.id === state.reservationId)
  const next = view.reservations.find((row) => row.id === state.nextReservationId)
  const count = party ?? Math.max(1, seatsOf([resource.id]) || 2)
  const above = ancestorIds(tree, resource.id).reverse()
  const by = state.byResourceId && state.byResourceId !== resource.id ? resources.get(state.byResourceId) : null
  const kind = { TABLE: 'โต๊ะ', ROOM: 'ทั้งห้อง', ZONE: 'ทั้งโซน' }[resource.kind]
  const openButtons = view.permissions.seat && (
    <>
      <Count label="คน" value={count} min={1} max={500} onChange={setParty} />
      {pool && <Count label="เก้าอี้เสริม" value={extra} min={0} max={pool.quantity} onChange={setExtra} />}
      <button type="button" className={primary} disabled={actions.busy}
        onClick={() => actions.open({ items: [{ resourceId: resource.id }, ...(extra && pool ? [{ resourceId: pool.id, quantity: extra }] : [])], partySize: count })}>
        เปิด{kind} {count} คน
      </button>
      {resource.kind === 'TABLE' && <button type="button" className={button} onClick={() => actions.startPick({ kind: 'walkin', partySize: count, ids: [resource.id], title: 'รวมหลายโต๊ะ' })}>รวมหลายโต๊ะ</button>}
    </>
  )
  return (
    <>
      <h2 className="text-2xl font-bold">{resource.kind === 'TABLE' ? 'โต๊ะ ' : ''}{resource.name}</h2>
      <p className="text-sm text-muted">{[...above.map((id) => resources.get(id)?.name), `${seatsOf([resource.id])} ที่`].join(' › ')}</p>
      <div className="my-3 rounded-lg px-3 py-2 font-bold" style={{ background: meta.color, color: meta.ink }} data-testid="table-state">
        {meta.icon} {meta.th}{by ? ` เพราะ ${by.name}` : ''}{state.overdue ? ' · เกินเวลา' : ''}
        {session && <span className="block text-sm font-medium">{session.partyName ? `${session.partyName} · ` : ''}{session.partySize} คน · {time(session.openedAt)}–{time(session.expectedEndAt)}</span>}
        {reservation && <span className="block text-sm font-medium">{reservation.contactName} · {reservation.partySize} คน · {time(reservation.startAt)}</span>}
      </div>
      <div className="space-y-2">
        {state.state === 'BUSY' && session && view.permissions.seat && <>
          <button type="button" className={primary} disabled={actions.busy} onClick={() => actions.session(session, { action: 'close' })}>ลูกค้าลุกแล้ว</button>
          <button type="button" className={button} onClick={() => actions.startPick({ kind: 'move', session, ids: [], title: `ย้าย ${names(session.resourceIds)}` })}>ย้ายโต๊ะ</button>
          <button type="button" className={button} disabled={actions.busy} onClick={() => actions.session(session, { action: 'extend', minutes: 30 })}>ขยายเวลา 30 นาที</button>
        </>}
        {state.state === 'CLEARING' && session && view.permissions.seat && <button type="button" className={primary} disabled={actions.busy} onClick={() => actions.session(session, { action: 'clear' })}>เก็บโต๊ะเสร็จ</button>}
        {state.state === 'HELD' && by && <button type="button" className={button} onClick={() => actions.selectResource(by.id)}>ดู {by.name}</button>}
        {state.state === 'RESERVED' && reservation && view.permissions.seat && <button type="button" className={primary} disabled={actions.busy} onClick={() => actions.seatReservation(reservation)}>ลูกค้าที่จองมาถึง</button>}
        {(state.state === 'FREE' || state.state === 'RESERVED') && openButtons}
      </div>
      {next && <p className="mt-2 text-sm text-muted">จองถัดไป {time(next.startAt)} · {next.partySize} คน</p>}
      {resource.kind !== 'TABLE' && (
        <div className="mt-3 grid grid-cols-2 gap-1">
          {view.resources.filter((row) => row.kind === 'TABLE' && row.status === 'ACTIVE' && ancestorIds(tree, row.id).includes(resource.id)).map((row) => {
            const mark = TABLE_STATES[view.states[row.id]?.state ?? 'FREE']
            return <button key={row.id} type="button" className="btn min-h-[48px]" onClick={() => actions.selectResource(row.id)}>{mark.icon} {row.name} {mark.th}</button>
          })}
        </div>
      )}
      <Staff key={resource.id} view={view} resource={resource} actions={actions} />
    </>
  )
}
