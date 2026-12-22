'use client'

// @req FR-299 — the work list below 768px: rows grouped by work stream with the
//   status at the end of each, three shortcut filters, the desktop filters and
//   the three intake actions behind sheets. Back closes one layer.
// @req FR-005 — the same rows and filters as the desktop table; the parent owns
//   the filter state and the request.
// @spec ADR-125 D4, D5, D6 — presentation only; no new write.
// @tested tests/unit/work-board-phone.test.js, tests/e2e/fr299-mobile-work.spec.js

import { useState } from 'react'
import { ListFilter, Plus, Sparkles, UploadCloud } from 'lucide-react'
import BottomSheet from '@/components/layouts/BottomSheet'
import { TruncationNotice } from '@/components/ui'
import { LoadFailure } from '@/components/phone/PhoneNotices'
import { useBackLayers } from '@/lib/use-back-layers'
import { workItemTypeLabelTh } from '@/lib/presentation/labels-th'
import { WORK_CHIPS, groupByStream, rowsForChip } from '@/lib/work-board-view'
import { LoadingCard } from '../useApi'
import WorkpackageModal from '../WorkpackageModal'
import MoveStatusSheet from './MoveStatusSheet'

const TONE = {
  BLOCKED: 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]',
  REVIEW: 'bg-[var(--warning-bg)] text-[var(--text)]',
  DONE: 'bg-[var(--status-success-bg)] text-[var(--status-success)]',
}

function FilterSheet({ filters, businesses, onClose }) {
  const control = 'input mt-1 h-[48px] w-full !text-[16px]'
  return (
    <BottomSheet title="ตัวกรอง" onClose={onClose}>
      <div className="grid gap-3">
        <label className="block text-[13px] font-bold">ค้นหารายการงาน
          <input type="search" className={control} value={filters.q} onChange={(e) => filters.setQ(e.target.value)} />
        </label>
        {businesses.length > 0 && (
          <label className="block text-[13px] font-bold">ธุรกิจ
            <select className={control} value={filters.businessId} onChange={(e) => filters.setBusinessId(e.target.value)}>
              <option value="">ทุกธุรกิจ</option>
              {businesses.map((biz) => <option key={biz.id} value={biz.id}>{biz.name}</option>)}
            </select>
          </label>
        )}
        {filters.selects.map((select) => (
          <label key={select.label} className="block text-[13px] font-bold">{select.label}
            <select className={control} value={select.value} onChange={(e) => select.onChange(e.target.value)}>
              <option value="">{select.all}</option>
              {select.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        ))}
        <button type="button" className="btn btn-primary h-[48px] w-full !text-[#1A1710]" onClick={onClose}>ดูผลลัพธ์</button>
      </div>
    </BottomSheet>
  )
}

export default function PhoneWorkList({ projectId, columns, data, loading, error, errorStatus, reload, rows, filters, businesses, intake }) {
  const [chip, setChip] = useState('unfinished')
  const [sheet, setSheet] = useState(null) // 'filter' | 'add'
  const [moving, setMoving] = useState(null)
  const [detail, setDetail] = useState(null)
  const [message, setMessage] = useState(null)
  useBackLayers([
    sheet && (() => setSheet(null)),
    moving && (() => setMoving(null)),
    detail && (() => setDetail(null)),
    intake.openClose,
  ].filter(Boolean))

  // A status picked in the filter sheet replaces the shortcut chips.
  const active = filters.status ? null : chip
  const shown = rowsForChip(rows, active)
  const items = data?.items || []
  const filtered = Boolean(filters.q || filters.status || filters.subtype || filters.mode || filters.businessId)
  const label = (status) => columns.find((column) => column.key === status)?.label || status
  const chipClass = (on) => `flex min-h-[44px] shrink-0 items-center rounded-full border px-3 text-[13px] ${on ? 'border-[var(--brand)] bg-[var(--brand-surface)] font-bold' : 'border-[var(--border)] bg-white text-muted'}`
  const add = (open) => { setSheet(null); open() }

  return (
    <div className="pb-20">
      {!projectId && <h1 className="mb-2 text-[20px] font-extrabold">งานทั้งหมด</h1>}
      <div role="group" aria-label="ตัวกรองด่วน" className="flex flex-wrap gap-1.5">
        {WORK_CHIPS.map(([key, text]) => (
          <button key={key} type="button" aria-pressed={active === key} disabled={Boolean(filters.status)} onClick={() => setChip(chip === key ? null : key)} className={chipClass(active === key)}>
            {text} {rowsForChip(rows, key).length}
          </button>
        ))}
        <button type="button" aria-label="ตัวกรอง" onClick={() => setSheet('filter')} className={`${chipClass(filtered)} w-[44px] justify-center !px-0`}><ListFilter size={18} aria-hidden /></button>
      </div>
      {message && <p role="status" className="mt-2 rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">{message}</p>}
      {!data && loading && <div className="mt-3"><LoadingCard /></div>}
      {error && <div className="mt-3"><LoadFailure status={errorStatus} deniedTitle="คุณยังไม่มีสิทธิ์ดูรายการงานนี้" failedTitle="โหลดรายการงานไม่สำเร็จ" onRetry={reload} /></div>}
      {data?.truncated && <TruncationNotice limit={data.limit} noun="รายการงาน" hint="ลองกรองให้แคบลง ช่องค้นหาจะค้นเฉพาะรายการที่แสดงอยู่" />}
      {data && items.length === 0 && !filtered && (
        <div className="px-4 pt-8 text-center">
          <p className="text-[18px] font-extrabold">ยังไม่มีงาน</p>
          <p className="mt-1.5 text-[14px] text-muted">กด “งานใหม่” เพื่อสร้างงานหรือนำเข้าแผนงาน</p>
        </div>
      )}
      {data && shown.length === 0 && (items.length > 0 || filtered) && (
        <div className="pt-6 text-center">
          <p className="text-[14px] text-muted">ไม่มีงานในตัวกรองนี้</p>
          {active && rows.length > 0 && <button type="button" className="btn mt-2" onClick={() => setChip(null)}>ดูงานทั้งหมด</button>}
        </div>
      )}
      {data && groupByStream(shown, { withProject: !projectId }).map((group) => (
        <section key={group.key} className="mt-3">
          <h2 className="mb-1 text-[12px] font-bold text-muted">{group.label} · {group.items.length} งาน</h2>
          <ul className="rounded-2xl border border-[var(--border)] bg-white px-3">
            {group.items.map((item) => (
              <li key={item.id} className="border-t border-[var(--border)] first:border-t-0">
                <button type="button" data-testid="work-row" onClick={() => { setMessage(null); setMoving(item) }} className="flex min-h-[56px] w-full items-center gap-2 py-2 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-bold">{item.title}</span>
                    <span className="block truncate text-[12px] text-muted">
                      {workItemTypeLabelTh(item.subtype)} · น้ำหนัก {item.weight}{item.release?.held && ' · พักการปล่อยงาน'}
                    </span>
                  </span>
                  <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11.5px] font-bold ${TONE[item.status] || 'bg-[var(--surface-mid)] text-muted'}`}>{label(item.status)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <button type="button" onClick={() => setSheet('add')} className="btn btn-primary fixed bottom-[calc(78px+env(safe-area-inset-bottom))] right-3.5 z-30 flex h-[52px] items-center gap-2 !rounded-full px-5 font-extrabold !text-[#1A1710] shadow-lg">
        <Plus size={20} aria-hidden /> งานใหม่
      </button>

      {sheet === 'filter' && <FilterSheet filters={filters} businesses={businesses} onClose={() => setSheet(null)} />}
      {sheet === 'add' && (
        <BottomSheet title="เพิ่มงาน" onClose={() => setSheet(null)}>
          <div className="grid gap-2">
            <button type="button" className="btn flex h-[48px] items-center gap-2" onClick={() => add(intake.task)}><Plus size={18} aria-hidden /> งานใหม่หนึ่งรายการ</button>
            <button type="button" className="btn flex h-[48px] items-center gap-2" onClick={() => add(intake.plan)}><Sparkles size={18} aria-hidden /> ช่วยวางแผน</button>
            <button type="button" className="btn flex h-[48px] items-center gap-2" onClick={() => add(intake.upload)}><UploadCloud size={18} aria-hidden /> อัปโหลดแผนงาน (JSON/Excel)</button>
          </div>
        </BottomSheet>
      )}
      {moving && (
        <MoveStatusSheet
          key={moving.id}
          item={items.find((item) => item.id === moving.id) || moving}
          columns={columns}
          releaseUnknown={loading || Boolean(error)}
          onClose={() => setMoving(null)}
          onRefused={reload}
          onMoved={(item, next) => {
            setMoving(null)
            setMessage(`ย้าย “${item.title}” ไป ${label(next)} แล้ว`)
            reload()
          }}
          onOpenDetail={(item) => { setMoving(null); setDetail(item) }}
        />
      )}
      <div className="phone-work-form">
        <WorkpackageModal key={detail?.id} open={!!detail} item={detail} onClose={() => setDetail(null)} onSaved={reload} />
      </div>
    </div>
  )
}
