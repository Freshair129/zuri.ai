'use client'

import Link from 'next/link'

// @req FR-044 — a failed render of any route lands on a Thai recovery page that
//   stays outside the BusinessShell, like the other entry surfaces.
// @spec ADR-015, SDD-022 — EntryShell owns the minimal pre-routing surfaces.
// @tested tests/unit/error-pages.test.js
import EntryShell from '@/components/layouts/EntryShell'

// Never renders the error text or call stack: in production Next replaces the
// message with a generic string and a `digest`, and in dev the raw text can carry
// file paths. The digest is a hash, safe to quote to support.
export default function RouteError({ error, reset }) {
  const digest = typeof error?.digest === 'string' ? error.digest : ''
  return (
    <EntryShell backdrop label="เกิดข้อผิดพลาด">
      <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--action-primary)' }}>
        เกิดข้อผิดพลาด
      </p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight">ขออภัย ระบบขัดข้องชั่วคราว</h1>
      <p className="mt-2 text-sm leading-6 text-muted">
        เราไม่สามารถแสดงหน้านี้ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง หากยังพบปัญหาให้กลับไปหน้าหลักหรือติดต่อผู้ดูแลระบบ
      </p>
      {digest ? <p className="mt-3 text-xs text-muted">รหัสอ้างอิง: {digest}</p> : null}
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" onClick={() => reset()} className="btn btn-primary inline-flex min-h-11 justify-center">
          ลองใหม่อีกครั้ง
        </button>
        <Link href="/" className="btn inline-flex min-h-11 items-center justify-center">กลับหน้าหลัก</Link>
        <Link href="/login" className="btn inline-flex min-h-11 items-center justify-center">เข้าสู่ระบบ</Link>
      </div>
    </EntryShell>
  )
}
