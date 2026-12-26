'use client'

// @req FR-309 — the Branch's bookable resources, closures and service hours.
// @spec ADR-130
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { useEffect, useState } from 'react'
import { Card, EmptyState, ErrorState, Field, SectionTitle } from '@/components/ui'
import { BOOKABLE_RESOURCE_KINDS, POOL_RESOURCE_KINDS } from '@/lib/validation/enums'
import BookingScreen from '@/modules/booking/components/BookingScreen'
import {
  bangkokDate, bangkokTime, minuteToTime, serviceWindow, thaiError, useSubmit,
} from '@/modules/booking/components/booking-client'
import { api, LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'

const KIND_TEXT = { ZONE: 'โซน', ROOM: 'ห้อง', TABLE: 'โต๊ะ', EXTRA_SEAT: 'เก้าอี้เสริม', EXTRA_TABLE: 'โต๊ะเสริม' }
const PARENT_KINDS = { ROOM: ['ZONE'], TABLE: ['ZONE', 'ROOM'] }
const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์']
const BLANK = { code: '', name: '', kind: 'TABLE', parentResourceId: '', quantity: 1, seatsPerUnit: 4, maxExtraSeats: 0 }

function AddBranch({ business, onAdded }) {
  const [name, setName] = useState('')
  const submit = useSubmit()
  const add = (event) => {
    event.preventDefault()
    submit.run(async () => {
      try {
        await api('/api/scope', { method: 'POST', body: { entity: 'branch', data: { businessId: business.id, tenantId: business.tenantId, name } } })
        setName('')
        await onAdded()
      } catch (failure) {
        submit.fail(failure)
      }
    })
  }
  return (
    <Card>
      <SectionTitle caption="การจองและคิวแยกกันตามสาขา">เพิ่มสาขา</SectionTitle>
      <form onSubmit={add}>
        <Field label="ชื่อสาขา"><input className="input w-full" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {submit.error && <p role="alert" className="mb-2 text-xs text-red-700">{submit.error}</p>}
        <button type="submit" className="btn btn-primary" disabled={submit.busy}>เพิ่มสาขา</button>
      </form>
    </Card>
  )
}

function ResourceRow({ resource, block, parentName, business, onChanged }) {
  const submit = useSubmit()
  const act = (work) => submit.run(async () => {
    try {
      await work()
    } catch (failure) {
      submit.fail(failure)
    }
    await onChanged()
  })
  const close = () => {
    const reason = window.prompt(`ปิดใช้ ${resource.name} เพราะอะไร`, 'ชำรุด')
    if (!reason?.trim()) return
    act(() => api(`/api/booking/resources/${resource.id}/blocks`, {
      method: 'POST', body: { quantity: resource.quantity, reason: reason.trim(), startAt: new Date().toISOString() },
    }))
  }
  const reopen = () => act(() => api(`/api/booking/blocks/${block.id}/end`, { method: 'POST', body: { version: block.version } }))
  const setStatus = (status) => {
    if (status === 'ARCHIVED' && !window.confirm(`เก็บถาวร ${resource.name}?`)) return
    act(() => api(`/api/booking/resources/${resource.id}`, { method: 'PATCH', body: { version: resource.version, status } }))
  }
  const archived = resource.status === 'ARCHIVED'
  return (
    <li className="border-t border-[var(--border)] py-2 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <div className={`min-w-0 flex-1 text-xs ${archived ? 'opacity-50' : ''}`}>
          <p className="text-sm font-bold">{resource.name} <span className="text-[10px] font-normal text-muted">{resource.code}</span></p>
          <p className="text-muted">
            {KIND_TEXT[resource.kind]}
            {parentName ? ` ใน ${parentName}` : ''}
            {resource.kind === 'TABLE' ? ` · ${resource.seatsPerUnit} ที่นั่ง · เสริมได้ ${resource.maxExtraSeats}` : ''}
            {POOL_RESOURCE_KINDS.includes(resource.kind) ? ` · ${resource.quantity} ชิ้น` : ''}
            {archived ? ' · เก็บถาวร' : ''}
          </p>
          {block && <p className="font-bold text-red-700">ปิดใช้: {block.reason} (ตั้งแต่ {bangkokDate(block.startAt)} {bangkokTime(block.startAt)})</p>}
        </div>
        {!archived && (block
          ? <button type="button" className="btn" disabled={submit.busy} onClick={reopen}>เปิดใช้อีกครั้ง</button>
          : <button type="button" className="btn" disabled={submit.busy} onClick={close}>ปิดชั่วคราว</button>)}
        <button type="button" className="btn" disabled={submit.busy} onClick={() => setStatus(archived ? 'ACTIVE' : 'ARCHIVED')}>
          {archived ? 'นำกลับมา' : 'เก็บถาวร'}
        </button>
      </div>
      {submit.error && <p role="alert" className="mt-1 text-xs text-red-700">{submit.error}</p>}
    </li>
  )
}

function Resources({ business, branch }) {
  const where = `businessId=${business.id}&branchId=${branch.id}`
  const resources = useFetch(`/api/booking/resources?${where}`)
  const blocks = useFetch(`/api/booking/blocks?${where}`)
  const [form, setForm] = useState(BLANK)
  const submit = useSubmit()
  const rows = resources.data ?? []
  const byId = new Map(rows.map((row) => [row.id, row]))
  const parents = rows.filter((row) => row.status === 'ACTIVE' && PARENT_KINDS[form.kind]?.includes(row.kind))
  const pool = POOL_RESOURCE_KINDS.includes(form.kind)
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value })
  const reload = async () => { await Promise.all([resources.reload(), blocks.reload()]) }

  const add = (event) => {
    event.preventDefault()
    submit.run(async () => {
      try {
        await api('/api/booking/resources', {
          method: 'POST',
          body: {
            businessId: business.id, branchId: branch.id, code: form.code, name: form.name, kind: form.kind,
            parentResourceId: PARENT_KINDS[form.kind] && form.parentResourceId ? form.parentResourceId : null,
            quantity: pool ? Number(form.quantity) : 1,
            seatsPerUnit: form.kind === 'TABLE' ? Number(form.seatsPerUnit) : 0,
            maxExtraSeats: form.kind === 'TABLE' ? Number(form.maxExtraSeats) : 0,
          },
        })
        setForm({ ...BLANK, kind: form.kind, parentResourceId: form.parentResourceId, seatsPerUnit: form.seatsPerUnit })
        await resources.reload()
      } catch (failure) {
        submit.fail(failure)
      }
    })
  }

  return (
    <Card>
      <SectionTitle caption="โซนมีห้องและโต๊ะ ห้องมีโต๊ะ เก้าอี้และโต๊ะเสริมนับเป็นจำนวน">โต๊ะ ห้อง และของเสริม</SectionTitle>
      <form onSubmit={add} className="mb-3">
        <div className="grid grid-cols-3 gap-2 max-sm:grid-cols-1">
          <Field label="ประเภท">
            <select className="input w-full" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value, parentResourceId: '' })}>
              {BOOKABLE_RESOURCE_KINDS.map((value) => <option key={value} value={value}>{KIND_TEXT[value]}</option>)}
            </select>
          </Field>
          <Field label="รหัส"><input className="input w-full" required maxLength={32} value={form.code} onChange={set('code')} placeholder="เช่น A1" /></Field>
          <Field label="ชื่อ"><input className="input w-full" required maxLength={120} value={form.name} onChange={set('name')} placeholder="เช่น โต๊ะ A1" /></Field>
          {PARENT_KINDS[form.kind] && (
            <Field label="อยู่ใน">
              <select className="input w-full" value={form.parentResourceId} onChange={set('parentResourceId')}>
                <option value="">— ไม่ระบุ —</option>
                {parents.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select>
            </Field>
          )}
          {form.kind === 'TABLE' && <Field label="ที่นั่ง"><input type="number" min="0" className="input w-full" value={form.seatsPerUnit} onChange={set('seatsPerUnit')} /></Field>}
          {form.kind === 'TABLE' && <Field label="เก้าอี้เสริมได้"><input type="number" min="0" className="input w-full" value={form.maxExtraSeats} onChange={set('maxExtraSeats')} /></Field>}
          {pool && <Field label="จำนวนที่มี"><input type="number" min="1" className="input w-full" value={form.quantity} onChange={set('quantity')} /></Field>}
        </div>
        {submit.error && <p role="alert" className="mb-2 text-xs text-red-700">{submit.error}</p>}
        <button type="submit" className="btn btn-primary" disabled={submit.busy}>เพิ่ม</button>
      </form>
      {resources.error ? <ErrorState title="โหลดรายการไม่ได้" detail={thaiError(resources.error)} retry={reload} />
        : !resources.data ? <LoadingCard />
          : !rows.length ? <EmptyState title="ยังไม่มีโต๊ะหรือห้อง" />
            : (
              <ul>
                {rows.map((row) => (
                  <ResourceRow
                    key={row.id} resource={row} business={business} onChanged={reload}
                    block={blocks.data?.find((entry) => entry.resourceId === row.id && new Date(entry.startAt) <= new Date())}
                    parentName={byId.get(row.parentResourceId)?.name}
                  />
                ))}
              </ul>
            )}
    </Card>
  )
}

const closedDay = () => ({ open: false, opens: '10:00', closes: '22:00' })

function Hours({ business, branch }) {
  const hours = useFetch(`/api/booking/service-hours?businessId=${business.id}&branchId=${branch.id}`)
  const [limited, setLimited] = useState(false)
  const [week, setWeek] = useState(() => DAYS.map(closedDay))
  const [saved, setSaved] = useState(false)
  const submit = useSubmit()

  useEffect(() => {
    if (!hours.data) return
    const weekly = hours.data.filter((row) => !row.serviceDay)
    setLimited(weekly.length > 0)
    setWeek(DAYS.map((_, weekday) => {
      const row = weekly.find((entry) => entry.weekday === weekday && !entry.closed)
      return row ? { open: true, opens: minuteToTime(row.opensMinute), closes: minuteToTime(row.closesMinute) } : closedDay()
    }))
  }, [hours.data])

  const change = (index, patch) => { setSaved(false); setWeek(week.map((day, i) => (i === index ? { ...day, ...patch } : day))) }

  const save = (event) => {
    event.preventDefault()
    submit.run(async () => {
      // Single-date rows are kept as they are; this screen edits the week.
      const dated = hours.data.filter((row) => row.serviceDay)
        .map(({ serviceDay, opensMinute, closesMinute, closed }) => ({ serviceDay, opensMinute, closesMinute, closed }))
      const weekly = limited
        ? week.map((day, weekday) => (day.open ? { weekday, ...serviceWindow(day.opens, day.closes) } : { weekday, closed: true }))
        : []
      try {
        await api('/api/booking/service-hours', { method: 'PUT', body: { businessId: business.id, branchId: branch.id, rows: [...dated, ...weekly] } })
        setSaved(true)
        await hours.reload()
      } catch (failure) {
        submit.fail(failure)
      }
    })
  }

  return (
    <Card>
      <SectionTitle caption="เวลาปิดที่น้อยกว่าเวลาเปิดหมายถึงข้ามเที่ยงคืน">เวลาเปิดให้จอง</SectionTitle>
      {hours.error ? <ErrorState title="โหลดเวลาเปิดไม่ได้" detail={thaiError(hours.error)} retry={hours.reload} />
        : !hours.data ? <LoadingCard />
          : (
            <form onSubmit={save}>
              <label className="mb-3 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={limited} onChange={(e) => { setSaved(false); setLimited(e.target.checked) }} />
                จำกัดเวลาที่จองได้ (ไม่เลือก = จองได้ตลอดเวลา)
              </label>
              {limited && week.map((day, index) => (
                <div key={DAYS[index]} className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                  <label className="flex w-28 items-center gap-2">
                    <input type="checkbox" checked={day.open} onChange={(e) => change(index, { open: e.target.checked })} />
                    {DAYS[index]}
                  </label>
                  {day.open ? (
                    <>
                      <input type="time" className="input !w-36" required aria-label={`เวลาเปิดวัน${DAYS[index]}`} value={day.opens} onChange={(e) => change(index, { opens: e.target.value })} />
                      –
                      <input type="time" className="input !w-36" required aria-label={`เวลาปิดวัน${DAYS[index]}`} value={day.closes} onChange={(e) => change(index, { closes: e.target.value })} />
                    </>
                  ) : <span className="text-muted">ปิด</span>}
                </div>
              ))}
              {submit.error && <p role="alert" className="mb-2 text-xs text-red-700">{submit.error}</p>}
              {saved && <p role="status" className="mb-2 text-xs font-bold text-green-700">บันทึกเวลาเปิดแล้ว</p>}
              <button type="submit" className="btn btn-primary" disabled={submit.busy}>บันทึกเวลาเปิด</button>
            </form>
          )}
    </Card>
  )
}

export default function BookingSetupPage() {
  return (
    <BookingScreen title="โต๊ะและเวลาเปิด" modules={['reservations', 'walkInQueue']} allowNoBranch>
      {({ business, branch, reloadBranches }) => (branch ? (
        <div key={branch.id} className="grid grid-cols-2 items-start gap-4 max-lg:grid-cols-1">
          <Resources business={business} branch={branch} />
          <Hours business={business} branch={branch} />
        </div>
      ) : <AddBranch business={business} onAdded={reloadBranches} />)}
    </BookingScreen>
  )
}
