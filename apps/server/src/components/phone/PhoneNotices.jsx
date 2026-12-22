'use client'

// @req FR-299 — errors below 768px say what happened and what to press next, on
//   the screen where it happened: a failed load, a failed save (what was typed
//   stays), and no permission.
// @spec ADR-125 D5
// @tested tests/unit/commerce-orders-phone.test.js, tests/unit/inventory-phone.test.js,
//   tests/e2e/fr299-mobile-orders.spec.js, tests/e2e/fr299-mobile-inventory.spec.js

import Link from 'next/link'
import { AlertTriangle, Lock, RefreshCw } from 'lucide-react'
import { failureDetail } from '@/lib/phone-failure'

export function LoadFailure({ status, deniedTitle, failedTitle, onRetry, homeHref = '/overview', homeLabel = 'กลับหน้าหลัก' }) {
  // The reads answer the FR-072 404 to a viewer without the domain.
  if (status === 403 || status === 404) {
    return (
      <div role="alert" className="rounded-2xl border border-[var(--border)] bg-white p-4">
        <div className="flex items-start gap-3">
          <span className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-xl bg-[var(--surface-mid)] text-muted"><Lock size={20} aria-hidden /></span>
          <div className="min-w-0">
            <p className="font-bold">{deniedTitle}</p>
            <p className="text-[12px] text-muted">{homeHref === '/overview' ? 'ขอสิทธิ์จากเจ้าของธุรกิจ หรือกลับไปหน้าหลัก' : 'ขอสิทธิ์จากเจ้าของธุรกิจ'}</p>
          </div>
        </div>
        <Link href={homeHref} className="btn mt-3 flex h-[48px] w-full items-center justify-center">{homeLabel}</Link>
      </div>
    )
  }
  return (
    <div role="alert" className="rounded-2xl border border-[var(--border)] bg-white p-5 text-center">
      <p className="font-bold">{failedTitle}</p>
      <p className="mt-0.5 text-[12px] text-muted">ตรวจสัญญาณอินเทอร์เน็ตแล้วลองอีกครั้ง</p>
      <button type="button" className="btn mt-3 inline-flex items-center gap-1.5" onClick={onRetry}><RefreshCw size={15} aria-hidden /> ลองใหม่</button>
    </div>
  )
}

export function Feedback({ error, errorTitle, message, onReload, detail = failureDetail }) {
  return (
    <>
      {error && (
        <div role="alert" className="mb-3 rounded-2xl border border-[var(--status-danger)] bg-[var(--status-danger-bg)] p-3">
          <div className="flex items-start gap-2">
            <AlertTriangle size={20} aria-hidden className="shrink-0 text-[var(--status-danger)]" />
            <div className="min-w-0">
              <p className="font-bold text-[var(--status-danger)]">{errorTitle}</p>
              <p className="break-words text-[13px]">{detail(error)}</p>
            </div>
          </div>
          <button type="button" className="btn mt-2.5 w-full" onClick={onReload}>โหลดข้อมูลล่าสุด</button>
        </div>
      )}
      {message && <p role="status" className="mb-3 rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">{message}</p>}
    </>
  )
}
