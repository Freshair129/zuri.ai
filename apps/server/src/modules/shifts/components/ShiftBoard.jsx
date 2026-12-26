'use client'

// @req FR-315 — the live board: who to look at now, who is working, who is next
//   and which shifts are open. The server computes every status; the screen
//   re-reads it and, when it cannot, says how old the numbers are.
// @req FR-316 — a manager records or corrects a punch with a reason.
// @spec ADR-132
// @tested tests/unit/shifts/shifts-labels.test.js
import { useCallback, useEffect, useRef, useState } from 'react'
import { Card, EmptyState, ErrorState, Field, Modal, SectionTitle } from '@/components/ui'
import { api, LoadingCard } from '@/modules/project-manager/components/useApi'
import { TIME_PUNCH_TYPES } from '@/lib/validation/enums'
import { addDays, localDate, zonedToUtc } from '../domain/time'
import ShiftsFrame from './shared'
import { ATTENTION_CODES, PUNCH_LABELS, refusalText, statusText, TERM_LABELS, thaiDate, UNUSUAL_LABELS } from './labels'

const REFRESH_MS = 30_000
const TONES = {
  GOOD: 'bg-emerald-100 text-emerald-900',
  WARNING: 'bg-amber-100 text-amber-900',
  BAD: 'bg-red-100 text-red-900',
  NEUTRAL: 'bg-slate-100 text-slate-800',
}

const clockIn = (instant, timeZone) => new Intl.DateTimeFormat('th-TH', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(instant))

/** Re-read the board; keep the last answer, and its age, when a read fails. */
function useBoard(businessId, branchId) {
  const [state, setState] = useState({ data: null, error: null, key: null })
  const sequence = useRef(0)
  const key = `${businessId}:${branchId}`
  const load = useCallback(async () => {
    const mine = ++sequence.current
    try {
      const data = await api(`/api/shifts/board?${new URLSearchParams({ businessId, branchId })}`)
      if (mine === sequence.current) setState({ data, error: null, key })
    } catch (error) {
      if (mine === sequence.current) setState((last) => ({ data: last.key === key ? last.data : null, error: error.message, key }))
    }
  }, [businessId, branchId, key])
  useEffect(() => {
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => { clearInterval(timer); sequence.current += 1 }
  }, [load])
  return { data: state.key === key ? state.data : null, error: state.key === key ? state.error : null, reload: load }
}

function Tag({ children }) {
  return <span className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-semibold">{children}</span>
}

function ShiftCard({ item, today, timezone, canManage, onPunch }) {
  const { text, tone } = statusText(item.status)
  return (
    <li className="rounded-xl border border-[var(--border)] bg-white/70 p-3" data-testid="shift-card">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-bold">{item.name ?? 'กะว่าง'}{item.mine && <span className="ml-1 text-[10px] text-muted">(คุณ)</span>}</span>
        <span className="whitespace-nowrap text-xs tabular-nums">
          {item.workDate !== today && `${thaiDate(item.workDate)} · `}{item.startTime}–{item.endTime}
        </span>
      </div>
      <p className={`mt-2 inline-block rounded-lg px-2 py-1 text-xs font-semibold ${TONES[tone]}`}>{text}</p>
      <div className="mt-2 flex flex-wrap gap-1">
        {item.position && <Tag>{item.position}</Tag>}
        {item.term && <Tag>{TERM_LABELS[item.term]}</Tag>}
        {item.extra && <Tag>กะเสริม</Tag>}
        {item.covers && <Tag>มาแทน {item.covers}</Tag>}
        {item.status.lateMinutes > 0 && <Tag>มาสาย {item.status.lateMinutes} นาที</Tag>}
      </div>
      {item.punches?.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-[11px] text-muted">
          {item.punches.map((punch) => (
            <li key={punch.id} className="flex items-center gap-2">
              <span className="tabular-nums">{clockIn(punch.at, timezone)}</span>
              <span>{PUNCH_LABELS[punch.type]}</span>
              {canManage && (
                <button type="button" className="underline" onClick={() => onPunch(item, punch)} aria-label={`แก้เวลา${PUNCH_LABELS[punch.type]} ของ ${item.name}`}>แก้</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && item.personId && (
        <button type="button" className="btn mt-2" onClick={() => onPunch(item)} aria-label={`บันทึกเวลาแทน ${item.name}`}>บันทึกเวลาแทน</button>
      )}
    </li>
  )
}

function nextType(punches = []) {
  const last = punches.at(-1)?.type
  return !last ? 'IN' : last === 'BREAK_START' ? 'BREAK_END' : 'OUT'
}

function PunchModal({ draft, timezone, businessId, onClose, onSaved }) {
  const { item, replaces } = draft
  const now = new Date()
  const [form, setForm] = useState(() => ({
    type: replaces?.type ?? nextType(item.punches),
    date: localDate(replaces ? new Date(replaces.at) : now, timezone),
    time: clockIn(replaces?.at ?? now, timezone).replace('.', ':'),
    reason: '',
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // One key per opened form, so a double press records one punch.
  const requestKey = useRef(crypto.randomUUID())
  const set = (name) => (event) => setForm((current) => ({ ...current, [name]: event.target.value }))

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const [hours, minutes] = form.time.split(':').map(Number)
      await api('/api/shifts/punches', {
        method: 'POST',
        body: {
          businessId, shiftId: item.shiftId, type: form.type,
          at: zonedToUtc(form.date, hours * 60 + minutes, timezone).toISOString(),
          reason: form.reason, replacesId: replaces?.id ?? null, requestKey: requestKey.current,
        },
      })
      onSaved()
    } catch (err) {
      setError(refusalText(err.message))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open title={`${replaces ? 'แก้เวลา' : 'บันทึกเวลาแทน'} · ${item.name}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <p className="text-xs text-muted">กะ {thaiDate(item.workDate)} {item.startTime}–{item.endTime} · เวลาเดิมไม่ถูกลบ การแก้คือเพิ่มรายการใหม่</p>
        <Field label="รายการ">
          <select className="input w-full" value={form.type} onChange={set('type')}>
            {TIME_PUNCH_TYPES.map((type) => <option key={type} value={type}>{PUNCH_LABELS[type]}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="วันที่"><input className="input w-full" type="date" required value={form.date} min={addDays(item.workDate, -1)} max={addDays(item.workDate, 2)} onChange={set('date')} /></Field>
          <Field label="เวลา"><input className="input w-full" type="time" required value={form.time} onChange={set('time')} /></Field>
        </div>
        <Field label="เหตุผล"><input className="input w-full" required maxLength={500} value={form.reason} onChange={set('reason')} placeholder="เช่น แท็บเล็ตเสีย จดในกระดาษ" /></Field>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>ยกเลิก</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>บันทึก</button>
        </div>
      </form>
    </Modal>
  )
}

function Section({ title, items, empty, ...card }) {
  if (!items.length && !empty) return null
  return (
    <Card>
      <SectionTitle>{title} ({items.length})</SectionTitle>
      {items.length
        ? <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{items.map((item) => <ShiftCard key={item.shiftId} item={item} {...card} />)}</ul>
        : <p className="text-xs text-muted">{empty}</p>}
    </Card>
  )
}

function Board({ businessId, branchId }) {
  const { data, error, reload } = useBoard(businessId, branchId)
  const [draft, setDraft] = useState(null)
  if (!data) {
    return error ? <ErrorState title="โหลดบอร์ดกะไม่ได้" detail={refusalText(error)} retry={reload} /> : <LoadingCard />
  }
  const attention = data.current.filter((item) => ATTENTION_CODES.includes(item.status.code))
  const working = data.current.filter((item) => !ATTENTION_CODES.includes(item.status.code))
  const card = { today: data.today, timezone: data.timezone, canManage: data.canManage, onPunch: (item, replaces) => setDraft({ item, replaces }) }
  const empty = !data.current.length && !data.next.length && !data.open.length && !data.finished.length

  return (
    <div className="space-y-4">
      {error
        ? <p role="alert" className="rounded-lg bg-amber-100 px-3 py-2 text-xs text-amber-900">เชื่อมต่อไม่ได้ ข้อมูลล่าสุดเมื่อ {clockIn(data.serverNow, data.timezone)} น. ตัวเลขนับถอยหลังหยุดอยู่ <button type="button" className="underline" onClick={reload}>ลองใหม่</button></p>
        : <p className="text-[11px] text-muted">ข้อมูล ณ {clockIn(data.serverNow, data.timezone)} น. ({data.timezone}) · อัปเดตทุก 30 วินาที</p>}
      {empty && <Card><EmptyState title="ยังไม่มีกะที่เผยแพร่ในช่วงนี้" hint="จัดกะและกดเผยแพร่ที่แท็บตารางกะ" /></Card>}
      <Section title="ต้องดูตอนนี้" items={attention} {...card} />
      {!empty && <Section title={data.canManage ? 'กำลังทำงาน' : 'ใครอยู่กะนี้'} items={working} empty="ตอนนี้ไม่มีคนอยู่ในกะ" {...card} />}
      {!empty && <Section title="กะถัดไป (24 ชั่วโมง)" items={data.next} empty="ไม่มีกะที่จะเริ่มอีกใน 24 ชั่วโมง" {...card} />}
      <Section title="กะว่าง" items={data.open} {...card} />
      <Section title="จบกะแล้ว" items={data.finished} {...card} />
      {data.unusual?.length > 0 && (
        <Card>
          <SectionTitle caption="ย้อนหลัง 7 วัน เฉพาะผู้จัดการ">รายการผิดปกติ ({data.unusual.length})</SectionTitle>
          <ul className="space-y-1 text-xs">
            {data.unusual.map((row) => (
              <li key={`${row.shiftId}-${row.kind}`}>{thaiDate(row.workDate)} {row.startTime}–{row.endTime} · <b>{row.name}</b> · {UNUSUAL_LABELS[row.kind]}</li>
            ))}
          </ul>
        </Card>
      )}
      {draft && <PunchModal draft={draft} timezone={data.timezone} businessId={businessId} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); reload() }} />}
    </div>
  )
}

export default function ShiftBoardPage() {
  return (
    <ShiftsFrame title="ตอนนี้ใครอยู่" subtitle="กะที่เผยแพร่แล้ว สถานะคำนวณจากตารางและเวลาที่ลง">
      {({ businessId, branchId }) => <Board key={branchId} businessId={businessId} branchId={branchId} />}
    </ShiftsFrame>
  )
}
