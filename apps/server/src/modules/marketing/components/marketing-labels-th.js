// @req FR-159, FR-160 — owner-facing Thai display labels for Marketing enums.
// Presentation only: stored values, API payloads and ids are never changed; an
// unmapped value falls back to the shared status label or a readable form.
// @spec SDD-086 — labels never turn an unavailable measurement into a value.
// @tested tests/unit/marketing-strategy-ui.test.js

import { STATUS_LABELS_TH } from '@/lib/presentation/labels-th'

export const MARKETING_STATUS_LABELS_TH = Object.freeze({
  DRAFT: 'ฉบับร่าง',
  APPROVED: 'อนุมัติแล้ว',
  REJECTED: 'ไม่อนุมัติ',
  REVOKED: 'ถอนการอนุมัติ',
  EXECUTING: 'กำลังดำเนินการ',
  CLOSED: 'ปิดแล้ว',
  CANCELLED: 'ยกเลิก',
  ARCHIVED: 'เก็บถาวร',
  PASS: 'ผ่าน',
  CHANGES_REQUIRED: 'ต้องแก้ไข',
  APPROVE: 'อนุมัติ',
  REJECT: 'ไม่อนุมัติ',
  REVOKE: 'ถอนการอนุมัติ',
  SUBMITTED: 'ส่งแล้ว',
  PENDING: 'รอดำเนินการ',
  READY: 'พร้อมใช้งาน',
  UNAVAILABLE: 'ไม่มีข้อมูล',
  UNKNOWN: 'ไม่ทราบสถานะ',
  PLANNING: 'กำลังวางแผน',
  PARTIAL: 'มีข้อมูลบางส่วน',
})

export function marketingStatusLabelTh(status) {
  const key = String(status ?? '').toUpperCase()
  return MARKETING_STATUS_LABELS_TH[key] || STATUS_LABELS_TH[key] || String(status ?? '').replace(/_/g, ' ')
}
