'use client'

// @req FR-009 — seven execution views over the neutral core model
// @tested tests/e2e/smoke.spec.js (7 view tests)
// Seven execution-view bodies. Every body reads/writes the SAME neutral
// WorkContainer/WorkItem model — mode-specific vocabulary lives only here.

import { Card, SectionTitle, StatusPill, ProgressBar, DataTable, EmptyState } from '@/components/ui'
import { WORK_STATUSES, MILESTONE_STATUSES, GATE_STATUSES } from '@/lib/validation/enums'
import { activeItems, formatProgressPercent } from '../../progress/strategies'
import { workItemTypeLabelTh } from '@/lib/presentation/labels-th'
import { formatDateTh, formatMoneyTh } from '@/lib/presentation/format-th'
import StatusSelect from '../../components/StatusSelect'
import { useFetch } from '../../components/useApi'

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString())

function ItemCard({ item, reload }) {
  return (
    <div className="mb-2 rounded-xl border border-[#E8EAED] bg-white p-2.5 shadow-sm hover:border-[#F0BE81]">
      <p className="text-[11px] font-bold leading-snug">{item.title}</p>
      <div className="mt-2 flex items-center justify-between gap-1 text-[10px] text-[#8A94A1]">
        <span>น้ำหนัก {item.weight}</span>
        <StatusSelect entity="work" id={item.id} value={item.status} statuses={WORK_STATUSES} onChanged={reload} />
      </div>
    </div>
  )
}

// Sprint board groups the seven WORK_STATUSES values into fewer visual
// columns. The grouping is a genuine filter (a status→column map), but it
// must still be exhaustive: every WORK_STATUSES value needs a column, or an
// item in an ungrouped status silently disappears from the board (the same
// defect class as FR-063 in KanbanBoard.jsx). CANCELLED previously had no
// column and vanished; it now gets its own terminal column.
const SPRINT_COLUMN_LABELS = {
  PLANNED: 'รอทำ',
  READY: 'รอทำ',
  IN_PROGRESS: 'กำลังทำ',
  REVIEW: 'รอตรวจ',
  BLOCKED: 'รอตรวจ',
  DONE: 'เสร็จแล้ว',
  CANCELLED: 'ยกเลิก',
}
const SPRINT_COLUMN_ORDER = ['รอทำ', 'กำลังทำ', 'รอตรวจ', 'เสร็จแล้ว', 'ยกเลิก']

function buildSprintColumns() {
  const byLabel = new Map(SPRINT_COLUMN_ORDER.map((label) => [label, []]))
  for (const status of WORK_STATUSES) {
    // Fallback: an unmapped future status gets its own column instead of
    // being dropped, so this can't repeat the CANCELLED bug.
    const label = SPRINT_COLUMN_LABELS[status] || status
    if (!byLabel.has(label)) byLabel.set(label, [])
    byLabel.get(label).push(status)
  }
  return [...byLabel.entries()].map(([label, statuses]) => ({ key: label, label, statuses }))
}

/** 1. SOFTWARE_SPRINT — Sprint Board (kanban by status). */
export function SprintBoard({ workstream, reload }) {
  const columns = buildSprintColumns()
  const sprints = workstream.containers.filter((c) => c.subtype === 'SPRINT')
  return (
    <div>
      {sprints.length > 0 && (
        <p className="mb-2 text-[10px] text-muted">
          รอบงาน: <b>{sprints.map((s) => s.title).join(', ')}</b>
        </p>
      )}
      <div className="grid grid-cols-5 gap-2.5 overflow-x-auto max-md:grid-cols-1">
        {columns.map((col) => {
          const items = workstream.items.filter((i) => col.statuses.includes(i.status))
          return (
            <div key={col.key} className="min-h-[220px] rounded-xl border border-[#ECEEF1] bg-[#FAFBFC] p-2.5">
              <div className="mb-2 flex justify-between text-[9px] font-extrabold text-[#8A94A1]">
                <span>{col.label}</span>
                <span>{items.length}</span>
              </div>
              {items.map((i) => (
                <ItemCard key={i.id} item={i} reload={reload} />
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/**
 * @req FR-071 — Data Migration also shows the server-filtered CloudSoTAgent
 * document staging monitor; raw payload and extracted values stay server-side.
 * @spec BR-001, SEC-001, SEC-008
 * @tested tests/unit/document-intake-ui.test.js
 */
/** 2. DATA_MIGRATION — Migration Monitor (dataset validation table). */
function DocumentIntakePanel({ monitor }) {
  if (monitor.loading) {
    return <Card><p className="text-[11px] text-muted" role="status">Loading CloudSoTAgent staging status…</p></Card>
  }
  if (monitor.error) {
    return (
      <Card>
        <p className="text-xs font-bold" style={{ color: 'var(--danger)' }}>Document intake status unavailable</p>
        <p className="mt-1 text-[11px] text-muted">{monitor.error}</p>
        <button type="button" className="btn mt-2" onClick={monitor.reload}>Retry</button>
      </Card>
    )
  }

  const data = monitor.data
  if (!data) return null
  if (!data.configured) {
    return (
      <Card warm>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[9px] text-muted">CloudSoTAgent · smartgift.document-intake.v1</p>
            <p className="text-xs font-bold">Document intake connection not provisioned</p>
          </div>
          <StatusPill status="MISCONFIGURED" />
        </div>
        <p className="mt-2 text-[11px] text-muted">Local ProductIngestAgent และ CustomerIngestAgent ยังไม่มี active primary connection สำหรับ Business นี้</p>
      </Card>
    )
  }

  const records = Array.isArray(data.records) ? data.records : []
  const staged = records.filter((record) => record.processingStatus === 'STAGED').length
  const quarantined = records.filter((record) => record.processingStatus === 'QUARANTINED').length
  const latest = records.slice(0, 8)
  const formatDate = (value) => formatDateTh(value, { withTime: true })

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[9px] text-muted">CloudSoTAgent · {data.connection?.name || 'document intake'} · {data.contractVersion}</p>
          <p className="text-xs font-bold">Live document staging</p>
        </div>
        <button type="button" className="btn" onClick={monitor.reload}>Refresh</button>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-2 text-center text-[10px] max-md:grid-cols-2">
        <div><p className="text-muted">Shown</p><p className="font-bold">{fmt(records.length)}</p></div>
        <div><p className="text-muted">Staged</p><p className="font-bold" style={{ color: 'var(--success)' }}>{fmt(staged)}</p></div>
        <div><p className="text-muted">Quarantined</p><p className="font-bold" style={{ color: quarantined ? 'var(--danger)' : 'var(--ink)' }}>{fmt(quarantined)}</p></div>
        <div><p className="text-muted">Scope</p><p className="font-mono text-[9px]">{data.scope?.businessId || '—'}</p></div>
      </div>
      {latest.length === 0 ? (
        <p className="mt-3 text-[11px] text-muted">ยังไม่มีเอกสารเข้าคิว staging</p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-[#ECEEF1]">
          <table className="w-full min-w-[720px] text-left text-[10px]">
            <thead className="bg-[#FAFBFC] text-muted">
              <tr>
                <th className="px-2.5 py-2 font-semibold">Document</th>
                <th className="px-2.5 py-2 font-semibold">Domain / kind</th>
                <th className="px-2.5 py-2 font-semibold">Fields / methods</th>
                <th className="px-2.5 py-2 font-semibold">Status</th>
                <th className="px-2.5 py-2 font-semibold">Received</th>
              </tr>
            </thead>
            <tbody>
              {latest.map((record) => (
                <tr key={record.rawRecordId} className="border-t border-[#ECEEF1]">
                  <td className="px-2.5 py-2 font-mono">{record.documentId}</td>
                  <td className="px-2.5 py-2">{record.domain || '—'} / {record.kind || '—'}</td>
                  <td className="px-2.5 py-2">{record.fieldCount} · {(record.extractionMethods || []).join(', ') || '—'}</td>
                  <td className="px-2.5 py-2"><StatusPill status={record.processingStatus} /></td>
                  <td className="px-2.5 py-2 text-muted">{formatDate(record.receivedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

/**
 * @req FR-071 — Data Migration reads the full server-owned PipelineRun ledger
 * and keeps stale/missing evidence explicit; WorkItem metrics stay a separate
 * legacy projection and never become pipeline truth.
 * @spec ADR-030 D3-D6, SDD-042, SEC-008
 * @tested tests/unit/pipeline-monitor-ui.test.js
 */
function PipelineMonitorPanel({ listMonitor, detailMonitor }) {
  if (listMonitor.loading || (listMonitor.data?.runs?.length > 0 && detailMonitor.loading)) {
    return <Card><p className="text-[11px] text-muted" role="status">Loading PipelineRun evidence…</p></Card>
  }
  if (listMonitor.error || detailMonitor.error) {
    return (
      <Card>
        <p className="text-xs font-bold" style={{ color: 'var(--danger)' }}>Full pipeline status unavailable</p>
        <p className="mt-1 text-[11px] text-muted">{listMonitor.error || detailMonitor.error}</p>
        <button type="button" className="btn mt-2" onClick={listMonitor.reload}>Retry</button>
      </Card>
    )
  }

  const runs = Array.isArray(listMonitor.data?.runs) ? listMonitor.data.runs : []
  const pipelineRun = detailMonitor.data
  if (!runs.length || !pipelineRun) {
    return (
      <Card warm>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[9px] text-muted">Codex execution → Zuri monitor</p>
            <p className="text-xs font-bold">No pipeline run evidence</p>
          </div>
          <StatusPill status="UNKNOWN" />
        </div>
        <p className="mt-2 text-[11px] text-muted">ยังไม่มี PipelineRun ที่ส่ง evidence เข้ามา จึงไม่แสดง progress แทนงานจริง</p>
      </Card>
    )
  }

  const run = pipelineRun.run || runs[0]
  const stages = Array.isArray(pipelineRun.stageTimeline) ? pipelineRun.stageTimeline : []
  const reconciliations = Array.isArray(pipelineRun.reconciliations) ? pipelineRun.reconciliations : []
  const firstFailure = pipelineRun.firstFailure
  const formatDate = (value) => formatDateTh(value, { withTime: true })

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[9px] text-muted">PipelineRun · {run.dataPipelineDefinitionId} · {run.executionContractId}</p>
          <p className="text-xs font-bold">Full pipeline evidence</p>
          <p className="mt-1 font-mono text-[9px] text-muted">Run ID: {run.executionRunId}</p>
        </div>
        <div className="flex items-center gap-2">
          <StatusPill status={pipelineRun.status || 'UNKNOWN'} />
          <button type="button" className="btn" onClick={listMonitor.reload}>Refresh</button>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-5 gap-2 text-center text-[10px] max-md:grid-cols-3">
        <div><p className="text-muted">Expected</p><p className="font-bold">{fmt(run.expectedCount)}</p></div>
        <div><p className="text-muted">Actual</p><p className="font-bold">{fmt(run.actualCount)}</p></div>
        <div><p className="text-muted">Failed</p><p className="font-bold" style={{ color: run.failedCount ? 'var(--danger)' : 'var(--ink)' }}>{fmt(run.failedCount)}</p></div>
        <div><p className="text-muted">Reconciled</p><p className="font-bold">{fmt(pipelineRun.reconciliation?.actualCount)}</p></div>
        <div><p className="text-muted">Heartbeat</p><p className="font-mono text-[9px]">{formatDate(pipelineRun.freshness?.lastHeartbeatAt)}</p></div>
      </div>
      {firstFailure ? (
        <div className="mt-3 rounded-lg border border-[#F3C7C7] bg-[#FFF8F8] px-3 py-2 text-[10px]">
          <p className="font-bold" style={{ color: 'var(--danger)' }}>First failure · {firstFailure.pipelineStageId}</p>
          <p className="mt-1 text-muted">{firstFailure.failureCode} · step {firstFailure.executionStepId} · attempt {firstFailure.attemptId}</p>
        </div>
      ) : null}
      <div className="mt-3 grid grid-cols-2 gap-3 max-md:grid-cols-1">
        <div>
          <p className="mb-1 text-[10px] font-bold">Stage timeline</p>
          <div className="space-y-1.5">
            {stages.map((stage) => (
              <div key={stage.executionStepId} className="flex items-center justify-between gap-2 rounded-lg border border-[#ECEEF1] px-2 py-1.5 text-[9px]">
                <span className="font-mono">{stage.pipelineStageId}</span>
                <StatusPill status={stage.status} />
              </div>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-[10px] font-bold">Reconciliation / gates</p>
          <p className="text-[10px] text-muted">Reconciliation: {reconciliations[0]?.result || 'UNKNOWN'}</p>
          <p className="mt-1 text-[10px] text-muted">Gates: {(pipelineRun.gates || []).map((gate) => `${gate.gateId || 'run-gate'}=${gate.status}`).join(', ') || 'UNKNOWN'}</p>
          <p className="mt-1 text-[10px] text-muted">Replay worker: {pipelineRun.replay?.workerExecution || 'not requested'}</p>
        </div>
      </div>
    </Card>
  )
}

export function MigrationMonitor({ workstream, reload }) {
  const datasets = workstream.items.filter((i) => i.subtype === 'DATASET' || i.metrics.recordsTotal)
  const businessId = workstream.project?.businessId || null
  const intakePath = businessId ? `/api/ingest/documents?businessId=${encodeURIComponent(businessId)}&limit=25` : null
  const intake = useFetch(intakePath, [businessId])
  const pipelineListPath = businessId ? `/api/pipelines/runs?businessId=${encodeURIComponent(businessId)}&limit=1` : null
  const pipelineList = useFetch(pipelineListPath, [businessId])
  const latestExecutionRunId = pipelineList.data?.runs?.[0]?.executionRunId || null
  const pipelineDetailPath = latestExecutionRunId ? `/api/pipelines/runs/${encodeURIComponent(latestExecutionRunId)}` : null
  const pipelineDetail = useFetch(pipelineDetailPath, [latestExecutionRunId])

  return (
    <div className="space-y-3">
      {businessId ? <PipelineMonitorPanel listMonitor={pipelineList} detailMonitor={pipelineDetail} /> : null}
      {businessId ? <DocumentIntakePanel monitor={intake} /> : null}
      {datasets.length === 0 && <EmptyState title="No datasets tracked" hint="Add DATASET items with recordsTotal/validated metrics." />}
      {datasets.map((d) => {
        const m = d.metrics
        const pct = m.recordsTotal > 0 ? Math.round(((m.validated || 0) / m.recordsTotal) * 100) : 0
        return (
          <Card key={d.id}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[9px] text-muted">{d.code}</p>
                <p className="text-xs font-bold">{d.title}</p>
              </div>
              <StatusSelect entity="work" id={d.id} value={d.status} statuses={WORK_STATUSES} onChanged={reload} />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="flex-1"><ProgressBar percent={pct} tone="blue" label={`${d.title} validation`} /></div>
              <span className="text-xs font-bold">{pct}%</span>
            </div>
            <div className="mt-2 grid grid-cols-5 gap-2 text-center text-[10px] max-md:grid-cols-3">
              <div><p className="text-muted">Total</p><p className="font-bold">{fmt(m.recordsTotal)}</p></div>
              <div><p className="text-muted">Processed</p><p className="font-bold">{fmt(m.processed)}</p></div>
              <div><p className="text-muted">Validated</p><p className="font-bold" style={{ color: 'var(--success)' }}>{fmt(m.validated)}</p></div>
              <div><p className="text-muted">Failed</p><p className="font-bold" style={{ color: 'var(--danger)' }}>{fmt(m.failed)}</p></div>
              <div><p className="text-muted">Reconciled</p><p className="font-bold">{fmt(m.reconciled)}</p></div>
            </div>
          </Card>
        )
      })}
    </div>
  )
}

/** 3. B2B_SALES — weighted pipeline board. */
export function SalesPipeline({ workstream, reload }) {
  // @req FR-009 — the same population the calculator sums over (activeItems),
  // not the raw list: a cancelled deal used to count here and not there.
  const deals = activeItems(workstream.items).filter((i) => i.subtype === 'DEAL' || i.numericValue != null)
  const stages = ['Discovery', 'Proposal', 'Negotiation', 'Won']
  // Stored stage names stay as-is (they key d.metadata.stage); only the label is Thai.
  const STAGE_LABEL_TH = { Discovery: 'ทำความรู้จัก', Proposal: 'เสนอราคา', Negotiation: 'เจรจา', Won: 'ปิดการขายได้' }
  const stageOf = (d) =>
    d.status === 'DONE' ? 'Won' : d.metadata.stage && stages.includes(d.metadata.stage) ? d.metadata.stage : 'Discovery'
  const totals = {
    pipeline: deals.reduce((s, d) => s + (d.numericValue || 0), 0),
    weighted: deals.reduce((s, d) => s + (d.status === 'DONE' ? d.numericValue || 0 : (d.numericValue || 0) * (d.probability || 0)), 0),
    won: deals.filter((d) => d.status === 'DONE').reduce((s, d) => s + (d.numericValue || 0), 0),
  }
  return (
    <div>
      <div className="mb-3 grid grid-cols-3 gap-3 max-md:grid-cols-1">
        <Card><p className="text-[10px] text-muted">มูลค่าดีลทั้งหมด</p><p className="text-lg font-bold">{formatMoneyTh(totals.pipeline)}</p></Card>
        <Card><p className="text-[10px] text-muted">มูลค่าถ่วงน้ำหนักตามโอกาสปิดการขาย</p><p className="text-lg font-bold" style={{ color: 'var(--brand)' }}>{formatMoneyTh(Math.round(totals.weighted))}</p></Card>
        <Card><p className="text-[10px] text-muted">รายได้ที่ปิดการขายได้</p><p className="text-lg font-bold" style={{ color: 'var(--success)' }}>{formatMoneyTh(totals.won)}</p></Card>
      </div>
      <div className="grid grid-cols-4 gap-2.5 overflow-x-auto max-md:grid-cols-1">
        {stages.map((stage) => {
          const stageDeals = deals.filter((d) => stageOf(d) === stage)
          const stageValue = stageDeals.reduce((s, d) => s + (d.numericValue || 0), 0)
          return (
            <div key={stage} className="min-h-[180px] rounded-xl border border-[#ECEEF1] bg-[#FAFBFC] p-2.5">
              <div className="mb-2 flex justify-between text-[9px] font-extrabold text-[#8A94A1]">
                <span>{STAGE_LABEL_TH[stage] || stage}</span><span>{formatMoneyTh(stageValue)}</span>
              </div>
              {stageDeals.map((d) => (
                <div key={d.id} className="mb-2 rounded-xl border border-[#E8EAED] bg-white p-2.5">
                  <p className="text-[11px] font-bold">{d.title}</p>
                  <div className="mt-1.5 flex items-center justify-between text-[9px]">
                    <span className="font-bold">{formatMoneyTh(d.numericValue)}</span>
                    <span className="text-muted">{d.probability != null ? `${Math.round(d.probability * 100)}%` : '—'}</span>
                  </div>
                  <div className="mt-1.5">
                    <StatusSelect entity="work" id={d.id} value={d.status} statuses={WORK_STATUSES} onChanged={reload} />
                  </div>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** 4. B2C_CAMPAIGN — Campaign Control (KPI cards + creatives). */
export function CampaignControl({ workstream, reload, progress }) {
  const kpis = progress?.evidence?.kpis || []
  return (
    <div>
      {kpis.length > 0 ? (
        <div className="mb-3 grid grid-cols-4 gap-3 max-md:grid-cols-2">
          {kpis.map((k) => (
            <Card key={k.key}>
              <p className="text-[10px] text-muted">{k.label}</p>
              <p className="text-lg font-bold">{fmt(k.actual)}</p>
              <p className="text-[10px] text-muted">เป้าหมาย {fmt(k.target)} {k.direction === 'down' ? '(ยิ่งน้อยยิ่งดี)' : ''}</p>
              <div className="mt-1.5"><ProgressBar percent={k.attainment * 100} label={`ความสำเร็จของ ${k.label}`} /></div>
            </Card>
          ))}
        </div>
      ) : (
        <p className="mb-3 rounded-lg px-3 py-2 text-[10px]" style={{ background: 'var(--warning-bg)', color: 'var(--warning)' }}>
          ยังไม่ได้ตั้งเป้าหมายตัวชี้วัดให้แคมเปญนี้
        </p>
      )}
      <SectionTitle caption="งานสร้างสรรค์ กลุ่มเป้าหมาย และการทดลองในแคมเปญนี้">ชิ้นงานของแคมเปญ</SectionTitle>
      <DataTable
        columns={[
          { key: 'title', label: 'ชิ้นงาน' },
          { key: 'subtype', label: 'ประเภท', render: (r) => workItemTypeLabelTh(r.subtype) },
          { key: 'leads', label: 'ผู้สนใจ', render: (r) => fmt(r.metrics.leads) },
          { key: 'conversions', label: 'ปิดการขาย', render: (r) => fmt(r.metrics.conversions) },
          { key: 'revenue', label: 'รายได้', render: (r) => formatMoneyTh(r.metrics.revenue) },
          { key: 'spend', label: 'ค่าใช้จ่าย', render: (r) => formatMoneyTh(r.metrics.spend) },
          {
            key: 'status', label: 'สถานะ',
            render: (r) => <StatusSelect entity="work" id={r.id} value={r.status} statuses={WORK_STATUSES} onChanged={reload} />,
          },
        ]}
        rows={workstream.items}
        empty={<EmptyState title="ยังไม่มีชิ้นงานแคมเปญ" hint="เพิ่มงานสร้างสรรค์ กลุ่มเป้าหมาย หรือการทดลอง พร้อมตัวชี้วัด" />}
      />
    </div>
  )
}

/** 5. PRODUCT_LAUNCH — Launch Timeline (milestones + gates). */
export function LaunchTimeline({ workstream, reload }) {
  const milestones = [...(workstream.milestones || [])].sort((a, b) =>
    String(a.targetAt || '9999').localeCompare(String(b.targetAt || '9999'))
  )
  return (
    <div className="grid grid-cols-[1.5fr_1fr] gap-3 max-md:grid-cols-1">
      <Card>
        <SectionTitle caption="เหตุการณ์สำคัญมีน้ำหนักต่อความพร้อมในการเปิดตัว">เหตุการณ์สำคัญ</SectionTitle>
        {milestones.length === 0 && <p className="text-xs text-muted">ยังไม่มีเหตุการณ์สำคัญ</p>}
        <div className="space-y-2">
          {milestones.map((m) => (
            <div key={m.id} className="flex items-center gap-3 rounded-xl border border-[#ECEEF1] bg-[#FAFBFC] p-2.5">
              <div className="flex-1">
                <p className="text-xs font-bold">{m.title}</p>
                <p className="text-[10px] text-muted">น้ำหนัก {m.weight}{m.targetAt ? ` · เป้าหมาย ${formatDateTh(m.targetAt)}` : ''}</p>
              </div>
              <StatusSelect entity="milestone" id={m.id} value={m.status} statuses={MILESTONE_STATUSES} onChanged={reload} />
            </div>
          ))}
        </div>
      </Card>
      <div>
        <Card>
          <SectionTitle caption="ด่านตรวจที่ต้องผ่านจะจำกัดความพร้อมไว้จนกว่าจะผ่าน">ด่านตรวจก่อนเปิดตัว</SectionTitle>
          <div className="space-y-2">
            {(workstream.gates || []).map((g) => (
              <div key={g.id} className={`gate-row ${g.status === 'PASSED' ? 'done' : g.status === 'BLOCKED' ? 'blocked' : ''}`}>
                <div className="flex items-center justify-between gap-2">
                  <b className="text-[11px]">{g.title}</b>
                  <StatusSelect entity="gate" id={g.id} value={g.status} statuses={GATE_STATUSES} onChanged={reload} />
                </div>
                <small className="text-muted">{g.required ? 'ต้องผ่าน' : 'ไม่บังคับ'}</small>
              </div>
            ))}
            {(workstream.gates || []).length === 0 && <p className="text-xs text-muted">ยังไม่มีด่านตรวจ</p>}
          </div>
        </Card>
        <Card className="mt-3">
          <SectionTitle>สิ่งที่ต้องส่งมอบ</SectionTitle>
          {workstream.items.map((i) => (
            <div key={i.id} className="mb-2 flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold">{i.title}</span>
              <StatusSelect entity="work" id={i.id} value={i.status} statuses={WORK_STATUSES} onChanged={reload} />
            </div>
          ))}
          {workstream.items.length === 0 && <p className="text-xs text-muted">ยังไม่มีสิ่งที่ต้องส่งมอบ</p>}
        </Card>
      </div>
    </div>
  )
}

/** 6. OPERATIONS — Operations Board (checklists, SLA, issues). */
export function OperationsBoard({ workstream, reload }) {
  const checklists = workstream.items.filter((i) => i.subtype === 'CHECKLIST_ITEM')
  const issues = workstream.items.filter((i) => i.subtype === 'ISSUE')
  const others = workstream.items.filter((i) => !['CHECKLIST_ITEM', 'ISSUE'].includes(i.subtype))
  // @req FR-009 — same population as slaScore; see activeItems.
  const opsItems = activeItems(workstream.items)
  const slaMet = opsItems.reduce((s, i) => s + (i.metrics.slaMet || 0), 0)
  const slaTotal = opsItems.reduce((s, i) => s + (i.metrics.slaTotal || 0), 0)
  const incidents = opsItems.reduce((s, i) => s + (i.metrics.incidents || 0), 0)
  return (
    <div>
      <div className="mb-3 grid grid-cols-3 gap-3 max-md:grid-cols-1">
        <Card><p className="text-[10px] text-muted">ผ่านเกณฑ์บริการ</p><p className="text-lg font-bold">{slaTotal > 0 ? `${Math.round((slaMet / slaTotal) * 100)}%` : '—'}</p><p className="text-[9px] text-muted">{fmt(slaMet)} / {fmt(slaTotal)} ครั้งที่ผ่าน</p></Card>
        <Card><p className="text-[10px] text-muted">เหตุขัดข้องที่ยังเปิดอยู่</p><p className="text-lg font-bold" style={{ color: incidents > 0 ? 'var(--danger)' : 'var(--success)' }}>{incidents}</p></Card>
        <Card><p className="text-[10px] text-muted">รายการงานประจำ</p><p className="text-lg font-bold">{workstream.items.length}</p></Card>
      </div>
      <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
        <Card>
          <SectionTitle>รายการตรวจและงานประจำ</SectionTitle>
          {[...checklists, ...others].map((i) => (
            <div key={i.id} className="mb-2 flex items-center justify-between gap-2 text-[11px]">
              <div>
                <p className="font-semibold">{i.title}</p>
                {i.metrics.slaTotal > 0 && <p className="text-[10px] text-muted">ผ่านเกณฑ์ {i.metrics.slaMet || 0}/{i.metrics.slaTotal}</p>}
              </div>
              <StatusSelect entity="work" id={i.id} value={i.status} statuses={WORK_STATUSES} onChanged={reload} />
            </div>
          ))}
          {checklists.length + others.length === 0 && <p className="text-xs text-muted">ยังไม่มีรายการตรวจ</p>}
        </Card>
        <Card>
          <SectionTitle>ประเด็นปัญหา</SectionTitle>
          {issues.map((i) => (
            <div key={i.id} className="mb-2 flex items-center justify-between gap-2 text-[11px]">
              <div>
                <p className="font-semibold">{i.title}</p>
                {i.metrics.incidents > 0 && <p className="text-[9px]" style={{ color: 'var(--danger)' }}>{i.metrics.incidents} เหตุขัดข้อง</p>}
              </div>
              <StatusSelect entity="work" id={i.id} value={i.status} statuses={WORK_STATUSES} onChanged={reload} />
            </div>
          ))}
          {issues.length === 0 && <p className="text-xs text-muted">ไม่มีประเด็นปัญหาที่ค้างอยู่</p>}
        </Card>
      </div>
    </div>
  )
}

/** 7. BUSINESS_EXPANSION — Expansion Portfolio (readiness dimensions). */
export function ExpansionPortfolio({ workstream, reload, progress }) {
  const dimensions = progress?.evidence?.dimensions || []
  const sites = workstream.containers.filter((c) => c.subtype === 'EXPANSION_SITE' || c.subtype === 'EXPANSION_INITIATIVE')
  return (
    <div>
      {sites.length > 0 && (
        <p className="mb-2 text-[10px] text-muted">สาขา/โครงการ: <b>{sites.map((s) => s.title).join(', ')}</b></p>
      )}
      <div className="grid grid-cols-[1fr_1.4fr] gap-3 max-md:grid-cols-1">
        <Card>
          <SectionTitle caption="ความพร้อมถ่วงน้ำหนักในแต่ละด้าน">ความพร้อม</SectionTitle>
          {dimensions.length === 0 && <p className="text-xs text-muted">ยังไม่มีข้อมูลความพร้อม</p>}
          <div className="space-y-2">
            {dimensions.map((d) => (
              <div key={d.name} className="flex items-center gap-2">
                <span className="w-20 text-[10px] font-bold capitalize">{d.name}</span>
                <div className="flex-1"><ProgressBar percent={d.percent} tone={d.percent === 100 ? 'green' : undefined} label={`ความพร้อมด้าน ${d.name}`} /></div>
                <span className="w-10 text-right text-[10px] font-semibold">{formatProgressPercent(d.percent)}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-2">
            {(workstream.gates || []).map((g) => (
              <div key={g.id} className={`gate-row ${g.status === 'PASSED' ? 'done' : g.status === 'BLOCKED' ? 'blocked' : ''}`}>
                <div className="flex items-center justify-between gap-2">
                  <b className="text-[11px]">{g.title}</b>
                  <StatusSelect entity="gate" id={g.id} value={g.status} statuses={GATE_STATUSES} onChanged={reload} />
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <SectionTitle caption="การอนุมัติและงานเตรียมการ">งานที่ต้องทำ</SectionTitle>
          {workstream.items.map((i) => (
            <div key={i.id} className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[#ECEEF1] bg-[#FAFBFC] p-2.5 text-[11px]">
              <div>
                <p className="font-semibold">{i.title}</p>
                <p className="text-[10px] capitalize text-muted">{(i.metadata.dimension || 'ทั่วไป')} · {workItemTypeLabelTh(i.subtype)} · น้ำหนัก {i.weight}</p>
              </div>
              <StatusSelect entity="work" id={i.id} value={i.status} statuses={WORK_STATUSES} onChanged={reload} />
            </div>
          ))}
          {workstream.items.length === 0 && <p className="text-xs text-muted">ยังไม่มีงานขยายธุรกิจ</p>}
        </Card>
      </div>
    </div>
  )
}

export const MODE_BODIES = {
  SOFTWARE_SPRINT: SprintBoard,
  DATA_MIGRATION: MigrationMonitor,
  B2B_SALES: SalesPipeline,
  B2C_CAMPAIGN: CampaignControl,
  PRODUCT_LAUNCH: LaunchTimeline,
  OPERATIONS: OperationsBoard,
  BUSINESS_EXPANSION: ExpansionPortfolio,
}
