'use client'

import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2, ArrowRight } from 'lucide-react'
import { Card, StatusPill, EmptyState, ErrorState, Modal, Field } from '@/components/ui'
import { DEPENDENCY_TYPES, DEPENDENCY_ENDPOINT_TYPES } from '@/lib/validation/enums'
import { useScope } from '@/context/ScopeContext'
import { useFetch, api, LoadingCard } from '../../components/useApi'
import { dependencyTypeLabelTh, dependencyEndpointLabelTh } from '@/lib/presentation/labels-th'

const CONTRACT_STATE_LABEL_TH = { UNDECLARED: 'ยังไม่ระบุสัญญา', DECLARED: 'ระบุสัญญาแล้ว รอการยอมรับ', SATISFIED: 'ยอมรับงานแล้ว', INVALID: 'สัญญาไม่ถูกต้อง' }

// @req FR-084 — a declared handoff is previewed and confirmed in the existing register.
// @spec ADR-035, BR-017, NFR-008
// @tested tests/unit/dependency-handoff-form.test.js, tests/e2e/dependency-handoff.spec.js
async function pipelineRequest(plan, { removeId } = {}) {
  const response = await fetch(removeId ? `/api/dependencies/${removeId}` : '/api/dependencies', {
    method: removeId ? 'DELETE' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan }),
  })
  const result = await response.json()
  if (!response.ok || result.valid === false || result.committed === false) {
    const code = result.errors?.[0]?.code
    const messages = { STALE_PREVIEW: 'ตัวอย่างล้าสมัยแล้ว กรุณาดูตัวอย่างอีกครั้ง', STALE_ENTITY: 'ความเชื่อมโยงนี้ถูกเปลี่ยนแปลงแล้ว โหลดใหม่ก่อนแก้ไข', SCOPE_UNAVAILABLE: 'งานนี้ใช้ไม่ได้ในขอบเขตปัจจุบันของคุณ', CYCLE: 'ความเชื่อมโยงนี้จะทำให้งานวนกลับมารอกันเอง', INVALID_CONTRACT: 'ตรวจสอบด่านตรวจที่ใช้ยอมรับงานและขอบเขตของงานก่อนหน้า', IDEMPOTENCY_CONFLICT: 'คำขอเปลี่ยนไปหลังจากยืนยัน กรุณาดูตัวอย่างอีกครั้ง' }
    throw new Error(messages[code] || result.error || result.errors?.[0]?.message || 'ไม่สามารถบันทึกการส่งมอบได้')
  }
  return result
}
export async function dependencyRegisterProjects({ dependency, projectId, form, resolve }) {
  if (dependency) {
    const records = await Promise.all([dependency.source, dependency.target].map(async endpoint => {
      const record = await resolve(endpoint.type, endpoint.code, true)
      if (record.id !== endpoint.id || !record.projectId) throw new Error('โหลดความเชื่อมโยงนี้ใหม่ก่อนแก้ไข')
      return record
    }))
    return [...new Set(records.map(record => record.projectId))].sort()
  }
  if (projectId) return [projectId]
  return [...new Set(await Promise.all([resolve('PROJECT', form.sourceProjectCode), resolve('PROJECT', form.targetProjectCode)]))].sort()
}
export function NewDependencyModal({ open, onClose, onSaved, projectId, dependency = null, remove = false }) {
  const initial = null // The authorized GET exposes only state/hash, never persisted provenance.
  const [form, setForm] = useState({ sourceType: 'GATE', sourceCode: '', targetType: 'WORKSTREAM', targetCode: '', sourceProjectCode: '', targetProjectCode: '', dependencyType: 'BLOCKS', deliverable: initial?.deliverable || '', acceptance: initial?.acceptance.kind || 'MANUAL', satisfied: initial?.acceptance.satisfied === true, gateCode: '', gateId: initial?.acceptance.gateId || null })
  const [error, setError] = useState(null), [busy, setBusy] = useState(false), [confirming, setConfirming] = useState(false), [preview, setPreview] = useState(null)
  const generation = useRef(0), alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++ } }, [])
  const set = (key, value) => { generation.current++; setPreview(null); setError(null); setForm(old => ({ ...old, [key]: value, ...(key === 'gateCode' ? { gateId: null } : {}) })) }
  const close = () => { if (!confirming) { generation.current++; onClose() } }
  const resolve = async (type, code, scope = false) => { const record = await api(`/api/resolve?type=${type}&code=${encodeURIComponent(code)}${scope ? '&includeProjectScope=true' : ''}`); return scope ? record : record.id }
  const previewHandoff = async event => {
    event.preventDefault()
    const ticket = ++generation.current
    setBusy(true); setError(null)
    try {
      const projectIds = await dependencyRegisterProjects({ dependency, projectId, form, resolve })
      let command
      if (remove) command = { op: 'dependency.remove', id: dependency.id, expectedDependencyHash: dependency.expectedDependencyHash }
      else {
        const acceptance = form.acceptance === 'MANUAL' ? { kind: 'MANUAL', satisfied: form.satisfied } : { kind: 'GATE', gateId: form.gateId || await resolve('GATE', form.gateCode) }
        const contract = { version: 1, deliverable: form.deliverable, acceptance }
        command = dependency ? { op: 'dependency.contract', id: dependency.id, expectedDependencyHash: dependency.expectedDependencyHash, contract } : { op: 'dependency.create', clientRef: 'edge', source: { type: form.sourceType, id: await resolve(form.sourceType, form.sourceCode) }, target: { type: form.targetType, id: await resolve(form.targetType, form.targetCode) }, dependencyType: form.dependencyType, contract }
      }
      const plan = { schemaVersion: '1.3', kind: 'DEPENDENCY_REGISTER', projectIds, trace: { correlationId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID() }, expectedPreviewHash: null, commands: [command] }
      const result = await pipelineRequest(plan, { removeId: remove ? dependency.id : null })
      if (alive.current && generation.current === ticket) setPreview({ plan: { ...plan, expectedPreviewHash: result.previewHash }, result })
    } catch (failure) { if (alive.current && generation.current === ticket) setError(failure.message) }
    finally { if (alive.current) setBusy(false) }
  }
  const confirm = async () => {
    if (!preview || confirming) return
    setConfirming(true); setError(null)
    try {
      await pipelineRequest(preview.plan, { removeId: remove ? dependency.id : null })
      if (alive.current) { onSaved?.(); onClose() }
    } catch (failure) { if (alive.current) { setError(failure.message); setPreview(null) } }
    finally { if (alive.current) setConfirming(false) }
  }
  return (
    <Modal open={open} onClose={close} title={remove ? 'ลบความเชื่อมโยง' : dependency ? 'แก้ไขสัญญาส่งมอบ' : 'สร้างความเชื่อมโยง'}>
      <form onSubmit={previewHandoff}>
        <fieldset disabled={confirming}>
          {!dependency && <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="ประเภทต้นทาง"><select aria-label="ประเภทต้นทาง" className="input" value={form.sourceType} onChange={e => set('sourceType', e.target.value)}>{DEPENDENCY_ENDPOINT_TYPES.map(type => <option key={type} value={type}>{dependencyEndpointLabelTh(type)}</option>)}</select></Field>
              <Field label="รหัสต้นทาง"><input aria-label="รหัสต้นทาง" className="input" value={form.sourceCode} onChange={e => set('sourceCode', e.target.value)} required /></Field>
              <Field label="ประเภทปลายทาง"><select aria-label="ประเภทปลายทาง" className="input" value={form.targetType} onChange={e => set('targetType', e.target.value)}>{DEPENDENCY_ENDPOINT_TYPES.map(type => <option key={type} value={type}>{dependencyEndpointLabelTh(type)}</option>)}</select></Field>
              <Field label="รหัสปลายทาง"><input aria-label="รหัสปลายทาง" className="input" value={form.targetCode} onChange={e => set('targetCode', e.target.value)} required /></Field>
            </div>
            <Field label="ความสัมพันธ์"><select aria-label="ความสัมพันธ์" className="input" value={form.dependencyType} onChange={e => set('dependencyType', e.target.value)}>{DEPENDENCY_TYPES.map(type => <option key={type} value={type}>{dependencyTypeLabelTh(type)}</option>)}</select></Field>
          </>}
          {!projectId && !dependency && <div className="grid grid-cols-2 gap-3"><Field label="รหัสโปรเจกต์ต้นทาง"><input aria-label="รหัสโปรเจกต์ต้นทาง" className="input" value={form.sourceProjectCode} onChange={e => set('sourceProjectCode', e.target.value)} required disabled={confirming} /></Field><Field label="รหัสโปรเจกต์ปลายทาง"><input aria-label="รหัสโปรเจกต์ปลายทาง" className="input" value={form.targetProjectCode} onChange={e => set('targetProjectCode', e.target.value)} required disabled={confirming} /></Field></div>}
          {dependency && <p className="mb-3 text-xs">{dependency.source.code} → {dependency.target.code} · {dependencyTypeLabelTh(dependency.dependencyType)}</p>}
          {remove ? <p className="mb-3 text-xs">ตรวจสอบการลบข้อผูกพันนี้ก่อนยืนยัน</p> : <>
            <Field label="สิ่งที่ส่งมอบ"><textarea aria-label="สิ่งที่ส่งมอบ" className="input" value={form.deliverable} onChange={e => set('deliverable', e.target.value)} required maxLength={2000} /></Field>
            <Field label="การยอมรับงาน"><select aria-label="การยอมรับงาน" className="input" value={form.acceptance} onChange={e => set('acceptance', e.target.value)}><option value="MANUAL">ตัดสินใจยอมรับด้วยตนเอง</option><option value="GATE">ใช้ด่านตรวจที่มีอยู่</option></select></Field>
            {form.acceptance === 'MANUAL' ? <label className="mb-3 flex gap-2 text-xs"><input type="checkbox" checked={form.satisfied} onChange={e => set('satisfied', e.target.checked)} />ยอมรับงานแล้ว</label> : <Field label="รหัสด่านตรวจที่ใช้ยอมรับงาน" hint={form.gateId ? 'คงด่านตรวจเดิมไว้ หรือกรอกรหัสอื่น' : 'ต้องเป็นด่านตรวจที่กำกับงานก่อนหน้าในโปรเจกต์หรือกลุ่มงานของมัน'}><input aria-label="รหัสด่านตรวจที่ใช้ยอมรับงาน" className="input" value={form.gateCode} onChange={e => set('gateCode', e.target.value)} required={!form.gateId} /></Field>}
          </>}
        </fieldset>
        {preview && <div role="status" className="mb-3 rounded-lg bg-[var(--brand-tint)] p-3 text-xs">พร้อมให้ตรวจสอบแล้ว ยืนยันเพื่อ{remove ? 'ลบความเชื่อมโยงนี้' : 'บันทึกการส่งมอบนี้'}</div>}
        {error && <p role="alert" className="mb-3 text-xs text-[var(--danger)]">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" disabled={confirming} onClick={close}>ยกเลิก</button>
          {preview ? <button type="button" className="btn btn-primary" onClick={confirm} disabled={confirming}>{confirming ? 'กำลังบันทึก…' : remove ? 'ยืนยันการลบ' : 'ยืนยันการส่งมอบ'}</button> : <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'กำลังดูตัวอย่าง…' : remove ? 'ดูตัวอย่างการลบ' : 'ดูตัวอย่างการส่งมอบ'}</button>}
        </div>
      </form>
    </Modal>
  )
}

export default function DependenciesView({ projectId }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const scope = useScope()
  const businessId = scope.shell.activeBusinessId
  const params = new URLSearchParams()
  if (projectId) params.set('projectId', projectId)
  else if (businessId) params.set('businessId', businessId)
  const url = projectId || businessId ? `/api/dependencies?${params.toString()}` : null
  const { data, loading, error, reload } = useFetch(url)

  return (
    <div>
      <div className="mb-3 flex justify-end">
        <button type="button" className="btn btn-primary flex items-center gap-1" onClick={() => setOpen(true)}>
          <Plus size={12} aria-hidden /> สร้างความเชื่อมโยง
        </button>
      </div>
      {loading && <LoadingCard />}
      {error && <ErrorState detail={error} retry={reload} />}
      {!loading && !error && (!data || data.length === 0) && (
        <EmptyState title="ยังไม่มีความเชื่อมโยง" hint="เชื่อมโปรเจกต์ กลุ่มงาน หมุดหมาย ด่านตรวจ หรือรายการงาน เพื่อระบุว่างานใดต้องรองาน" />
      )}
      <div className="space-y-2">
        {(data || []).map((d) => (
          <Card key={d.id} className="flex items-center gap-3 py-3 max-md:flex-wrap">
            <div className="min-w-0 flex-1">
              <p className="text-[9px] text-muted">{dependencyEndpointLabelTh(d.source.type)}</p>
              <p className="truncate text-xs font-bold">{d.source.code} · {d.source.title}</p>
              {d.source.status && <StatusPill status={d.source.status} />}
              <p className="mt-1 text-xs">{d.contractState === 'UNDECLARED' ? 'ยังไม่ระบุสัญญา' : 'ระบุสัญญาส่งมอบแล้ว'}</p>
              <p className="text-[10px] text-muted">{d.contractState === 'UNDECLARED' ? 'ข้อมูลเดิม · ยังไม่ระบุสัญญา' : (CONTRACT_STATE_LABEL_TH[d.contractState] || d.contractState)}</p>
            </div>
            <div className="flex flex-col items-center px-1">
              <span className="pill pill-gate">{dependencyTypeLabelTh(d.dependencyType)}</span>
              <ArrowRight size={14} className="mt-1 text-muted" aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[9px] text-muted">{dependencyEndpointLabelTh(d.target.type)}</p>
              <p className="truncate text-xs font-bold">{d.target.code} · {d.target.title}</p>
              {d.target.status && <StatusPill status={d.target.status} />}
            </div>
            <button type="button" className="btn px-2 py-1" onClick={() => setEditing({ dependency: d, remove: false })}>แก้ไขสัญญา</button>
            <button type="button" className="btn px-2 py-1" aria-label="ลบความเชื่อมโยง" onClick={() => setEditing({ dependency: d, remove: true })}><Trash2 size={12} aria-hidden /></button>
          </Card>
        ))}
      </div>
      {editing && <NewDependencyModal open projectId={projectId} dependency={editing.dependency} remove={editing.remove} onClose={() => setEditing(null)} onSaved={reload} />}
      {open && <NewDependencyModal projectId={projectId} open={open} onClose={() => setOpen(false)} onSaved={reload} />}
    </div>
  )
}
