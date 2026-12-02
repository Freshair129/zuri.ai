import Link from 'next/link'
import EntryShell from '@/components/layouts/EntryShell'

// @req FR-044, FR-043 — an unknown Project id answers with the same styled Thai
// not-found page as an unknown URL (src/app/not-found.jsx), with a way back,
// instead of a bare English ErrorState. It still renders without the PM shell:
// the BusinessShellGuard decides NOT_FOUND before AppShell mounts, so no module
// navigation or action of an unresolved Project is exposed.
// @spec ADR-015, SDD-022
// @tested tests/unit/business-shell-guard.test.js, tests/unit/error-pages.test.js

export default function ProjectNotFound() {
  return (
    <EntryShell backdrop label="ไม่พบโปรเจกต์ที่ต้องการ">
      <div role="alert">
        <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--action-primary)' }}>
          404
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">ไม่พบโปรเจกต์ที่ต้องการ</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          โปรเจกต์นี้อาจถูกลบหรือย้ายไปแล้ว หรือไม่ได้อยู่ในธุรกิจที่คุณเลือกอยู่ ลองกลับไปดูรายการโปรเจกต์ทั้งหมด
        </p>
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/projects" className="btn btn-primary inline-flex min-h-11 items-center justify-center">ดูโปรเจกต์ทั้งหมด</Link>
        <Link href="/overview" className="btn inline-flex min-h-11 items-center justify-center">กลับภาพรวมธุรกิจ</Link>
        <Link href="/businesses" className="btn inline-flex min-h-11 items-center justify-center">เลือกธุรกิจ</Link>
      </div>
    </EntryShell>
  )
}
