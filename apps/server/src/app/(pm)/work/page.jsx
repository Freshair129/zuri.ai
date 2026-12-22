'use client'

// @req FR-005 — the cross-project All Work browser over the neutral
// WorkContainer/WorkItem model: filterable, status-editable, global scope.
// @tested tests/e2e/smoke.spec.js
import { PageHeader } from '@/components/ui'
import AllWorkView from '@/modules/project-manager/views/universal/AllWorkView'

export default function GlobalWorkPage() {
  return (
    <div>
      {/* @req FR-299 — the phone list draws its own compact title. */}
      <div className="max-md:hidden">
        <PageHeader eyebrow="ทุกโปรเจกต์" title="งานทั้งหมด" subtitle="รายการงานทั้งหมดที่ติดตามอยู่ ทุกโปรเจกต์และทุกรูปแบบการทำงาน" />
      </div>
      <AllWorkView />
    </div>
  )
}
