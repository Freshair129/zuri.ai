'use client'

// @req FR-299 — the project board below 768px: one status at a time, moved with
//   the arrows or a swipe, a proportion bar for all seven, and a ⋯ button that
//   moves a card without dragging. Back closes one layer.
// @req FR-063 — the same cards and columns as the desktop board.
// @req FR-085 — a held card says so before any attempt.
// @spec ADR-125 D4, D5, D6 — presentation only; no new write.
// @tested tests/unit/work-board-phone.test.js, tests/e2e/fr299-mobile-work.spec.js

import { useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, ChevronRight, MoreHorizontal } from 'lucide-react'
import { TruncationNotice } from '@/components/ui'
import { LoadFailure } from '@/components/phone/PhoneNotices'
import { useBackLayers } from '@/lib/use-back-layers'
import { workItemTypeLabelTh } from '@/lib/presentation/labels-th'
import { defaultBoardStatus, statusCounts, stepStatus, swipeStep } from '@/lib/work-board-view'
import { LoadingCard } from '../useApi'
import WorkReleaseNotice from '../WorkReleaseNotice'
import WorkpackageModal from '../WorkpackageModal'
import MoveStatusSheet from './MoveStatusSheet'

function Card({ item, onOpen, onMove }) {
  return (
    <li data-work-card={item.id} className="relative rounded-2xl border border-[var(--border)] bg-white p-3">
      {/* The whole card opens the editor; the ⋯ button and notice sit above it. */}
      <button type="button" onClick={() => onOpen(item)} aria-label={`เปิดรายละเอียด ${item.title}`} className="absolute inset-0 rounded-2xl" />
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-md bg-[var(--surface-mid)] px-2 py-0.5 text-[11.5px] font-bold text-muted">{workItemTypeLabelTh(item.subtype)}</span>
        <button type="button" onClick={() => onMove(item)} aria-label={`ย้ายสถานะ ${item.title}`} className="relative -my-2 -mr-2 grid h-[44px] w-[44px] place-items-center rounded-xl text-muted">
          <MoreHorizontal size={20} aria-hidden />
        </button>
      </div>
      <p className="mt-1 text-[14px] font-bold leading-snug">{item.title}</p>
      <div className="mt-1 flex items-center justify-between gap-2 text-[12px] text-muted">
        <span className="min-w-0 truncate">{item.workstream?.name || ''}</span>
        <span className="shrink-0">น้ำหนัก {item.weight}</span>
      </div>
      {item.release?.held && <div className="relative"><WorkReleaseNotice release={item.release} /></div>}
    </li>
  )
}

export default function PhoneBoard({ projectId, columns, data, loading, error, errorStatus, reload }) {
  const [chosen, setChosen] = useState(null)
  const [moving, setMoving] = useState(null)
  const [detail, setDetail] = useState(null)
  const [message, setMessage] = useState(null)
  const touch = useRef(null)
  useBackLayers([moving && (() => setMoving(null)), detail && (() => setDetail(null))].filter(Boolean))

  const items = data?.items || []
  const counts = statusCounts(items)
  // Fixed once the cards arrive, so a move never jumps to another column.
  if (data && !chosen) setChosen(defaultBoardStatus(counts))
  const status = chosen || defaultBoardStatus(counts)
  const at = columns.findIndex((column) => column.key === status)
  const column = columns[at]
  const cards = items.filter((item) => item.status === status)
  const step = (delta) => { setMessage(null); setChosen(stepStatus(status, delta)) }
  const arrow = 'grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl border border-[var(--border)] bg-white disabled:opacity-40'

  return (
    <div>
      {!data && loading && <LoadingCard />}
      {error && <LoadFailure status={errorStatus} deniedTitle="คุณยังไม่มีสิทธิ์ดูงานของโปรเจกต์นี้" failedTitle="โหลดบอร์ดไม่สำเร็จ" onRetry={reload} />}
      {message && <p role="status" className="mb-2 rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">{message}</p>}
      {data?.truncated && <TruncationNotice limit={data.limit} noun="รายการงาน" hint="บางการ์ดยังไม่แสดงบนบอร์ดนี้" />}
      {data && items.length === 0 && (
        <div className="px-4 pt-8 text-center">
          <p className="text-[18px] font-extrabold">ยังไม่มีงานในโปรเจกต์นี้</p>
          <p className="mt-1.5 text-[14px] text-muted">นำเข้าแผนงานเพื่อเริ่มติดตามงาน</p>
          <Link href={`/projects/${projectId}/import`} className="btn btn-primary mt-4 inline-flex h-[48px] items-center !text-[#1A1710]">นำเข้าแผนงาน</Link>
        </div>
      )}
      {data && items.length > 0 && (
        <>
          <div aria-hidden className="flex h-[10px] overflow-hidden rounded-full bg-[var(--surface-mid)]">
            {columns.filter((c) => counts[c.key]).map((c) => <span key={c.key} style={{ flex: counts[c.key], background: c.color }} />)}
          </div>
          <p className="mt-1 text-[12px] text-muted" data-testid="board-summary">{items.length} งาน · เสร็จแล้ว {counts.DONE} · ติดขัด {counts.BLOCKED}</p>
          <div
            className="min-h-[50vh]"
            onTouchStart={(event) => { touch.current = event.touches[0] }}
            onTouchEnd={(event) => {
              if (!touch.current) return
              const end = event.changedTouches[0]
              const delta = swipeStep(end.clientX - touch.current.clientX, end.clientY - touch.current.clientY)
              touch.current = null
              if (delta) step(delta)
            }}
          >
            <div className="mt-2 flex items-center gap-2">
              <button type="button" className={arrow} aria-label="สถานะก่อนหน้า" disabled={at === 0} onClick={() => step(-1)}><ChevronLeft size={20} aria-hidden /></button>
              <div className="min-w-0 flex-1 text-center" aria-live="polite">
                <h2 className="text-[16px] font-bold">
                  <span aria-hidden className="mr-1.5 inline-block h-[10px] w-[10px] rounded-full" style={{ background: column.color }} />
                  {column.label} · {cards.length}
                </h2>
                <p className="text-[12px] text-muted">{at + 1} จาก {columns.length} สถานะ · ปัดซ้าย-ขวา</p>
              </div>
              <button type="button" className={arrow} aria-label="สถานะถัดไป" disabled={at === columns.length - 1} onClick={() => step(1)}><ChevronRight size={20} aria-hidden /></button>
            </div>
            <ul aria-label={`งานสถานะ ${column.label}`} className="mt-2 grid gap-2.5">
              {cards.map((item) => <Card key={item.id} item={item} onOpen={setDetail} onMove={(next) => { setMessage(null); setMoving(next) }} />)}
            </ul>
            {cards.length === 0 && <p className="mt-6 text-center text-[14px] text-muted">ไม่มีงานในสถานะนี้</p>}
          </div>
        </>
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
            setMessage(`ย้าย “${item.title}” ไป ${columns.find((c) => c.key === next)?.label} แล้ว`)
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
