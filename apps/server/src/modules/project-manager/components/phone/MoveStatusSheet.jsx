'use client'

// @req FR-299 — the "move status" sheet below 768px: all seven statuses, one
//   primary action, no dragging. A refused or lost save keeps the choice.
// @req FR-085 — the same release hold is explained before the attempt, and the
//   protected statuses wait for it, as in the desktop status control.
// @spec ADR-125 D5 — same PATCH /api/work/{id} as the desktop control.
// @tested tests/e2e/fr299-mobile-work.spec.js

import { useState } from 'react'
import BottomSheet from '@/components/layouts/BottomSheet'
import { PIPELINE_PROTECTED_WORK_STATUSES } from '@/lib/validation/enums'
import { api } from '../useApi'
import WorkReleaseNotice, { workReleaseError } from '../WorkReleaseNotice'

export default function MoveStatusSheet({ item, columns, releaseUnknown, onClose, onMoved, onRefused, onOpenDetail }) {
  const [status, setStatus] = useState(item.status)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const move = async () => {
    setBusy(true)
    setError(null)
    try {
      await api(`/api/work/${item.id}`, { method: 'PATCH', body: { status } })
      onMoved(item, status)
    } catch (err) {
      setError(err.status ? workReleaseError(err) : 'ตรวจสัญญาณอินเทอร์เน็ตแล้วกดย้ายอีกครั้ง')
      // Only an answered request is worth re-reading; offline would blank the list.
      if (err.status) onRefused()
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet title="ย้ายสถานะ" onClose={onClose}>
      <p className="text-[16px] font-bold">{item.title}</p>
      <p className="font-mono text-[12px] text-muted">{item.code}</p>
      <WorkReleaseNotice release={item.release} />
      <div role="radiogroup" aria-label="สถานะ" className="mt-2 grid grid-cols-2 gap-2">
        {columns.map((column) => (
          <label key={column.key} className={`flex min-h-[48px] items-center gap-2 rounded-xl border px-3 text-[14px] ${status === column.key ? 'border-[var(--brand)] bg-[var(--brand-surface)] font-bold' : 'border-[var(--border)]'}`}>
            <input
              type="radio"
              name="work-status"
              value={column.key}
              checked={status === column.key}
              disabled={busy || (column.key !== item.status && releaseUnknown && PIPELINE_PROTECTED_WORK_STATUSES.includes(column.key))}
              onChange={() => setStatus(column.key)}
              className="h-[18px] w-[18px] accent-[var(--brand)]"
            />
            {column.label}
          </label>
        ))}
      </div>
      {error && (
        <div role="alert" className="mt-2 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-bg)] p-3 text-[13px]">
          <p className="font-bold text-[var(--status-danger)]">ย้ายสถานะไม่สำเร็จ</p>
          <p className="break-words">{error}</p>
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <button type="button" className="btn h-[48px] flex-1" onClick={() => onOpenDetail(item)}>เปิดรายละเอียดงาน</button>
        <button type="button" className="btn btn-primary h-[48px] flex-1 !text-[#1A1710]" disabled={busy || status === item.status} onClick={move}>{busy ? 'กำลังย้าย…' : 'ย้าย'}</button>
      </div>
    </BottomSheet>
  )
}
