'use client'

// @req FR-158 — approved Marketing revisions can be previewed and committed to
// a same-Business Workspace through the verified handoff contract.
// @spec SDD-086 — KPI_ATTAINMENT needs PM metric targets and observations;
// action completion alone does not indicate Marketing success.
// @tested tests/unit/marketing-strategy-ui.test.js, tests/e2e/marketing-strategy.spec.js

import { useEffect, useMemo, useState } from 'react'
import { Card, Field, SectionTitle, StatusPill } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { api } from '@/modules/project-manager/components/useApi'
import { formatMarketingDate, handoffPath } from './marketing-contract'
import { InlineNotice } from './MarketingState'

function itemList(value) {
  if (Array.isArray(value)) return value
  if (Array.isArray(value?.items)) return value.items
  if (value && typeof value === 'object') return Object.values(value).flatMap((item) => Array.isArray(item) ? item : item ? [item] : [])
  return []
}

function itemLabel(item) {
  if (typeof item === 'string') return item
  return item?.name || item?.title || item?.code || 'รายการ PM ไม่มีชื่อ'
}

function handoffSummary(result, selectedWorkspace, selectedBusinessName = 'ธุรกิจที่เลือก') {
  const preview = result?.preview?.business || result?.preview?.workspace
    ? result.preview
    : result?.business || result?.workspace
      ? result
      : null
  const pmState = preview?.pm || result?.preview || result?.pm || {}
  const pmPreview = pmState?.preview || {}
  const project = preview?.project || result?.project || result?.envelope?.project || {}
  return {
    businessName: preview?.business?.name || selectedBusinessName,
    workspaceName: preview?.workspace?.name || pmState?.workspace?.name || selectedWorkspace?.name || 'เวิร์กสเปซที่เลือก',
    projectName: project.name || project.title || result?.projectName || result?.projectCode || 'ตัวอย่างโปรเจกต์ PM',
    projectId: result?.projectId || result?.receipt?.projectId || project.id || project.projectId || null,
    inserts: itemList(pmPreview.inserts),
    updates: itemList(pmPreview.updates),
    conflicts: itemList(pmPreview.conflicts),
  }
}

function ChangeGroup({ id, label, items, tone }) {
  return (
    <section className="rounded-lg border border-[var(--border)] p-2" data-testid={`marketing-handoff-${id}`}>
      <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-bold">{label}</p><span className={`pill ${tone}`}>{items.length}</span></div>
      {items.length > 0 ? <ul className="mt-2 space-y-1 text-[10px] text-muted">{items.map((item, index) => <li key={index}>{itemLabel(item)}</li>)}</ul> : <p className="mt-2 text-[10px] text-muted">ไม่มี</p>}
    </section>
  )
}

export function PlanHandoff({ businessId, plan }) {
  const scope = useScope()
  const [workspaceId, setWorkspaceId] = useState('')
  const [preview, setPreview] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const workspaces = useMemo(() => (scope.workspaces || []).filter((workspace) => workspace.businessId === businessId), [scope.workspaces, businessId])
  const selectedWorkspace = workspaces.find((workspace) => workspace.id === workspaceId)
  const selectedBusinessName = scope.shell.activeBusiness?.name || 'ธุรกิจที่เลือก'
  const previewSummary = preview ? handoffSummary(preview, selectedWorkspace, selectedBusinessName) : null
  const storedHandoffs = useMemo(() => (
    Array.isArray(plan?.handoffs)
      ? [...plan.handoffs].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
      : []
  ), [plan?.handoffs])
  const storedReceipt = storedHandoffs[0]?.receipt || null
  const displayedReceipt = receipt || storedReceipt
  const receiptSummary = displayedReceipt ? handoffSummary(displayedReceipt, selectedWorkspace, selectedBusinessName) : null
  const receiptPayload = displayedReceipt?.receipt || displayedReceipt
  const canCommit = plan?.canWrite === true && plan?.status !== 'ARCHIVED'
  const canPreview = canCommit

  useEffect(() => {
    setPreview(null)
    setReceipt(null)
    setError(null)
    setWorkspaceId((current) => workspaces.some((workspace) => workspace.id === current) ? current : '')
  }, [businessId, plan?.id, plan?.version, workspaces])

  const requestPreview = async () => {
    if (!workspaceId) return
    setBusy(true)
    setError(null)
    setReceipt(null)
    try {
      const result = await api(handoffPath(plan.id), { method: 'POST', body: { businessId, workspaceId, expectedVersion: plan.version, action: 'preview' } })
      setPreview(result)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const commit = async () => {
    if (!workspaceId || !preview?.valid || !preview.previewHash) return
    setBusy(true)
    setError(null)
    try {
      const result = await api(handoffPath(plan.id), { method: 'POST', body: { businessId, workspaceId, expectedVersion: plan.version, action: 'commit', previewHash: preview.previewHash } })
      setReceipt(result.receipt || result)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="mb-4" data-testid="marketing-plan-handoff">
      <SectionTitle caption="ตัวอย่างเป็นแบบอ่านอย่างเดียว การยืนยันจะได้ใบส่งมอบ PM ที่ตรวจสอบแล้ว">ส่งมอบงานไป Project Manager</SectionTitle>
      <InlineNotice>ความคืบหน้า KPI ต้องมีเป้าหมายและค่าที่วัดได้จาก PM การทำกิจกรรมเสร็จอย่างเดียวไม่ได้แปลว่าการตลาดสำเร็จ</InlineNotice>
      {!canCommit && plan?.status !== 'ARCHIVED' && <InlineNotice>การดูตัวอย่างและยืนยันส่งมอบไป PM ต้องมีสิทธิ์เจ้าของธุรกิจ</InlineNotice>}
      {plan?.status === 'ARCHIVED' && <InlineNotice>แผนที่เก็บถาวรแล้วส่งมอบไป Project Manager ไม่ได้</InlineNotice>}
      {workspaces.length === 0 && <InlineNotice tone="error">ไม่มีเวิร์กสเปซของธุรกิจเดียวกันให้เลือก</InlineNotice>}
      <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field label="เวิร์กสเปซปลายทาง" hint="แสดงเฉพาะเวิร์กสเปซของธุรกิจนี้">
          <select className="input" value={workspaceId} onChange={(event) => { setWorkspaceId(event.target.value); setPreview(null); setReceipt(null) }} disabled={busy || workspaces.length === 0}>
            <option value="">เลือกเวิร์กสเปซ</option>
            {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name || workspace.code || workspace.id}</option>)}
          </select>
        </Field>
        <button type="button" className="btn btn-primary" onClick={requestPreview} disabled={busy || !workspaceId || !canPreview}>{busy ? 'กำลังทำงาน…' : 'ดูตัวอย่างการส่งมอบ PM'}</button>
      </div>
      {error && <div className="mt-3"><InlineNotice tone="error">{error}</InlineNotice></div>}
      {preview && (
        <div className="mt-4 rounded-xl border border-[var(--border)] p-3" data-testid="marketing-handoff-preview">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold">ตัวอย่าง PM</p><StatusPill status={preview.valid ? 'READY' : 'BLOCKED'} /></div>
          <dl className="mt-3 grid gap-2 sm:grid-cols-3"><div><dt className="text-[10px] text-muted">ธุรกิจ</dt><dd className="text-xs font-semibold">{previewSummary.businessName}</dd></div><div><dt className="text-[10px] text-muted">เวิร์กสเปซ</dt><dd className="text-xs font-semibold">{previewSummary.workspaceName}</dd></div><div><dt className="text-[10px] text-muted">โปรเจกต์</dt><dd className="text-xs font-semibold">{previewSummary.projectName}</dd></div></dl>
          {preview.errors?.length > 0 && <ul className="mt-2 list-disc pl-4 text-[11px] text-[var(--danger)]">{preview.errors.map((item, index) => <li key={index}>{item}</li>)}</ul>}
          <div className="mt-3 grid gap-2 md:grid-cols-3"><ChangeGroup id="inserts" label="เพิ่มใหม่" items={previewSummary.inserts} tone="pill-active" /><ChangeGroup id="updates" label="อัปเดต" items={previewSummary.updates} tone="pill-planned" /><ChangeGroup id="conflicts" label="ขัดแย้ง" items={previewSummary.conflicts} tone="pill-blocked" /></div>
          {(preview.envelope || preview.previewHash) && <details className="mt-3 rounded-lg border border-[var(--border)] p-2"><summary className="cursor-pointer text-[10px] font-semibold">รายละเอียดทางเทคนิคของตัวอย่าง</summary>{preview.previewHash && <p className="mt-2 text-[10px] text-muted">รหัสผูกตัวอย่าง: <code>{preview.previewHash}</code></p>}{preview.envelope && <pre className="mt-2 max-h-48 overflow-auto bg-[var(--surface-muted)] p-2 text-[10px]">{JSON.stringify(preview.envelope, null, 2)}</pre>}</details>}
          <button type="button" className="btn btn-primary mt-3 text-[11px]" onClick={commit} disabled={busy || !canCommit || !preview.valid || !preview.previewHash}>ยืนยันการส่งมอบที่ตรวจสอบแล้ว</button>
        </div>
      )}
      {storedHandoffs.length > 0 && <section className="mt-4 rounded-xl border border-[var(--border)] p-3" data-testid="marketing-handoff-history"><p className="text-xs font-bold">ประวัติการส่งมอบ PM</p><ul className="mt-2 space-y-1 text-[10px] text-muted">{storedHandoffs.map((handoff) => { const historical = handoff.receipt || {}; const historicalSummary = handoffSummary(historical, workspaces.find((workspace) => workspace.id === historical.workspaceId), selectedBusinessName); return <li key={handoff.id} className="flex flex-wrap items-center gap-2"><span>{formatMarketingDate(handoff.createdAt)} · {historicalSummary.workspaceName} · {historicalSummary.projectName}</span>{historical.projectId && <a className="underline" href={`/projects/${encodeURIComponent(historical.projectId)}`}>เปิดโปรเจกต์ PM</a>}</li> })}</ul></section>}
      {displayedReceipt && <div className="mt-4 rounded-xl border border-[var(--success)] bg-[var(--success-bg)] p-3" role="status" data-testid="marketing-handoff-receipt"><p className="text-xs font-bold">ส่งมอบเรียบร้อยแล้ว</p><p className="mt-1 text-xs">{receiptSummary.projectName}</p>{receiptSummary.projectId && <a className="btn mt-3 inline-flex text-[11px]" href={`/projects/${encodeURIComponent(receiptSummary.projectId)}`}>เปิดโปรเจกต์ PM</a>}<details className="mt-3"><summary className="cursor-pointer text-[10px] font-semibold">รายละเอียดทางเทคนิคของใบส่งมอบ</summary><pre className="mt-2 max-h-48 overflow-auto text-[10px]">{JSON.stringify(receiptPayload, null, 2)}</pre></details></div>}
    </Card>
  )
}
