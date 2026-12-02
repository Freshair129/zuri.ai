'use client'

// @req FR-214 — the Knowledge (GKS) slot's Dashboard: what the slot holds today
//   (the Data Pipeline Map, with its summary figures) and what is planned for it.
// @spec ADR-085 D1
// @tested tests/unit/knowledge-data-pipeline-map-ui.test.js
// @req FR-254 — link to the authorized knowledge console from its domain dashboard.
// @tested tests/e2e/fr254-knowledge-console.spec.js

import Link from 'next/link'
import { UploadCloud, Search, FileText } from 'lucide-react'
import { Card, Kpi, PageHeader, SectionTitle, TechnicalDetails } from '@/components/ui'

export default function KnowledgeDashboard({ map }) {
  const s = map.summary
  return (
    <div className="space-y-5" data-testid="knowledge-dashboard">
      <PageHeader
        eyebrow="ฐานความรู้"
        title="ฐานความรู้ของธุรกิจ"
        subtitle="รวมเอกสารและคำตอบที่ธุรกิจของคุณใช้ตอบลูกค้า — อัปโหลดเอกสาร ตรวจสอบที่มา และดูว่าข้อมูลไหลไปที่ไหนบ้าง"
      />
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="สรุปเส้นทางข้อมูล">
        <Kpi label="เส้นทางข้อมูล" value={s.chains} meta="เส้นทางที่ข้อมูลไหลจากต้นทางไปยังผู้รับ" />
        <Kpi label="ต้นทาง" value={s.byKind.SOURCE} meta="ระบบและคนภายนอกที่ส่งข้อมูลเข้า" />
        <Kpi label="จุดรับเข้า" value={s.byKind.ENTRY} meta="ช่องทางที่รับข้อมูลเข้ามา" />
        <Kpi label="ผู้รับ" value={s.byKind.RECIPIENT} meta="ระบบและคนที่รับข้อมูลจากเรา" />
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle caption="ข้อมูลเข้าจากไหน รวมที่ไหน ส่งให้ใคร — ดูได้ทุกขั้นตอน">แผนที่เส้นทางข้อมูล</SectionTitle>
          <Link href="/knowledge/data-pipeline" className="btn btn-primary inline-flex">เปิดแผนที่</Link>
        </Card>
        <Card warm>
          <SectionTitle caption="เอกสารต้นทาง ประวัติการแก้ไข ผลการประมวลผล และการค้นหาพร้อมหลักฐานอ้างอิง">คลังความรู้</SectionTitle>
          <div className="flex flex-wrap gap-2 mt-2">
            <Link href="/knowledge/console" className="btn btn-primary inline-flex">เปิดคลังความรู้</Link>
            <Link href="/knowledge/documents" className="btn inline-flex items-center gap-1.5 text-xs">
              <UploadCloud size={13} /> อัพโหลดเอกสาร
            </Link>
          </div>
        </Card>
      </div>
      <TechnicalDetails
        items={[
          ['ระบบ', 'Knowledge (GKS) — ใช้ Genesis Knowledge System เป็นแหล่งอ้างอิงผ่าน MSP; zuri-ai ไม่ได้เป็น GKS เอง'],
          ['เอกสารอ้างอิง', 'ADR-063, ADR-085'],
          ['สถานะ chain', `production ${s.chainsByStatus.PRODUCTION} · code+tests ${s.chainsByStatus.CODE_TESTS} · declared ${s.chainsByStatus.DECLARED}`],
          ['จุดรับเข้า (ชนิด)', 'endpoint · UI · MCP · worker'],
        ]}
      />
    </div>
  )
}
