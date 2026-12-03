// @req FR-236 — the Knowledge (GKS) slot's LINE FAQ candidate review page.
// @spec ADR-090 D6
// @tested tests/unit/knowledge-candidates-ui.test.js
import { PageHeader, TechnicalDetails } from '@/components/ui'
import KnowledgeCandidateReview from '@/modules/knowledge/ui/KnowledgeCandidateReview'

export const metadata = { title: 'Knowledge (GKS) · LINE FAQ candidates' }

export default function KnowledgeCandidatesPage() {
  return (
    <div>
      <PageHeader
        eyebrow="ฐานความรู้"
        title="คำถามที่พบบ่อยจาก LINE (รอตรวจ)"
        subtitle="ร่างคำถาม-คำตอบที่ระบบสร้างจากแชท LINE ที่ลูกค้าอนุญาตแล้ว — เจ้าของธุรกิจหรือผู้ดูแล LINE OA แก้ไข อนุมัติ หรือปฏิเสธได้"
      />
      <TechnicalDetails className="mb-4" items={[['รหัสข้อกำหนด', 'FR-236 · ADR-090 D6'], ['รูปแบบร่าง', 'locator-only'], ['เงื่อนไข', 'consent = GRANTED'], ['บทบาทที่อนุมัติได้', 'OWNER / LINE_OA_PUBLISHER']]} />
      <KnowledgeCandidateReview />
    </div>
  )
}
