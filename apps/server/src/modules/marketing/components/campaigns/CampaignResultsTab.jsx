'use client'

// @req FR-160 — Campaign Results never turns planning intent, PM completion or
// budget into an observed Marketing measurement.
// @spec SDD-087 — Wave 2 source readers are required before metrics are shown.
// @tested tests/unit/marketing-campaign-ui.test.js, tests/e2e/marketing-campaigns.spec.js

import { Card, SectionTitle } from '@/components/ui'
import { UnavailableState } from '../MarketingState'

export default function CampaignResultsTab({ campaign }) {
  const results = campaign?.results
  return (
    <div data-testid="marketing-campaign-results">
      <UnavailableState title="ยังไม่มีผลลัพธ์ของแคมเปญ" hint="ยังไม่ได้เชื่อมต่อผู้ให้บริการหรือแหล่งวัดผลที่อนุมัติแล้ว งบประมาณและความคืบหน้างานใน PM เป็นข้อมูลการวางแผนและการดำเนินงาน ไม่ใช่ผลลัพธ์การตลาดที่วัดได้" />
      <Card className="mt-4">
        <SectionTitle caption="สัญญาแหล่งข้อมูลจะเก็บคำจำกัดความ ความครอบคลุม และคุณภาพไว้ก่อนแสดงค่า">สถานะการวัดผล</SectionTitle>
        <dl className="grid gap-3 text-xs sm:grid-cols-2"><div><dt className="text-[10px] text-muted">แหล่งข้อมูล</dt><dd className="mt-1 font-semibold">{results?.sources?.length ? 'หลักฐานจากแหล่งข้อมูลที่ได้รับอนุญาต' : 'ยังไม่มีแหล่งข้อมูลที่อนุมัติ'}</dd></div><div><dt className="text-[10px] text-muted">ช่วงเวลาที่วัดผล</dt><dd className="mt-1 font-semibold">{results?.measurementWindow || 'ไม่มีข้อมูล'}</dd></div><div className="sm:col-span-2"><dt className="text-[10px] text-muted">เหตุผล</dt><dd className="mt-1 text-muted">{results?.reasonCode || 'NO_APPROVED_SOURCE'}</dd></div></dl>
      </Card>
    </div>
  )
}
