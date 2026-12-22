// @req FR-299 — below 768px the same data is drawn one status at a time.
// @req FR-085 — shared release holds and pre-attempt explanation on existing work surfaces.
// @tested tests/integration/work-release-gates.test.js, tests/e2e/pipeline-release-holds.spec.js
'use client'

import { useMemo, useState } from 'react'
import { CircleDashed, CircleDot, Loader, Eye, Ban, CircleCheck, XCircle } from 'lucide-react'
import { useFetch, LoadingCard } from '../components/useApi'
import { ErrorState, TruncationNotice } from '@/components/ui'
import WorkReleaseNotice from '../components/WorkReleaseNotice'
import WorkpackageModal from '../components/WorkpackageModal'
import PhoneBoard from '../components/phone/PhoneBoard'
import { useIsPhone } from '@/lib/use-is-phone'
import { WORK_STATUSES } from '@/lib/validation/enums'
import { workItemTypeLabelTh } from '@/lib/presentation/labels-th'

// @req FR-063 — one column per value of WORK_STATUSES, derived from enums.js
// rather than a hand-written list, so a status can never render in no column.
// Presentation-only metadata (label/color/icon) keyed by status; membership and
// order come from WORK_STATUSES itself, not from this map.
const COLUMN_META = {
  PLANNED: { label: 'รอทำ', color: '#9CA3AF', Icon: CircleDashed },
  READY: { label: 'พร้อมเริ่ม', color: '#3b82f6', Icon: CircleDot },
  IN_PROGRESS: { label: 'กำลังทำ', color: '#2563eb', Icon: Loader },
  REVIEW: { label: 'รอตรวจ', color: '#f59e0b', Icon: Eye },
  BLOCKED: { label: 'ติดขัด', color: '#C84B4B', Icon: Ban },
  DONE: { label: 'เสร็จแล้ว', color: '#238553', Icon: CircleCheck },
  CANCELLED: { label: 'ยกเลิก', color: '#6B7280', Icon: XCircle },
}
export const COLUMNS = WORK_STATUSES.map((key) => ({
  key,
  ...(COLUMN_META[key] || { label: key, color: '#9CA3AF', Icon: CircleDashed }),
}))

function Card({ item, onOpen }) {
  return (
    <div data-work-card={item.id}>
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-card)] p-3 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition hover:-translate-y-px hover:border-[#c3c9d4] hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[10px] font-bold text-[var(--muted-2)]">แพ็กเกจงาน</span>
        <span className="rounded-md bg-[var(--surface-mid)] px-1.5 py-0.5 text-[8.5px] font-semibold text-[var(--muted)]">
          {workItemTypeLabelTh(item.subtype)}
        </span>
      </div>
      <p className="mt-1 text-[13px] font-bold leading-snug text-[var(--text)]">{item.title}</p>
      <div className="mt-2 flex items-center justify-between text-[9px] text-muted">
        <span className="font-semibold">{item.workstream?.name || ''}</span>
        <span>น้ำหนัก {item.weight}</span>
      </div>
    </button>
    <WorkReleaseNotice release={item.release} />
    </div>
  )
}

export default function KanbanBoard({ projectId }) {
  const { data, loading, error, errorStatus, reload } = useFetch(`/api/work?projectId=${projectId}&release=1`)
  const [selected, setSelected] = useState(null)
  const phone = useIsPhone()

  const byStatus = useMemo(() => {
    const map = Object.fromEntries(COLUMNS.map((c) => [c.key, []]))
    for (const item of data?.items || []) {
      if (map[item.status]) map[item.status].push(item)
    }
    return map
  }, [data])

  if (phone) return <PhoneBoard projectId={projectId} columns={COLUMNS} {...{ data, loading, error, errorStatus, reload }} />
  if (loading) return <LoadingCard />
  if (error) return <ErrorState detail={error} retry={reload} />

  return (
    <>
    {/* @req FR-005 — the board is capped by the same listing as the table. A
        board silently missing cards reads as "there is no such work", which is
        exactly what FR-063 exists to prevent one level down. */}
    {data?.truncated && (
      <TruncationNotice limit={data.limit} noun="รายการงาน" hint="บางการ์ดยังไม่แสดงบนบอร์ดนี้" />
    )}
    <div className="flex gap-4 overflow-x-auto pb-4">
      {COLUMNS.map(({ key, label, color, Icon }) => {
        const items = byStatus[key] || []
        return (
          <div key={key} className="flex w-[260px] shrink-0 flex-col">
            <div className="mb-2 flex items-center gap-2 px-1">
              <Icon size={15} style={{ color }} aria-hidden />
              <span className="text-xs font-bold text-[var(--text)]">{label}</span>
              <span className="ml-auto rounded-md bg-[var(--surface-mid)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--muted)]">
                {items.length}
              </span>
            </div>
            <div className="flex min-h-[120px] flex-col gap-2 rounded-2xl bg-[var(--surface-mid)]/60 p-2">
              {items.length === 0 ? (
                <p className="grid h-24 place-items-center text-[10px] text-[var(--muted-2)]">ยังไม่มีงาน</p>
              ) : (
                items.map((it) => <Card key={it.id} item={it} onOpen={setSelected} />)
              )}
            </div>
          </div>
        )
      })}
    </div>
    <WorkpackageModal key={selected?.id} open={!!selected} item={selected} onClose={() => setSelected(null)} onSaved={reload} />
    </>
  )
}
