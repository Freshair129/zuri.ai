'use client'

// @req FR-311, FR-312, FR-313, FR-314 — one screen for the floor staff: the live
//   plan of a Branch with table states and staff on duty, and a separate edit
//   mode that works on a draft until it is published.
// @spec ADR-131 (one product, two views; this is the POS / tablet view)
// @tested tests/e2e/fr311-restaurant-floor.spec.js

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/modules/project-manager/components/useApi'
import { ELEMENT_TYPES, PALETTE, snapToWall } from '../domain/floor-plan'
import { TABLE_STATES } from '../domain/floor-state'
import { duplicateElement, patchElement, placeElement, removeElement, newKey } from './editor-ops'
import EditorPanel from './EditorPanel'
import LivePanel from './LivePanel'
import PlanCanvas from './PlanCanvas'
import { usePlanEditor } from './usePlanEditor'

const POLL_MS = 30000
const time = (value) => new Date(value).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })
const MESSAGES = {
  TABLE_OCCUPIED: 'โต๊ะนี้มีลูกค้านั่งอยู่',
  RESOURCE_UNAVAILABLE: 'โต๊ะนี้ถูกจองหรือกันไว้ในช่วงเวลานี้',
  SESSION_CHANGED: 'มีเครื่องอื่นแก้โต๊ะนี้แล้ว ลองอีกครั้ง',
  FLOOR_DRAFT_CHANGED: 'มีคนอื่นแก้ฉบับร่างนี้ โหลดใหม่ก่อนแก้ต่อ',
  FLOOR_PLAN_INVALID: 'ยังเผยแพร่ไม่ได้ ดูรายการตรวจผัง',
  RESOURCE_HAS_ALLOCATIONS: 'ย้ายโต๊ะไปโซนอื่นไม่ได้ เพราะมีการจองค้างอยู่',
  ASSIGNMENT_OVERLAPS: 'พนักงานคนนี้ถูกจัดช่วงเวลานี้ไว้แล้ว',
  PERSON_NOT_ASSIGNABLE: 'พนักงานคนนี้ไม่ได้ทำงานที่สาขานี้แล้ว',
  RESERVATION_ENDED: 'เลยเวลาการจองนี้แล้ว',
  MODULE_DISABLED: 'Business นี้ยังไม่เปิดใช้งานโต๊ะและผังร้าน',
}
const say = (error) => MESSAGES[error.message] ?? error.message

export default function FloorConsole({ businessId }) {
  const [branches, setBranches] = useState(null)
  const [branchId, setBranchId] = useState('')
  const [error, setError] = useState(null)

  useEffect(() => {
    let live = true
    api(`/api/restaurant/floor?businessId=${encodeURIComponent(businessId)}`)
      .then((data) => {
        if (!live) return
        setBranches(data.branches)
        const saved = window.localStorage.getItem(`restaurant.branch.${businessId}`)
        setBranchId(data.branches.some((row) => row.id === saved) ? saved : data.branches[0]?.id ?? '')
      })
      .catch((failure) => live && setError(say(failure)))
    return () => { live = false }
  }, [businessId])

  if (error) return <p role="alert" className="card p-4 text-sm">{error}</p>
  if (!branches) return <p className="card p-4 text-sm">กำลังโหลดผังร้าน…</p>
  if (!branchId) return <p className="card p-4 text-sm">ยังไม่มีสาขา เพิ่มสาขาก่อนสร้างผังร้าน</p>
  const picker = branches.length > 1 && (
    <select aria-label="สาขา" className="input min-h-[48px] w-auto" value={branchId}
      onChange={(event) => { setBranchId(event.target.value); window.localStorage.setItem(`restaurant.branch.${businessId}`, event.target.value) }}>
      {branches.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select>
  )
  return <Floor key={branchId} businessId={businessId} branchId={branchId} picker={picker} branchName={branches.find((row) => row.id === branchId)?.name} />
}

function Floor({ businessId, branchId, picker, branchName }) {
  const [view, setView] = useState(null)
  const [assignable, setAssignable] = useState([])
  const [editing, setEditing] = useState(false)
  const [floorKey, setFloorKey] = useState(null)
  const [selected, setSelected] = useState(null)
  const [picking, setPicking] = useState(null)
  const [placing, setPlacing] = useState(null)
  const [filter, setFilter] = useState(null)
  const [showStaff, setShowStaff] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [help, setHelp] = useState(false)
  const [query, setQuery] = useState('')
  // A tablet has no room for the back-office chrome around the plan, so the
  // floor opens full screen there; the button brings the menus back.
  const [full, setFull] = useState(() => window.innerWidth < 1280)
  const search = useRef(null)
  const editor = usePlanEditor({ businessId, branchId })
  const where = { businessId, branchId }
  const params = `?businessId=${encodeURIComponent(businessId)}&branchId=${encodeURIComponent(branchId)}`

  const refresh = useCallback(async () => {
    const [next, staff] = await Promise.all([api(`/api/restaurant/floor${params}`), api(`/api/restaurant/staff${params}`)])
    setView(next)
    setAssignable(staff.assignable)
  }, [params])

  useEffect(() => {
    refresh().catch((error) => setNotice({ text: say(error), bad: true }))
    const timer = setInterval(() => refresh().catch(() => {}), POLL_MS)
    return () => clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(null), notice.bad ? 8000 : 4000)
    return () => clearTimeout(timer)
  }, [notice])

  const inEdit = editing && Boolean(editor.doc)
  const doc = inEdit ? editor.doc : view?.plan?.doc
  const floor = doc?.floors.find((row) => row.key === floorKey) ?? doc?.floors[0]
  const elements = useMemo(() => (doc && floor ? doc.elements.filter((row) => row.floorKey === floor.key) : []), [doc, floor])
  const byResource = useMemo(() => new Map((view?.plan?.doc.elements ?? []).filter((row) => row.resourceId).map((row) => [row.resourceId, row])), [view])

  /** Run one change against the server, then read the floor again. */
  const act = async (call, done) => {
    setBusy(true)
    try {
      const result = await call()
      await refresh()
      if (done) setNotice({ text: typeof done === 'function' ? done(result) : done })
      return result
    } catch (error) {
      setNotice({ text: say(error), bad: true })
      await refresh().catch(() => {})
      return null
    } finally {
      setBusy(false)
    }
  }

  const tableNames = (ids) => ids.map((id) => view.resources.find((row) => row.id === id)?.name).filter(Boolean).join(' + ')
  const openSession = async (body, done) => {
    const result = await act(() => api('/api/restaurant/sessions', { method: 'POST', body: { ...where, ...body } }), done)
    if (result) setPicking(null)
  }
  const actions = {
    busy,
    assignable,
    open: (body) => openSession(body, `เปิด ${tableNames(body.items.slice(0, 1).map((item) => item.resourceId))} แล้ว`),
    seatReservation: (row) => openSession({ reservationId: row.id }, `${row.contactName} เข้านั่งแล้ว`),
    startPick: (next) => setPicking(next),
    cancelPick: () => setPicking(null),
    confirmPick: ({ partySize }) => {
      const items = picking.ids.map((resourceId) => ({ resourceId }))
      if (picking.kind === 'move') {
        act(() => api(`/api/restaurant/sessions/${picking.session.id}`, { method: 'PATCH', body: { version: picking.session.version, action: 'move', items } }), 'ย้ายโต๊ะแล้ว')
          .then((result) => result && setPicking(null))
        return
      }
      const source = picking.kind === 'reservation' ? { reservationId: picking.id } : picking.kind === 'queue' ? { queueTicketId: picking.id } : {}
      openSession({ ...source, items, partySize }, `เปิด ${tableNames(picking.ids)} แล้ว`)
    },
    session: (session, body) => act(
      () => api(`/api/restaurant/sessions/${session.id}`, { method: 'PATCH', body: { version: session.version, ...body } }),
      (result) => (body.action === 'extend'
        ? `ขยายถึง ${time(result.expectedEndAt)}${result.affectedReservationIds?.length ? ` · กระทบการจอง ${result.affectedReservationIds.length} รายการ` : ''}`
        : { close: 'ลูกค้าลุกแล้ว รอเก็บโต๊ะ', clear: 'เก็บโต๊ะเสร็จ พร้อมรับลูกค้า' }[body.action]),
    ),
    assign: (body) => act(() => api('/api/restaurant/staff', { method: 'POST', body: { ...where, ...body } }), 'มอบหมายแล้ว'),
    unassign: (id) => act(() => api(`/api/restaurant/staff/${id}`, { method: 'DELETE' }), 'เอาออกแล้ว'),
    selectResource: (resourceId) => {
      const element = byResource.get(resourceId)
      if (element) { setFloorKey(element.floorKey); setSelected(element.key) }
    },
  }

  const select = (element) => {
    if (picking && !inEdit) {
      if (element?.type !== 'TABLE' || !element.resourceId) return
      const id = element.resourceId
      setPicking({ ...picking, ids: picking.ids.includes(id) ? picking.ids.filter((row) => row !== id) : [...picking.ids, id] })
      return
    }
    // In the live view walls and furniture are only scenery.
    setSelected(element && (inEdit || element.resourceId) ? element.key : null)
  }

  const command = (name, detail) => {
    const element = editor.doc.elements.find((row) => row.key === (detail?.key ?? selected))
    if (name === 'z') editor.undo()
    else if (name === 'y') editor.redo()
    else if (!element) return false
    else if (name === 'd') {
      const key = newKey()
      editor.change((d) => duplicateElement(d, element.key, key))
      setSelected(key)
    } else if (name === 'delete') {
      editor.change((d) => removeElement(d, element.key))
      setSelected(null)
    } else if (name === 'rotate') {
      if (ELEMENT_TYPES[element.type].onWall) return false
      editor.change((d) => patchElement(d, element.key, { rotation: (element.rotation + 90) % 360 }))
    } else if (name === 'nudge') {
      let next = { x: element.x + detail.x, y: element.y + detail.y }
      if (ELEMENT_TYPES[element.type].onWall) next = snapToWall(editor.doc, { ...element, ...next }, element.floorKey) ?? next
      setSelected(element.key)
      editor.change((d) => patchElement(d, element.key, next))
    } else return false
    return true
  }

  const place = (point) => {
    const key = newKey()
    editor.change((d) => placeElement(d, PALETTE.find((row) => row.key === placing), floor.key, point, key))
    setPlacing(null)
    setSelected(key)
  }

  const startEditing = async () => {
    setBusy(true)
    try {
      await editor.open()
      setEditing(true); setSelected(null); setPicking(null); setFilter(null)
    } catch (error) {
      setNotice({ text: say(error), bad: true })
    } finally {
      setBusy(false)
    }
  }
  const leaveEditing = () => { setEditing(false); setSelected(null); setPlacing(null) }

  const stopEditing = async () => { await editor.close(); leaveEditing(); await refresh() }

  const publish = () => setDialog({
    title: 'เผยแพร่ผังนี้',
    body: editor.check.warnings.length ? `มีคำเตือน ${editor.check.warnings.length} ข้อ หน้าร้านจะเปลี่ยนเป็นผังนี้ทันที` : 'หน้าร้านจะเปลี่ยนเป็นผังนี้ทันที',
    ok: 'เผยแพร่',
    run: async () => {
      try {
        const result = await editor.publish()
        leaveEditing()
        await refresh()
        setNotice({ text: `เผยแพร่ฉบับที่ ${result.number} แล้ว` })
      } catch (error) {
        setNotice({ text: say(error), bad: true })
        await editor.reload()
      }
    },
  })

  const discard = () => setDialog({
    title: 'ทิ้งฉบับร่าง', body: 'การแก้ทั้งหมดที่ยังไม่เผยแพร่จะหายไป หน้าร้านไม่เปลี่ยน', ok: 'ทิ้งร่าง',
    run: async () => { await editor.discard(); leaveEditing(); await refresh() },
  })

  const find = (event) => {
    event.preventDefault()
    const wanted = query.trim().toLocaleLowerCase('th')
    if (!wanted || !doc) return
    const named = doc.elements.filter((row) => row.label)
    const target = named.find((row) => row.label.toLocaleLowerCase('th') === wanted) ?? named.find((row) => row.label.toLocaleLowerCase('th').includes(wanted))
    if (!target) { setNotice({ text: `ไม่พบ ${query}`, bad: true }); return }
    setFloorKey(target.floorKey)
    select(target)
  }

  const onKeyDown = (event) => {
    if (event.target.closest?.('input, select, textarea')) return
    if (event.key === '/') { event.preventDefault(); search.current?.focus() }
    else if (event.key === '?') setHelp(true)
    else if (event.key === 'Escape') { setDialog(null); setHelp(false); setPlacing(null); setPicking(null) }
  }

  const floorStep = (step) => {
    const at = doc.floors.findIndex((row) => row.key === floor.key)
    const next = doc.floors[at + step]
    if (next) { setFloorKey(next.key); setSelected(null) }
  }

  const sublabel = (element, state) => {
    if (!state) return null
    const session = view.sessions.find((row) => row.id === state.sessionId)
    const reservation = view.reservations.find((row) => row.id === state.reservationId)
    if (session && state.state === 'BUSY') return state.overdue ? 'เกินเวลา' : time(session.expectedEndAt)
    if (reservation) return time(reservation.startAt)
    if (state.state === 'CLEARING') return 'รอเก็บ'
    return null
  }

  if (!view) return <p className="card p-4 text-sm">{notice?.text ?? 'กำลังโหลดผังร้าน…'}</p>

  const counts = {}
  for (const element of elements) {
    const state = element.type === 'TABLE' && view.states[element.resourceId]?.state
    if (state) counts[state] = (counts[state] ?? 0) + 1
  }
  const chairs = view.resources.find((row) => row.kind === 'EXTRA_SEAT' && row.status === 'ACTIVE')
  const tool = 'btn min-h-[48px]'

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div onKeyDown={onKeyDown} className={`flex flex-col overflow-hidden bg-white ${full ? 'fixed inset-0 z-[55] h-[100dvh]' : 'h-[calc(100dvh-200px)] min-h-[560px] rounded-xl border border-[var(--border)]'}`} data-testid="floor-console" data-mode={inEdit ? 'edit' : 'live'}>
      <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] p-2">
        <div className="mr-1 min-w-0">
          <h1 className="text-base font-bold leading-tight">ผังร้าน{inEdit ? ' · โหมดแก้ไข' : ''}</h1>
          <p className="text-xs text-muted">{branchName}{view.plan && !inEdit ? ` · ฉบับที่ ${view.plan.number}` : ''}</p>
        </div>
        {picker}
        {doc && <div className="flex gap-1" role="group" aria-label="ชั้น">
          {doc.floors.map((row) => <button key={row.key} type="button" className={`${tool} ${row.key === floor.key ? 'btn-primary' : ''}`} aria-pressed={row.key === floor.key} onClick={() => { setFloorKey(row.key); setSelected(null) }}>{row.name}</button>)}
        </div>}
        {doc && <form onSubmit={find} className="min-w-[140px] flex-1">
          <input ref={search} className="input min-h-[48px] w-full max-w-[260px]" aria-label="หาโต๊ะ" placeholder="หาโต๊ะ เช่น A4" value={query} onChange={(event) => setQuery(event.target.value)} />
        </form>}
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {!inEdit && doc && <button type="button" className={tool} aria-pressed={showStaff} onClick={() => setShowStaff(!showStaff)}>{showStaff ? '✓ ' : ''}พนักงาน</button>}
          {inEdit && <>
            <span className="text-xs text-muted" role="status">{{ idle: 'บันทึกร่างแล้ว', dirty: 'กำลังแก้', saving: 'กำลังบันทึก…', error: 'บันทึกไม่สำเร็จ' }[editor.saving]}</span>
            <button type="button" className={tool} disabled={!editor.canUndo} onClick={editor.undo}>ย้อนกลับ</button>
            <button type="button" className={tool} disabled={!editor.canRedo} onClick={editor.redo}>ทำซ้ำ</button>
            <button type="button" className={`${tool} text-red-700`} onClick={discard}>ทิ้งร่าง</button>
            <button type="button" className={tool} onClick={stopEditing}>กลับหน้าร้าน</button>
            <button type="button" className={`${tool} btn-primary`} disabled={editor.check.errors.length > 0 || editor.saving === 'error'} onClick={publish}>เผยแพร่ผัง</button>
          </>}
          {!inEdit && view.permissions.editFloor && <button type="button" className={tool} disabled={busy} onClick={startEditing}>{view.plan ? 'แก้ผัง' : 'สร้างผังร้าน'}</button>}
          <button type="button" className={tool} onClick={() => setFull(!full)}>{full ? 'ออกจากเต็มจอ' : 'เต็มจอ'}</button>
          <button type="button" className={`${tool} min-w-[48px]`} aria-label="วิธีใช้" onClick={() => setHelp(true)}>?</button>
        </div>
      </header>
      {editor.error && inEdit && <div role="alert" className="flex items-center justify-between gap-2 bg-red-50 px-3 py-2 text-sm text-red-800">
        {say({ message: editor.error })}<button type="button" className={tool} onClick={editor.reload}>โหลดใหม่</button>
      </div>}
      {chairs && !inEdit && <p className="border-b border-[var(--border)] px-3 py-1 text-xs">เก้าอี้เสริมทั้งหมด {chairs.quantity} ตัว</p>}
      {!doc ? (
        <div className="grid flex-1 place-content-center gap-2 p-6 text-center">
          <p className="font-bold">ยังไม่มีผังร้านที่เผยแพร่</p>
          <p className="text-sm text-muted">{view.permissions.editFloor ? 'กด "สร้างผังร้าน" แล้ววางโต๊ะ ผนัง และโซน จากนั้นเผยแพร่' : 'ให้ผู้จัดการร้านสร้างและเผยแพร่ผังก่อน'}</p>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <PlanCanvas
              doc={doc} floorKey={floor.key} editing={inEdit} selected={selected} picking={picking?.ids}
              states={view.states} staff={view.staff} showStaff={showStaff} sublabel={sublabel} filter={filter} placing={placing}
              onSelect={select} onPlace={place} onCommand={command} onFloorStep={floorStep}
              onDragStart={editor.beginGesture} onDragEnd={editor.endGesture}
              onChange={(key, patch) => editor.drag((d) => patchElement(d, key, patch))}
            />
            <div className="flex gap-1 overflow-x-auto border-t border-[var(--border)] p-2" role="toolbar" aria-label={inEdit ? 'ของที่วางได้' : 'กรองสถานะโต๊ะ'}>
              {inEdit ? PALETTE.map((preset) => (
                <button key={preset.key} type="button" className={`${tool} shrink-0 ${placing === preset.key ? 'btn-primary' : ''}`} aria-pressed={placing === preset.key}
                  onClick={() => { setPlacing(placing === preset.key ? null : preset.key); setSelected(null) }}>{preset.label}</button>
              )) : Object.entries(TABLE_STATES).map(([key, meta]) => (
                <button key={key} type="button" className={`${tool} shrink-0`} aria-pressed={filter === key} onClick={() => setFilter(filter === key ? null : key)}
                  style={filter === key ? { outline: '3px solid #1d4ed8' } : undefined}>
                  <span aria-hidden className="mr-1 inline-grid h-5 w-5 place-items-center rounded text-xs" style={{ background: meta.color, color: meta.ink }}>{meta.icon}</span>
                  {meta.th} {counts[key] ?? 0}
                </button>
              ))}
            </div>
            {placing && <p className="bg-blue-50 px-3 py-1 text-sm" role="status">แตะบนผังเพื่อวาง หรือกด Enter เพื่อวางกลางจอ · Esc ยกเลิก</p>}
          </div>
          <aside className="max-h-[42%] shrink-0 overflow-y-auto border-t border-[var(--border)] p-3 md:max-h-none md:w-[280px] lg:w-[304px] md:border-l md:border-t-0" aria-label="รายละเอียด">
            {inEdit
              ? <EditorPanel editor={editor} floorKey={floor.key} selected={selected} onSelect={setSelected} onFloor={setFloorKey} confirm={setDialog} />
              : <LivePanel key={`${selected}:${picking?.kind}`} view={view} floorElements={elements} selected={selected} picking={picking} actions={actions} />}
          </aside>
        </div>
      )}
      {notice && <p role={notice.bad ? 'alert' : 'status'} className={`fixed top-20 left-1/2 z-[60] -translate-x-1/2 rounded-lg px-4 py-2 text-sm font-bold text-white shadow-lg ${notice.bad ? 'bg-red-700' : 'bg-gray-800'}`}>{notice.text}</p>}
      {dialog && <Modal title={dialog.title} onClose={() => setDialog(null)}>
        <p className="text-sm">{dialog.body}</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" className={`${tool} justify-center`} onClick={() => setDialog(null)}>ยกเลิก</button>
          <button type="button" className={`${tool} btn-primary justify-center`} onClick={() => { const { run } = dialog; setDialog(null); run() }}>{dialog.ok}</button>
        </div>
      </Modal>}
      {help && <Modal title="วิธีใช้ผังร้าน" onClose={() => setHelp(false)}>
        <ul className="space-y-1 text-sm">
          <li>แตะโต๊ะ ห้อง หรือโซน เพื่อดูและจัดการ · ลากเพื่อเลื่อนผัง · จีบนิ้วหรือหมุนล้อเมาส์เพื่อซูม</li>
          <li>แป้นพิมพ์: ลูกศรเดินไปโต๊ะข้าง ๆ · , . เลือกชิ้นก่อน/ถัดไป · Enter เลือก · / ค้นหา · + − 0 ซูม · PgUp PgDn เปลี่ยนชั้น</li>
          <li>โหมดแก้ไข: ลูกศรขยับ 10 ซม. (Shift 50, Alt 1) · R หมุน · Delete ลบ · Ctrl+D ทำสำเนา · Ctrl+Z ย้อน · Ctrl+Y ทำซ้ำ</li>
        </ul>
        <button type="button" className={`${tool} mt-4 w-full justify-center`} onClick={() => setHelp(false)}>ปิด</button>
      </Modal>}
    </div>
  )
}

function Modal({ title, onClose, children }) {
  const ref = useRef(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title} className="w-[min(92vw,420px)] rounded-xl p-4 backdrop:bg-black/40">
      <h2 className="mb-2 text-lg font-bold">{title}</h2>
      {children}
    </dialog>
  )
}
