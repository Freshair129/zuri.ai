'use client'

// @req FR-315 — the manager's settings: grace and timing per Branch, positions,
//   shift templates and each person's working term.
// @spec ADR-132
// @tested tests/unit/shifts/shifts-labels.test.js
import { useState } from 'react'
import { Card, Field, SectionTitle } from '@/components/ui'
import { api } from '@/modules/project-manager/components/useApi'
import { STAFF_WORK_TERMS } from '@/lib/validation/enums'
import ShiftsFrame from './shared'
import { refusalText, TERM_LABELS } from './labels'

const NUMBERS = [
  ['graceMinutes', 'ผ่อนผันมาสาย (นาที)', 60],
  ['earlyClockInMinutes', 'เข้าก่อนกะได้ (นาที)', 240],
  ['endingSoonMinutes', 'เตือนใกล้หมดกะ (นาที)', 240],
]

function Settings({ setup, businessId, branchId, reloadSetup }) {
  const [policy, setPolicy] = useState(() => ({ timezone: setup.policy.timezone, ...Object.fromEntries(NUMBERS.map(([key]) => [key, setup.policy[key]])) }))
  const [position, setPosition] = useState('')
  const [template, setTemplate] = useState({ name: '', startTime: '09:00', endTime: '17:00', breakMinutes: 60, positionId: '' })
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)

  async function send(path, method, body, done, after) {
    setBusy(true)
    setNotice(null)
    try {
      await api(path, { method, body })
      after?.()
      setNotice({ text: done })
      reloadSetup()
    } catch (err) {
      setNotice({ error: true, text: refusalText(err.message) })
    } finally {
      setBusy(false)
    }
  }

  const savePolicy = (event) => {
    event.preventDefault()
    const body = { businessId, branchId, timezone: policy.timezone, ...Object.fromEntries(NUMBERS.map(([key]) => [key, Number(policy[key])])) }
    send('/api/shifts/policy', 'PUT', body, 'บันทึกกติกาแล้ว')
  }
  const addPosition = (event) => {
    event.preventDefault()
    send('/api/shifts/positions', 'POST', { businessId, name: position }, 'เพิ่มตำแหน่งแล้ว', () => setPosition(''))
  }
  const addTemplate = (event) => {
    event.preventDefault()
    const body = { businessId, branchId, ...template, breakMinutes: Number(template.breakMinutes), positionId: template.positionId || null }
    send('/api/shifts/templates', 'POST', body, 'เพิ่มแม่แบบแล้ว', () => setTemplate((current) => ({ ...current, name: '' })))
  }
  const archive = (row) => send(`/api/shifts/templates/${row.id}`, 'PATCH', { version: row.version, status: 'ARCHIVED' }, 'เก็บแม่แบบแล้ว')
  const setTerm = (personId, term) => send('/api/shifts/terms', 'PUT', { businessId, personId, term }, 'บันทึกแล้ว')
  const field = (setter, name) => (event) => setter((current) => ({ ...current, [name]: event.target.value }))

  return (
    <div className="space-y-4">
      {notice && <p role={notice.error ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-xs ${notice.error ? 'bg-red-100 text-red-900' : 'bg-emerald-100 text-emerald-900'}`}>{notice.text}</p>}
      <Card>
        <SectionTitle caption="ใช้กับสาขาที่เลือก">กติกาเวลา</SectionTitle>
        <form onSubmit={savePolicy} className="grid gap-2 sm:grid-cols-4">
          {NUMBERS.map(([key, label, max]) => (
            <Field key={key} label={label}><input className="input w-full" type="number" min="0" max={max} required value={policy[key]} onChange={field(setPolicy, key)} /></Field>
          ))}
          <Field label="เขตเวลา"><input className="input w-full" required value={policy.timezone} onChange={field(setPolicy, 'timezone')} /></Field>
          <div className="sm:col-span-4"><button type="submit" className="btn btn-primary" disabled={busy}>บันทึกกติกา</button></div>
        </form>
      </Card>
      <Card>
        <SectionTitle caption="ชื่อตำแหน่งไม่ได้ให้สิทธิ์เข้าระบบ">ตำแหน่งงาน</SectionTitle>
        <p className="mb-2 text-xs">{setup.positions.map((row) => row.name).join(' · ') || 'ยังไม่มีตำแหน่ง'}</p>
        <form onSubmit={addPosition} className="flex flex-wrap gap-2">
          <input className="input" aria-label="ชื่อตำแหน่งใหม่" required maxLength={60} value={position} onChange={(event) => setPosition(event.target.value)} placeholder="เช่น บาริสต้า" />
          <button type="submit" className="btn" disabled={busy}>เพิ่มตำแหน่ง</button>
        </form>
      </Card>
      <Card>
        <SectionTitle>แม่แบบกะ</SectionTitle>
        <ul className="mb-3 space-y-1 text-xs">
          {setup.templates.map((row) => (
            <li key={row.id} className="flex items-center gap-2">
              <b>{row.name}</b> <span className="tabular-nums">{row.startTime}–{row.endTime}</span> <span className="text-muted">พัก {row.breakMinutes} นาที</span>
              <button type="button" className="underline" disabled={busy} onClick={() => archive(row)}>เลิกใช้</button>
            </li>
          ))}
        </ul>
        <form onSubmit={addTemplate} className="grid gap-2 sm:grid-cols-5">
          <Field label="ชื่อแม่แบบ"><input className="input w-full" required maxLength={60} value={template.name} onChange={field(setTemplate, 'name')} placeholder="เช่น เช้า" /></Field>
          <Field label="เริ่ม"><input className="input w-full" type="time" required value={template.startTime} onChange={field(setTemplate, 'startTime')} /></Field>
          <Field label="เลิก"><input className="input w-full" type="time" required value={template.endTime} onChange={field(setTemplate, 'endTime')} /></Field>
          <Field label="พัก (นาที)"><input className="input w-full" type="number" min="0" max="720" value={template.breakMinutes} onChange={field(setTemplate, 'breakMinutes')} /></Field>
          <Field label="ตำแหน่ง">
            <select className="input w-full" value={template.positionId} onChange={field(setTemplate, 'positionId')}>
              <option value="">ไม่ระบุ</option>
              {setup.positions.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </Field>
          <div className="sm:col-span-5"><button type="submit" className="btn" disabled={busy}>เพิ่มแม่แบบ</button></div>
        </form>
      </Card>
      <Card>
        <SectionTitle caption="ใช้เป็นป้ายบนกะ ข้อมูลการจ้างอยู่ที่รายชื่อบุคลากร">พนักงานประจำ พาร์ตไทม์ ชั่วคราว</SectionTitle>
        {!setup.staff.length && <p className="text-xs text-muted">ยังไม่มีพนักงาน เพิ่มการจ้างงานที่หน้าทีมงานและบุคลากรก่อน</p>}
        <ul className="grid gap-2 sm:grid-cols-2">
          {setup.staff.map((row) => (
            <li key={row.employmentId} className="flex items-center justify-between gap-2 text-xs">
              <span>{row.displayName}</span>
              <select className="input" aria-label={`ประเภทของ ${row.displayName}`} value={row.term} disabled={busy} onChange={(event) => setTerm(row.personId, event.target.value)}>
                {STAFF_WORK_TERMS.map((term) => <option key={term} value={term}>{TERM_LABELS[term]}</option>)}
              </select>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}

export default function ShiftSettingsPage() {
  return (
    <ShiftsFrame title="ตั้งค่ากะ" subtitle="กติกา ตำแหน่ง แม่แบบ และประเภทพนักงาน" managerOnly>
      {(props) => <Settings key={props.branchId} {...props} />}
    </ShiftsFrame>
  )
}
