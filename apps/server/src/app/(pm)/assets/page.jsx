'use client'

// @req FR-133 — Business-scoped Asset Management foundation dashboard.
// @req FR-134, FR-135, FR-136 — visibly distinguishes local contract readiness
// from provider-backed OCR/LINE/Sheet/Procurement/Finance capability.
// @spec ADR-055, SDD-078, SDD-079, SDD-080, SEC-023
// @tested tests/unit/asset-management-navigation.test.js, tests/unit/asset-management-api-ui-contract.test.js
import { AlertTriangle, CheckCircle2, FileCheck2, PackageCheck, ScanLine, WalletCards } from 'lucide-react'
import Link from 'next/link'
import { Card, PageHeader, SectionTitle, StatusPill, TechnicalDetails } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'

const FOUNDATION = [
  ['ข้อมูลมาตรฐานเดียวกัน', 'รับข้อมูลได้จากเว็บ Excel/Google Sheet ผู้ช่วย AI และ LINE', 'READY'],
  ['หลักฐานที่ต้องแนบ', 'รูป/PDF/ใบเสร็จอิเล็กทรอนิกส์ และหลักฐานการจ่ายเงิน', 'READY'],
  ['ตรวจใบขอซื้อ / ใบสั่งซื้อ / ล็อต', 'ตรวจความถูกต้องและความขัดแย้งก่อนบันทึกจริง', 'READY'],
  ['ผู้รับผิดชอบ ผู้ใช้ และที่ตั้ง', 'เก็บเป็นประวัติตามช่วงเวลา ไม่เขียนทับของเดิม', 'READY'],
  ['การจัดสรรให้โครงการ', 'ทะเบียนทรัพย์สินเป็นผู้แก้ไข ส่วนคลังสินค้าของโครงการดูได้อย่างเดียว', 'READY'],
  ['ค่าเสื่อมราคา', 'ดูตัวอย่างค่าเสื่อมแบบเส้นตรงเพื่อให้ฝ่ายบัญชีตรวจ', 'READY'],
]

const ADAPTERS = [
  ['รูปจาก LINE', 'ระบบอื่นเป็นผู้ดึงไฟล์จาก LINE แล้วส่งต่อให้ทะเบียนทรัพย์สินรับไปใช้'],
  ['อ่านข้อความจากรูป (OCR)', 'ใช้งานได้เมื่อผู้ดูแลระบบตั้งค่าบริการอ่านรูปแล้ว'],
  ['Google Sheet', 'นำเข้าข้อมูลจากชีตและส่งออกเป็นไฟล์ .xlsx ได้ แต่ยังไม่ซิงก์สองทางแบบสด'],
  ['ใบขอซื้อ / ใบสั่งซื้อ', 'ยังไม่เชื่อมกับระบบจัดซื้อ จึงต้องกรอกอ้างอิงเอง'],
  ['บันทึกบัญชี', 'ดูตัวอย่างได้ แต่ยังไม่สร้างรายการบัญชีจริง'],
]

// Stored status keys stay as they are; owners read the Thai label beside them.
const ADAPTER_STATUS = [
  ['EXTERNAL_BOUNDARY', 'ระบบอื่นดูแล'],
  ['CONFIG_REQUIRED', 'ต้องตั้งค่าก่อนใช้'],
  ['SNAPSHOT_ONLY', 'นำเข้า/ส่งออกเป็นไฟล์'],
  ['EXTERNAL_BOUNDARY', 'ยังไม่เชื่อมต่อ'],
  ['EXTERNAL_BOUNDARY', 'ดูตัวอย่างเท่านั้น'],
]

export default function AssetManagementPage() {
  const scope = useScope()
  const business = scope.shell.activeBusiness

  return <div>
    <PageHeader
      eyebrow="ทรัพย์สิน"
      title="ทะเบียนทรัพย์สินบริษัท"
      subtitle={`รับและตรวจหลักฐาน ผูกใบขอซื้อ/ใบสั่งซื้อ ติดตามผู้รับผิดชอบ ที่ตั้ง โครงการ และค่าเสื่อมราคา ย้อนตรวจสอบได้${business ? ` · ${business.name}` : ''}`}
      actions={<>
        <Link className="btn btn-primary" href="/assets/receiving">
          <PackageCheck size={15} /> รับอุปกรณ์ใหม่
        </Link>
        <a className="btn" href={business ? `/api/assets/import/template?businessId=${encodeURIComponent(business.id)}` : '#'} aria-disabled={!business}>
          <FileCheck2 size={15} /> นำเข้า Excel / Sheet
        </a>
      </>}
    />

    <Card className="mb-4" warm>
      <SectionTitle caption="ยังไม่เห็นรายการ? เริ่มได้จากทางใดทางหนึ่งด้านล่าง ระบบจะตรวจหลักฐานให้ก่อนบันทึกทุกครั้ง">เริ่มต้นใช้งานทะเบียนทรัพย์สิน</SectionTitle>
      <div className="flex flex-wrap gap-2">
        <Link className="btn btn-primary" href="/assets/receiving"><PackageCheck size={15} /> รับอุปกรณ์ใหม่</Link>
        <Link className="btn" href="/assets/register">ดูทะเบียนทรัพย์สิน</Link>
        <Link className="btn" href="/assets/scanner"><ScanLine size={15} /> สแกนและตรวจนับ</Link>
      </div>
    </Card>

    <div className="mb-4 grid gap-3 md:grid-cols-3">
      <Card><p className="text-[10px] font-semibold text-muted">การรับหลักฐานอุปกรณ์</p><p className="mt-1 text-xl font-bold">เปิดทดลองใช้</p><p className="mt-1 text-[10px] text-muted">อัปโหลด · ตรวจ · ทบทวน · ยังไม่ออกรหัสทรัพย์สินจริง</p></Card>
      <Card><p className="text-[10px] font-semibold text-muted">การนำเข้าจาก Excel / Sheet</p><p className="mt-1 text-xl font-bold">ตรวจก่อนบันทึก</p><p className="mt-1 text-[10px] text-muted">ระบบตรวจไฟล์ให้ก่อน และไม่ปนกับข้อมูลฐานความรู้</p></Card>
      <Card><p className="text-[10px] font-semibold text-muted">ด้านบัญชี</p><p className="mt-1 text-xl font-bold">ดูตัวอย่างเท่านั้น</p><p className="mt-1 text-[10px] text-muted">ไม่มีการลงบัญชี ตัดทุน หรือภาษีจริง</p></Card>
    </div>

    <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
      <Card>
        <SectionTitle caption="กฎเหล่านี้ทำงานแล้วและผ่านการทดสอบอัตโนมัติ">สิ่งที่ระบบตรวจให้ได้</SectionTitle>
        <div className="grid gap-2">
          {FOUNDATION.map(([title, detail, status]) => <div key={title} className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border)] p-3">
            <div className="flex gap-2"><CheckCircle2 className="mt-0.5 shrink-0" size={16} style={{ color: 'var(--success)' }} /><div><p className="text-xs font-bold">{title}</p><p className="mt-0.5 text-[10px] text-muted">{detail}</p></div></div>
            <StatusPill status={status} label="พร้อมใช้งาน" />
          </div>)}
        </div>
      </Card>

      <Card warm>
        <SectionTitle caption="บริการภายนอกต้องมีการตั้งค่าจากผู้ดูแลระบบก่อนใช้งานจริง">การเชื่อมต่อกับระบบอื่น</SectionTitle>
        <div className="grid gap-2">
          {ADAPTERS.map(([title, detail], index) => <div key={title} className="rounded-xl border border-[var(--border)] bg-white/60 p-3">
            <div className="flex items-center gap-2">
              {index === 0 ? <ScanLine size={15} /> : index === 4 ? <WalletCards size={15} /> : <AlertTriangle size={15} />}
              <p className="text-xs font-bold">{title}</p>
            </div>
            <p className="mt-1 text-[10px] text-muted">{detail}</p>
            <div className="mt-2"><StatusPill status={ADAPTER_STATUS[index][0]} label={ADAPTER_STATUS[index][1]} /></div>
          </div>)}
        </div>
      </Card>
    </div>

    <Card className="mt-4">
      <SectionTitle caption="ขั้นตอนเดียวกันทุกช่องทาง และรายการที่ระบบเสนอจะอนุมัติตัวเองไม่ได้">จากรับหลักฐานถึงบันทึกจริง</SectionTitle>
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
        {['รับข้อมูล', 'ตรวจไฟล์', 'อ่านข้อมูลจากรูป', 'จัดรูปแบบ', 'ตรวจขอบเขตและใบขอซื้อ/ใบสั่งซื้อ/ล็อต', 'เทียบกับข้อมูลเดิม', 'คนยืนยัน', 'อนุมัติ', 'บันทึกจริง'].map((stage, index) => <div key={stage} className="flex items-center gap-2">
          <span className="rounded-lg border border-[var(--border)] px-2.5 py-1.5">{stage}</span>
          {index < 8 && <span className="text-muted" aria-hidden>→</span>}
        </div>)}
      </div>
    </Card>

    <TechnicalDetails
      className="mt-4"
      items={[
        ['ฟีเจอร์', 'Asset Management · FEAT-015'],
        ['นิยามการนำเข้า', 'DPL-ASSET-REGISTER-IMPORT-V1 (ใช้ ledger กลาง ไม่ปนกับ knowledge pipeline)'],
        ['Finance boundary', 'Preview only — ไม่มี capitalization / journal / tax posting'],
        ['Adapter และขอบเขต runtime', 'zuri-cli fetch LINE bytes แล้วส่ง trusted FileAsset handoff · OpenAI OCR/Vision adapter ต้องตั้ง secret/model · Google Sheet เป็น snapshot ไม่ใช่ two-way sync · ยังไม่มี PR/PO/GRN authority ใน runtime'],
        ['สถานะ adapter', 'EXTERNAL_BOUNDARY · CONFIG_REQUIRED · SNAPSHOT_ONLY'],
        ['ขั้นตอน pipeline', 'envelope → file check → OCR/Vision candidate → normalize → scope + PR/PO/Lot → reconcile → human confirm → approval → transactional apply'],
      ]}
    />
  </div>
}
