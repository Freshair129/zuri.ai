// @req FR-237 — the Knowledge (GKS) slot's LINE knowledge-gap report page.
// @spec ADR-090 D7
// @tested tests/unit/knowledge-gap-report-ui.test.js
import { PageHeader, TechnicalDetails } from '@/components/ui'
import KnowledgeGapReport from '@/modules/knowledge/ui/KnowledgeGapReport'

export const metadata = { title: 'Knowledge (GKS) · Knowledge gap report' }

export default function KnowledgeGapReportPage() {
  return (
    <div>
      <PageHeader
        eyebrow="ฐานความรู้"
        title="รายงานช่องว่างความรู้ (LINE)"
        subtitle="คำถามจากลูกค้าที่ระบบยังตอบไม่ได้ แยกตามธุรกิจ — แสดงเฉพาะจำนวน สินค้าที่เกี่ยวข้อง (ถ้าทราบ) และเวลาล่าสุด ไม่มีข้อความคำถามของลูกค้า"
      />
      <TechnicalDetails className="mb-4" items={[['รหัสข้อกำหนด', 'FR-237 · ADR-090 D7'], ['สถานะที่ตอบไม่ได้', 'NO_EVIDENCE'], ['ขอบเขตข้อมูล', 'ไม่มีข้อมูลใดเข้าสู่ GKS']]} />
      <KnowledgeGapReport />
    </div>
  )
}
