'use client'

// @req FR-315 — a week of shifts by day: a manager drafts from a template or a
//   copied week, edits, cancels and publishes; staff see published shifts only.
// @spec ADR-132
// @tested tests/unit/shifts/shifts-labels.test.js
import { useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { Card, ErrorState, Field, Modal, SectionTitle } from '@/components/ui'
import { api, LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { addDays, weekStart, localDate } from '../domain/time'
import ShiftsFrame from './shared'
import { refusalText, TERM_LABELS, thaiDate } from './labels'

const BLANK = { startTime: '09:00', endTime: '17:00', breakMinutes: 60, employmentId: '', positionId: '', source: 'PLANNED', coversPersonId: '', note: '' }

function ShiftForm({ draft, setup, businessId, branchId, onClose, onSaved }) {
  const { shift, workDate } = draft
  const [form, setForm] = useState(() => (shift
    ? {
      workDate: shift.workDate, startTime: shift.startTime, endTime: shift.endTime, breakMinutes: shift.breakMinutes,
      employmentId: shift.employmentId ?? '', positionId: shift.positionId ?? '', source: shift.source,
      coversPersonId: shift.coversPersonId ?? '', note: shift.note ?? '',
    }
    : { workDate, ...BLANK }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = (name) => (event) => setForm((current) => ({ ...current, [name]: event.target.value }))

  const useTemplate = (event) => {
    const template = setup.templates.find((row) => row.id === event.target.value)
    if (template) {
      setForm((current) => ({ ...current, startTime: template.startTime, endTime: template.endTime, breakMinutes: template.breakMinutes, positionId: template.positionId ?? current.positionId }))
    }
  }

  async function send(path, method, body) {
    setBusy(true)
    setError(null)
    try {
      await api(path, { method, body })
      onSaved()
    } catch (err) {
      setError(refusalText(err.message))
    } finally {
      setBusy(false)
    }
  }

  const submit = (event) => {
    event.preventDefault()
    const body = {
      ...form, breakMinutes: Number(form.breakMinutes), employmentId: form.employmentId || null,
      positionId: form.positionId || null, coversPersonId: form.coversPersonId || null, note: form.note || null,
    }
    if (shift) send(`/api/shifts/${shift.id}`, 'PATCH', { version: shift.version, ...body })
    else send('/api/shifts', 'POST', { businessId, branchId, ...body })
  }
  const remove = () => send(`/api/shifts/${shift.id}`, 'DELETE', { version: shift.version })

  return (
    <Modal open title={shift ? 'แก้กะ' : 'เพิ่มกะ'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        {shift?.status === 'PUBLISHED' && <p className="rounded-lg bg-amber-100 px-3 py-2 text-xs text-amber-900">กะนี้เผยแพร่แล้ว พนักงานเห็นการแก้ทันที</p>}
        {!shift && setup.templates.length > 0 && (
          <Field label="ใช้แม่แบบ">
            <select className="input w-full" defaultValue="" onChange={useTemplate}>
              <option value="">ไม่ใช้แม่แบบ</option>
              {setup.templates.map((row) => <option key={row.id} value={row.id}>{row.name} {row.startTime}–{row.endTime}</option>)}
            </select>
          </Field>
        )}
        <Field label="พนักงาน" hint="เว้นว่างได้ เป็นกะว่าง">
          <select className="input w-full" value={form.employmentId} onChange={set('employmentId')}>
            <option value="">กะว่าง (ยังไม่มีคน)</option>
            {setup.staff.map((row) => <option key={row.employmentId} value={row.employmentId}>{row.displayName} · {TERM_LABELS[row.term]}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="วันที่เริ่มกะ"><input className="input w-full" type="date" required value={form.workDate} onChange={set('workDate')} /></Field>
          <Field label="พัก (นาที)"><input className="input w-full" type="number" min="0" max="720" value={form.breakMinutes} onChange={set('breakMinutes')} /></Field>
          <Field label="เริ่ม"><input className="input w-full" type="time" required value={form.startTime} onChange={set('startTime')} /></Field>
          <Field label="เลิก" hint={form.endTime <= form.startTime ? 'ข้ามเที่ยงคืน (วันถัดไป)' : undefined}><input className="input w-full" type="time" required value={form.endTime} onChange={set('endTime')} /></Field>
        </div>
        <Field label="ตำแหน่ง">
          <select className="input w-full" value={form.positionId} onChange={set('positionId')}>
            <option value="">ไม่ระบุ</option>
            {setup.positions.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select>
        </Field>
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={form.source === 'EXTRA'} onChange={(event) => setForm((current) => ({ ...current, source: event.target.checked ? 'EXTRA' : 'PLANNED' }))} />
          กะเสริม (นอกตารางปกติ)
        </label>
        <Field label="มาแทนใคร">
          <select className="input w-full" value={form.coversPersonId} onChange={set('coversPersonId')}>
            <option value="">ไม่ได้มาแทน</option>
            {setup.staff.filter((row) => row.employmentId !== form.employmentId).map((row) => <option key={row.personId} value={row.personId}>{row.displayName}</option>)}
          </select>
        </Field>
        <Field label="หมายเหตุ"><input className="input w-full" maxLength={300} value={form.note} onChange={set('note')} /></Field>
        {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        <div className="flex justify-between gap-2">
          <span>{shift && <button type="button" className="btn text-red-700" disabled={busy} onClick={remove}>{shift.status === 'DRAFT' ? 'ลบร่าง' : 'ยกเลิกกะ'}</button>}</span>
          <span className="flex gap-2">
            <button type="button" className="btn" onClick={onClose}>ปิด</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>บันทึก{shift?.status === 'PUBLISHED' ? '' : 'ร่าง'}</button>
          </span>
        </div>
      </form>
    </Modal>
  )
}

function Week({ setup, businessId, branchId }) {
  const [monday, setMonday] = useState(() => weekStart(localDate(new Date(), setup.policy.timezone)))
  const range = { businessId, branchId, from: monday, to: addDays(monday, 6) }
  const list = useFetch(`/api/shifts?${new URLSearchParams(range)}`)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)

  async function act(path, body, describe) {
    setBusy(true)
    setNotice(null)
    try {
      setNotice({ text: describe(await api(path, { method: 'POST', body })) })
      list.reload()
    } catch (err) {
      setNotice({ error: true, text: refusalText(err.message) })
    } finally {
      setBusy(false)
    }
  }

  const publish = () => act('/api/shifts/publish', range, (result) => `เผยแพร่แล้ว ${result.published} กะ`)
  const copy = () => act('/api/shifts/copy-week', { businessId, branchId, fromWeek: addDays(monday, -7), toWeek: monday }, (result) => {
    const skipped = result.skipped.length ? ` ข้าม ${result.skipped.length} กะของคนที่ไม่ได้ทำงานแล้ว` : ''
    return `คัดลอกเป็นร่าง ${result.created} กะ${skipped}`
  })

  const data = list.data
  const drafts = data?.shifts.filter((row) => row.status === 'DRAFT').length ?? 0
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn" aria-label="สัปดาห์ก่อน" onClick={() => setMonday(addDays(monday, -7))}><ChevronLeft size={16} aria-hidden /></button>
        <span className="text-sm font-bold">{thaiDate(monday, { day: 'numeric', month: 'short' })} – {thaiDate(addDays(monday, 6), { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        <button type="button" className="btn" aria-label="สัปดาห์ถัดไป" onClick={() => setMonday(addDays(monday, 7))}><ChevronRight size={16} aria-hidden /></button>
        {data?.canManage && (
          <span className="ml-auto flex flex-wrap gap-2">
            <button type="button" className="btn" disabled={busy} onClick={copy}>คัดลอกสัปดาห์ก่อน</button>
            <button type="button" className="btn btn-primary" disabled={busy || !drafts} onClick={publish}>เผยแพร่ {drafts} กะ</button>
          </span>
        )}
      </div>
      {drafts > 0 && <p className="text-[11px] text-muted">พนักงานยังไม่เห็นกะที่เป็นฉบับร่าง</p>}
      {notice && <p role={notice.error ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-xs ${notice.error ? 'bg-red-100 text-red-900' : 'bg-emerald-100 text-emerald-900'}`}>{notice.text}</p>}
      {list.error && <ErrorState title="โหลดตารางกะไม่ได้" detail={refusalText(list.error)} retry={list.reload} />}
      {!data && !list.error && <LoadingCard />}
      {data && days.map((day) => {
        const rows = data.shifts.filter((row) => row.workDate === day)
        return (
          <Card key={day}>
            <SectionTitle>{thaiDate(day)}{day === data.today ? ' · วันนี้' : ''}</SectionTitle>
            {!rows.length && <p className="text-xs text-muted">ไม่มีกะ</p>}
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {rows.map((row) => {
                const content = (
                  <>
                    <span className="flex justify-between gap-2">
                      <b>{row.name ?? 'กะว่าง'}</b>
                      <span className="whitespace-nowrap tabular-nums">{row.startTime}–{row.endTime}</span>
                    </span>
                    <span className="mt-1 block text-[11px] text-muted">
                      {[row.position, row.source === 'EXTRA' && 'กะเสริม', row.coversPersonId && 'มาแทน', row.status === 'DRAFT' && 'ฉบับร่าง', row.note].filter(Boolean).join(' · ')}
                    </span>
                  </>
                )
                const style = `block w-full rounded-xl border p-3 text-left text-xs ${row.status === 'DRAFT' ? 'border-dashed border-amber-500 bg-amber-50' : 'border-[var(--border)] bg-white/70'}`
                return (
                  <li key={row.id} data-testid="schedule-shift">
                    {data.canManage
                      ? <button type="button" className={style} onClick={() => setDraft({ shift: row })}>{content}</button>
                      : <div className={style}>{content}</div>}
                  </li>
                )
              })}
            </ul>
            {data.canManage && (
              <button type="button" className="btn mt-2 inline-flex items-center gap-1" onClick={() => setDraft({ workDate: day })} aria-label={`เพิ่มกะวัน${thaiDate(day)}`}><Plus size={14} aria-hidden /> เพิ่มกะ</button>
            )}
          </Card>
        )
      })}
      {draft && <ShiftForm draft={draft} setup={setup} businessId={businessId} branchId={branchId} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); setNotice(null); list.reload() }} />}
    </div>
  )
}

export default function ShiftSchedulePage() {
  return (
    <ShiftsFrame title="ตารางกะ" subtitle="หนึ่งแถวคือกะของหนึ่งคน กะข้ามเที่ยงคืนนับเป็นของวันที่เริ่ม">
      {({ setup, businessId, branchId }) => <Week key={branchId} setup={setup} businessId={businessId} branchId={branchId} />}
    </ShiftsFrame>
  )
}
