import Link from 'next/link'

// @req FR-044 — an unknown URL answers with a Thai page that leads back to the
//   entry surfaces instead of the framework's English default.
// @spec ADR-015, SDD-022
// @tested tests/unit/error-pages.test.js
import EntryShell from '@/components/layouts/EntryShell'

export const metadata = { title: 'ไม่พบหน้าที่ต้องการ — Zuri' }

export default function NotFound() {
  return (
    <EntryShell backdrop label="ไม่พบหน้าที่ต้องการ">
      <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--action-primary)' }}>
        404
      </p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight">ไม่พบหน้าที่ต้องการ</h1>
      <p className="mt-2 text-sm leading-6 text-muted">
        ลิงก์นี้อาจไม่ถูกต้อง หรือหน้านี้ถูกย้ายไปแล้ว กรุณากลับไปหน้าหลักหรือเข้าสู่ระบบอีกครั้ง
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/" className="btn btn-primary inline-flex min-h-11 items-center justify-center">กลับหน้าหลัก</Link>
        <Link href="/login" className="btn inline-flex min-h-11 items-center justify-center">เข้าสู่ระบบ</Link>
      </div>
    </EntryShell>
  )
}
