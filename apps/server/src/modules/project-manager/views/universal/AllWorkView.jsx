// @req FR-085 — shared release holds and pre-attempt explanation on existing work surfaces.
// @tested tests/integration/work-release-gates.test.js, tests/e2e/pipeline-release-holds.spec.js
'use client'

// Universal "All Work" view — neutral vocabulary only (work items, streams,
// containers). Mode-specific words live in execution views.

// @req FR-005 — one component serves both scopes FR-005 declares: the global
// browser at `/work` and the project-scoped one at `/projects/{id}/all-work`.
// The `projectId` prop is that scope, and it decides the filter *and* the
// columns — the two instances are not cosmetically different, they answer
// different questions.
// @spec NFR-008 — the drill-down link's text is a project code, which tells a
// screen reader nothing about where it goes, so it carries an explicit label.
// @spec SDD-018 — the Business filter tabs list the shell's scope inventory
// (ScopeContext), never a second broad list endpoint.
// @req FR-299 — below 768px the same rows, filters and intake actions are drawn
// by `PhoneWorkList`.
// @tested tests/e2e/fr299-mobile-work.spec.js,
// tests/unit/global-view-drilldown.test.js, tests/unit/work-surface-scope-inventory.test.js

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search, Plus, Sparkles, UploadCloud } from 'lucide-react'
import { DataTable, StatusPill, EmptyState, ErrorState, TruncationNotice } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { WORK_STATUSES, ITEM_SUBTYPES, MODE_LABELS } from '@/lib/validation/enums'
import { statusLabelTh, workItemTypeLabelTh, modeLabelTh } from '@/lib/presentation/labels-th'
import { useFetch, LoadingCard } from '../../components/useApi'
import StatusSelect from '../../components/StatusSelect'
import StandaloneTaskModal from '../../components/StandaloneTaskModal'
import PlanModeCustomizerModal from '../../components/PlanModeCustomizerModal'
import UploadPlanModal from '../../components/UploadPlanModal'
import PhoneWorkList from '../../components/phone/PhoneWorkList'
import { COLUMNS } from '../KanbanBoard'
import { useIsPhone } from '@/lib/use-is-phone'

/**
 * The Project cell of a global row: the project's code, linked into the same
 * view scoped to that project.
 *
 * @req FR-005 — the two scopes of this view were reachable only upward: a
 * project-scoped page has an "All projects" button, but a global row naming a
 * project offered no way into it. This is that missing downward edge.
 *
 * `listWork` already selects `workstream.project.id` next to `code`, so the id
 * is in the payload. It is still checked rather than assumed: a row whose
 * workstream or project is absent from a response must degrade to plain text,
 * because interpolating a missing id yields `/projects/undefined/all-work` — a
 * link that looks live and 404s on click. A cell with no code renders nothing.
 */
export function projectDrilldownCell(row) {
  const project = row?.workstream?.project
  const code = project?.code || ''
  if (!code || !project?.id) return code
  const biz = project?.business
  return (
    <div className="flex flex-col gap-0.5">
      <Link
        href={`/projects/${project.id}/all-work`}
        className="font-semibold transition hover:underline"
        aria-label={`Filter all work to project ${code}`}
      >
        {project.name || code}
      </Link>
      {biz?.name && (
        <span className="inline-block w-fit rounded px-1.5 py-0.2 text-[9px] font-medium bg-slate-100 text-slate-700">
          {biz.name}
        </span>
      )}
    </div>
  )
}

/**
 * @req FR-005 — the column set is scope-dependent, not constant.
 *
 * In GLOBAL scope the Project column is what makes a row locatable, so it
 * becomes the drill-down. In PROJECT scope the column is **dropped**, not
 * merely de-linked: every row would repeat one constant the page header, the
 * project tab bar and the breadcrumb have already established. A column that
 * cannot distinguish any two rows in its own table is noise, and it costs
 * width in a table that is otherwise seven columns wide.
 */
export function buildWorkColumns({ projectId, onStatusChanged } = {}) {
  return [
    { key: 'code', label: 'รหัส' },
    { key: 'title', label: 'รายการงาน' },
    { key: 'subtype', label: 'ประเภท', render: (r) => workItemTypeLabelTh(r.subtype) },
    { key: 'stream', label: 'กลุ่มงาน', render: (r) => `${r.workstream?.name || ''}` },
    ...(projectId ? [] : [{ key: 'project', label: 'โปรเจกต์', render: projectDrilldownCell }]),
    { key: 'mode', label: 'รูปแบบ', render: (r) => (r.workstream?.executionMode ? modeLabelTh(r.workstream.executionMode) : '') },
    {
      key: 'actor',
      label: 'ผู้มอบหมาย / ผู้อนุมัติ',
      render: (r) => {
        const creator = r.metadata?.createdBy || r.metadata?.delegator || r.assigneeRef || '—'
        const approver = r.metadata?.approver
        return (
          <div className="text-[10px] leading-tight">
            <span className="font-semibold text-slate-800">{creator}</span>
            {approver ? (
              <span className="block text-[9px] text-amber-700">✓ {approver}</span>
            ) : null}
          </div>
        )
      },
    },
    { key: 'weight', label: 'น้ำหนักงาน' },
    {
      key: 'status',
      label: 'สถานะ',
      render: (r) => (
        <StatusSelect entity="work" id={r.id} value={r.status} statuses={WORK_STATUSES} initialRelease={r.release} onChanged={onStatusChanged} />
      ),
    },
  ]
}

export default function AllWorkView({ projectId }) {
  const [selectedBusinessId, setSelectedBusinessId] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [subtype, setSubtype] = useState('')
  const [mode, setMode] = useState('')

  const scope = useScope()
  const businesses = scope.businesses

  const [taskModalOpen, setTaskModalOpen] = useState(false)
  const [planModalOpen, setPlanModalOpen] = useState(false)
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const phone = useIsPhone()

  const params = new URLSearchParams({release: '1'})
  if (projectId) params.set('projectId', projectId)
  if (selectedBusinessId) params.set('businessId', selectedBusinessId)
  if (status) params.set('status', status)
  if (subtype) params.set('subtype', subtype)
  if (mode) params.set('executionMode', mode)
  const { data, loading, error, errorStatus, reload } = useFetch(`/api/work?${params.toString()}`)

  // @req FR-005 — `/api/work` returns { items, limit, truncated } so the cap it
  // applied is visible. This search box filters CLIENT-side over exactly those
  // items, which is why an undisclosed cap mattered here: past the limit, typing
  // a query returned "no work items match" for work that exists.
  const rows = useMemo(() => {
    const items = data?.items || []
    const query = q.trim().toLowerCase()
    if (!query) return items
    return items.filter(
      (r) => r.title.toLowerCase().includes(query) || r.code.toLowerCase().includes(query)
    )
  }, [data, q])

  // @req FR-299 — one Back press closes whichever intake dialog is open.
  const openClose = (taskModalOpen && (() => setTaskModalOpen(false)))
    || (planModalOpen && (() => setPlanModalOpen(false)))
    || (uploadModalOpen && (() => setUploadModalOpen(false)))
    || null

  return (
    <div>
      {phone ? (
        <PhoneWorkList
          projectId={projectId}
          columns={COLUMNS}
          {...{ data, loading, error, errorStatus, reload, rows }}
          businesses={projectId ? [] : businesses}
          filters={{
            q, setQ, status, subtype, mode,
            businessId: selectedBusinessId,
            setBusinessId: setSelectedBusinessId,
            selects: [
              { label: 'สถานะ', all: 'ทุกสถานะ', value: status, onChange: setStatus, options: COLUMNS.map((c) => [c.key, c.label]) },
              { label: 'ประเภท', all: 'ทุกประเภท', value: subtype, onChange: setSubtype, options: ITEM_SUBTYPES.map((s) => [s, workItemTypeLabelTh(s)]) },
              { label: 'รูปแบบการทำงาน', all: 'ทุกรูปแบบ', value: mode, onChange: setMode, options: Object.keys(MODE_LABELS).map((k) => [k, modeLabelTh(k)]) },
            ],
          }}
          intake={{
            openClose,
            task: () => setTaskModalOpen(true),
            plan: () => setPlanModalOpen(true),
            upload: () => setUploadModalOpen(true),
          }}
        />
      ) : (
      <>
      {/* Top Action Bar for Unbundled Work/Plan Intake */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ECEEF1] bg-white p-3 shadow-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn btn-primary flex items-center gap-1.5 text-xs font-semibold"
            onClick={() => setTaskModalOpen(true)}
          >
            <Plus size={14} /> งานใหม่
          </button>
          <button
            type="button"
            className="btn flex items-center gap-1.5 text-xs font-semibold text-amber-900 border-amber-300 bg-amber-50 hover:bg-amber-100"
            onClick={() => setPlanModalOpen(true)}
          >
            <Sparkles size={14} className="text-amber-600" /> ✨ ช่วยวางแผน (7 รูปแบบการทำงาน)
          </button>
          <button
            type="button"
            className="btn flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            onClick={() => setUploadModalOpen(true)}
          >
            <UploadCloud size={14} /> 📥 อัปโหลดแผนงาน (JSON/Excel)
          </button>
        </div>
        <div className="text-[11px] text-muted">
          <span>เพิ่มงานเดี่ยว หรือนำเข้าแผนงานทั้งชุด</span>
        </div>
      </div>

      {/* Business Scope Filter Tabs (Shown when in Global / Unscoped View) */}
      {!projectId && businesses.length > 0 && (
        <div className="mb-3 flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              selectedBusinessId === ''
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-white border border-[#ECEEF1] text-slate-600 hover:bg-slate-50'
            }`}
            onClick={() => setSelectedBusinessId('')}
          >
            🏢 ทุกธุรกิจ
          </button>
          {businesses.map((biz) => (
            <button
              key={biz.id}
              type="button"
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                selectedBusinessId === biz.id
                  ? 'bg-amber-600 text-white shadow-sm'
                  : 'bg-white border border-[#ECEEF1] text-slate-600 hover:bg-slate-50'
              }`}
              onClick={() => setSelectedBusinessId(biz.id)}
            >
              <span>{biz.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-[200px] flex-1">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input
            className="input pl-8"
            placeholder="ค้นหารายการงาน…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="ค้นหารายการงาน"
          />
        </label>
        <select className="input w-auto" value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Filter by execution mode">
          <option value="">ทุกรูปแบบ</option>
          {Object.entries(MODE_LABELS).map(([k]) => (
            <option key={k} value={k}>{modeLabelTh(k)}</option>
          ))}
        </select>
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
          <option value="">ทุกสถานะ</option>
          {WORK_STATUSES.map((s) => (
            <option key={s} value={s}>{statusLabelTh(s)}</option>
          ))}
        </select>
        <select className="input w-auto" value={subtype} onChange={(e) => setSubtype(e.target.value)} aria-label="Filter by type">
          <option value="">ทุกประเภท</option>
          {ITEM_SUBTYPES.map((s) => (
            <option key={s} value={s}>{workItemTypeLabelTh(s)}</option>
          ))}
        </select>
      </div>
      {loading && <LoadingCard />}
      {error && <ErrorState detail={error} retry={reload} />}
      {!loading && !error && data?.truncated && (
        <TruncationNotice
          limit={data.limit}
          noun="รายการงาน"
          hint="ลองกรองให้แคบลง ช่องค้นหาจะค้นเฉพาะรายการที่แสดงอยู่"
        />
      )}
      {!loading && !error && (
        <DataTable
          columns={buildWorkColumns({ projectId, onStatusChanged: reload })}
          rows={rows}
          empty={<EmptyState title="ไม่พบรายการงาน" hint="สร้างงานใหม่ หรือให้ระบบช่วยวางแผนจากปุ่มด้านบน" />}
        />
      )}
      </>
      )}

      {/* Modals */}
      <div className="phone-work-form">
      <StandaloneTaskModal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        onSaved={reload}
      />
      <PlanModeCustomizerModal
        open={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        onGenerated={reload}
      />
      <UploadPlanModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onUploaded={reload}
      />
      </div>
    </div>
  )
}
