// @req FR-014, FR-293 — installation-wide pages tell a non-operator why they are
// closed instead of showing a failed request.
// @spec SEC-008 — presentation only; the APIs keep refusing on the server.
// @tested tests/unit/demo-walkthrough-findings.test.js
import { EmptyState, PageHeader } from '@/components/ui'

export function OperatorOnlyNotice({ eyebrow, title }) {
  return (
    <div>
      <PageHeader eyebrow={eyebrow} title={title} />
      <EmptyState
        title="หน้านี้สำหรับผู้ดูแลระบบเท่านั้น"
        hint="ข้อมูลในหน้านี้ครอบคลุมทุกธุรกิจในระบบ บัญชีของคุณจึงไม่มีสิทธิ์เปิดดู"
      />
    </div>
  )
}
