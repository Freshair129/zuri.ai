'use client'

// @req FR-087, FR-088 — this modal is the editing path for priority and PIC.
// Without one, both fields could only ever be set by the seed, and the
// Dashboard's Top 5 panel would sit in its empty state permanently — a column
// nobody can fill is a column that teaches the page is broken.
// @spec ADR-036 D3, ADR-036 D4
// @tested tests/unit/projects-dashboard-ui.test.js
import { useState } from 'react'
import { Modal, Field } from '@/components/ui'
import { PROJECT_PRIORITIES } from '@/lib/validation/enums'
import { projectStatusOptions, unrecognizedProjectStatus } from './project-status-options'
import { api, useFetch } from './useApi'
import { statusLabelTh, priorityLabelTh } from '@/lib/presentation/labels-th'

export default function ProjectModal({ open, onClose, workspaces = [], project, defaultWorkspaceId, workspaceLabel = 'Workspace', onSaved }) {
  const [form, setForm] = useState(() => ({
    name: project?.name || '',
    description: project?.description || '',
    workspaceId: project?.workspaceId || defaultWorkspaceId || workspaces[0]?.id || '',
    status: project?.status || 'PLANNED',
    // '' is the unset sentinel in the form and becomes `null` on submit. Unset
    // is a real state for both fields, not a missing value to be defaulted.
    priority: project?.priority || '',
    picPersonId: project?.pic?.id || project?.picPersonId || '',
    startAt: project?.startAt ? project.startAt.slice(0, 10) : '',
    targetAt: project?.targetAt ? project.targetAt.slice(0, 10) : '',
  }))
  // The PIC candidates are this Project's team — the people already scoped to
  // its Business (FR-036). Offering every Person in the tenant would hand out a
  // directory the surface never shows, which is the FR-062 read leak
  // (`.brain/rca/2026-08-17-read-scope-outran-the-write-scope.md`).
  // `members` are Membership rows with their Person included.
  const team = useFetch(project?.id ? `/api/projects/${project.id}/team` : null, [project?.id])
  // Someone without access is not offered; the current PIC stays selectable so
  // saving an unrelated field does not clear it.
  const candidates = (team.data?.members || [])
    .filter((membership) => membership.accessState === 'ACTIVE' || membership.person?.id === form.picPersonId)
    .map((membership) => membership.person).filter(Boolean)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  // Read from the stored Project, not from `form.status`, so it stays the
  // record of what was there on open even after the user picks a valid value.
  const unrecognizedStatus = unrecognizedProjectStatus(project?.status)
  const statusOptions = projectStatusOptions(project?.status)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const body = {
        name: form.name,
        description: form.description || null,
        status: form.status,
        // '' → null, so choosing "Unset" actually clears the stored value. The
        // service distinguishes `undefined` (absent from the patch) from an
        // explicit `null`, which is what makes clearing possible at all.
        priority: form.priority || null,
        picPersonId: form.picPersonId || null,
        startAt: form.startAt || null,
        targetAt: form.targetAt || null,
      }
      await api(`/api/projects/${project.id}`, { method: 'PATCH', body })
      onSaved?.()
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  // Human project creation is the objective wizard. This modal is edit-only.
  if (!project) return null

  return (
    <Modal open={open} onClose={onClose} title={`แก้ไข ${project.code}`}>
      <form onSubmit={submit}>
        <Field label="เป้าหมาย / ชื่อโปรเจกต์" hint="อธิบายผลลัพธ์ที่ต้องการ รูปแบบการทำงานเลือกที่ระดับกลุ่มงาน ไม่ใช่ระดับโปรเจกต์">
          <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} required />
        </Field>
        <Field label="รายละเอียด">
          <textarea className="input" rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
          <Field
            label="สถานะ"
            hint={unrecognizedStatus
              ? `ค่าที่บันทึกไว้คือ "${unrecognizedStatus}" ซึ่งไม่ใช่สถานะของโปรเจกต์ กรุณาเลือกสถานะที่ถูกต้อง เพราะบันทึกแล้วจะคงค่าเดิมไม่ได้`
              : undefined}
          >
            <select className="input" value={form.status} onChange={(e) => set('status', e.target.value)}>
              {/* A status the enum does not contain still has to be selectable, or
                  the browser silently falls back to the first option and Save
                  rewrites a field nobody touched. That is not hypothetical: a row
                  written around the API (Zod validates every app write path) held
                  a WORK_STATUSES value, and opening this modal would have
                  downgraded it on the next save of an unrelated field. Showing it
                  makes the bad value visible and keeps the choice deliberate. */}
              {statusOptions.map((s) => (
                <option key={s} value={s}>
                  {statusLabelTh(s)}{s === unrecognizedStatus ? ' — ไม่รู้จัก' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="ความสำคัญ" hint="ใช้จัดอันดับ 5 อันดับแรกในภาพรวม ไม่กำหนด หมายถึงยังไม่จัดอันดับ ไม่ใช่ต่ำสุด">
            <select className="input" value={form.priority} onChange={(e) => set('priority', e.target.value)}>
              <option value="">ไม่กำหนด</option>
              {PROJECT_PRIORITIES.map((p) => (
                <option key={p} value={p}>{priorityLabelTh(p)}</option>
              ))}
            </select>
          </Field>
          <Field label="ผู้รับผิดชอบหลัก" hint="ผู้รับผิดชอบหนึ่งคน เลือกจากทีมของโปรเจกต์นี้">
            <select className="input" value={form.picPersonId} onChange={(e) => set('picPersonId', e.target.value)}>
              <option value="">ไม่กำหนด</option>
              {candidates.map((person) => (
                <option key={person.id} value={person.id}>{person.displayName} · {person.code}</option>
              ))}
            </select>
          </Field>
          <Field label="วันเริ่ม">
            <input className="input" type="date" value={form.startAt} onChange={(e) => set('startAt', e.target.value)} />
          </Field>
          <Field label="วันกำหนดเสร็จ">
            <input className="input" type="date" value={form.targetAt} onChange={(e) => set('targetAt', e.target.value)} />
          </Field>
        </div>
        {error && (
          <p className="mb-2 rounded-lg px-3 py-2 text-[11px]" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }} role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>ยกเลิก</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        </div>
      </form>
    </Modal>
  )
}
