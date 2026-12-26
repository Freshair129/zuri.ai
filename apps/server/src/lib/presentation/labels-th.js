// @req FR-005, FR-009, FR-086 — owner-facing Thai display labels for Project
// Manager enums. Presentation layer only: stored enum values and API payloads
// are never changed; the maps are keyed by the values enums.js declares.
// @spec SDD-002, BR-004 — enums.js stays the single source of truth for VALUES.
// @tested tests/unit/presentation-labels-th.test.js

import { MODE_LABELS } from '@/lib/validation/enums'

// Thai label per enum KEY. A key a map does not know falls back to the readable
// English form so an unmapped future value is visible, never blank.
export const STATUS_LABELS_TH = Object.freeze({
  PLANNED: 'วางแผนไว้',
  ACTIVE: 'กำลังดำเนินการ',
  ON_HOLD: 'พักไว้ก่อน',
  DONE: 'เสร็จแล้ว',
  ARCHIVED: 'เก็บถาวร',
  READY: 'พร้อมเริ่ม',
  IN_PROGRESS: 'กำลังทำ',
  REVIEW: 'รอตรวจ',
  BLOCKED: 'ติดขัด',
  CANCELLED: 'ยกเลิก',
  MISSED: 'เลยกำหนด',
  OPEN: 'ยังไม่ผ่าน',
  PASSED: 'ผ่านแล้ว',
  WAIVED: 'ข้ามได้',
})

export const PRIORITY_LABELS_TH = Object.freeze({
  CRITICAL: 'เร่งด่วนมาก',
  HIGH: 'สูง',
  MEDIUM: 'ปานกลาง',
  LOW: 'ต่ำ',
})

export const WORK_ITEM_TYPE_LABELS_TH = Object.freeze({
  TASK: 'งาน',
  BUG: 'ปัญหาที่ต้องแก้',
  DATASET: 'ชุดข้อมูล',
  VALIDATION: 'การตรวจสอบข้อมูล',
  RECONCILIATION: 'การกระทบยอด',
  ACCOUNT: 'บัญชีลูกค้า',
  DEAL: 'ดีลขาย',
  ACTIVITY: 'กิจกรรม',
  CREATIVE: 'งานสร้างสรรค์',
  AUDIENCE: 'กลุ่มเป้าหมาย',
  EXPERIMENT: 'การทดลอง',
  DELIVERABLE: 'ส่งมอบ',
  CHECKLIST_ITEM: 'รายการตรวจสอบ',
  ISSUE: 'ประเด็นปัญหา',
  SLA: 'ข้อตกลงบริการ',
  SETUP_ACTION: 'งานเตรียมการ',
  APPROVAL: 'การอนุมัติ',
})

export const MODE_LABELS_TH = Object.freeze({
  SOFTWARE_SPRINT: 'พัฒนาซอฟต์แวร์',
  DATA_MIGRATION: 'ย้ายข้อมูล',
  B2B_SALES: 'ขายองค์กร',
  B2C_CAMPAIGN: 'แคมเปญลูกค้าทั่วไป',
  PRODUCT_LAUNCH: 'เปิดตัวสินค้า',
  OPERATIONS: 'งานประจำ',
  BUSINESS_EXPANSION: 'ขยายธุรกิจ',
})

// One-line plain-Thai flow per mode, replacing the English "Release → Sprint →
// Epic → Task/Bug" grammar strings that exposed internal container types.
export const MODE_FLOW_TH = Object.freeze({
  SOFTWARE_SPRINT: 'รอบงาน → กลุ่มงาน → งานย่อย',
  DATA_MIGRATION: 'ขั้นตอน → ชุดข้อมูล → ตรวจสอบ → กระทบยอด',
  B2B_SALES: 'ขั้นการขาย → ลูกค้า → ดีล → กิจกรรม',
  B2C_CAMPAIGN: 'แคมเปญ → ช่วงเวลา → ช่องทาง → งานสร้างสรรค์',
  PRODUCT_LAUNCH: 'ระยะ → เหตุการณ์สำคัญ → ส่งมอบ → ด่านตรวจ',
  OPERATIONS: 'รอบเวลา → กระบวนการ → ตรวจสอบ/ปัญหา',
  BUSINESS_EXPANSION: 'โครงการ → สาขา → อนุมัติ → เปิดให้บริการ',
})

// Balanced-scorecard perspectives (BUSINESS_GOAL_PERSPECTIVES) and the weekly
// execution-session steps, in the words an owner uses.
export const PERSPECTIVE_LABELS_TH = Object.freeze({
  FINANCIAL: 'การเงิน',
  CUSTOMER: 'ลูกค้า',
  INTERNAL_PROCESS: 'กระบวนการภายใน',
  LEARNING_GROWTH: 'การเรียนรู้และเติบโต',
})

// Dependency register display names (DEPENDENCY_TYPES / DEPENDENCY_ENDPOINT_TYPES).
// Stored values and API payloads keep the enum keys.
export const DEPENDENCY_TYPE_LABELS_TH = Object.freeze({
  BLOCKS: 'ขวางงานถัดไป',
  REQUIRES: 'ต้องมีก่อน',
  RELATES_TO: 'เกี่ยวข้องกับ',
  START_AFTER: 'เริ่มหลังจาก',
  FINISH_BEFORE: 'ต้องเสร็จก่อน',
  SUPERSEDES: 'แทนที่',
  DERIVES_FROM: 'สืบทอดจาก',
})

export const DEPENDENCY_ENDPOINT_LABELS_TH = Object.freeze({
  PROJECT: 'โปรเจกต์',
  WORKSTREAM: 'กลุ่มงาน',
  MILESTONE: 'เหตุการณ์สำคัญ',
  GATE: 'ด่านตรวจ',
  WORK_CONTAINER: 'กลุ่มรายการงาน',
  WORK_ITEM: 'รายการงาน',
})

export const SESSION_STEP_LABELS_TH = Object.freeze({
  report: 'รายงานผล',
  scoreboard: 'อัปเดตตารางคะแนน',
  plan: 'วางแผนสัปดาห์หน้า',
})

// Business-domain display names for the Business Home health card (keyed by the
// domain registry key in src/config/domains.js; the registry itself is untouched).
export const DOMAIN_LABELS_TH = Object.freeze({
  'business-home': 'ภาพรวมธุรกิจ',
  commerce: 'ออเดอร์และการขาย',
  customer: 'ลูกค้า',
  market: 'ข้อมูลตลาด',
  growth: 'การตลาด',
  operations: 'งานปฏิบัติการ',
  restaurant: 'ร้านอาหาร',
  people: 'ทีมงาน',
  projects: 'โปรเจกต์และงาน',
  assets: 'ทรัพย์สิน',
  'line-oa': 'LINE OA',
  inventory: 'สินค้าคงคลัง',
  warehouse: 'คลังสินค้า',
  procurement: 'จัดซื้อ',
  knowledge: 'ฐานความรู้',
  platform: 'ระบบแพลตฟอร์ม',
})

// Display names for stock unit codes. Presentation only: the stored unit code
// (e.g. BAG) is never changed; an unmapped code is shown as typed.
export const UNIT_LABELS_TH = Object.freeze({
  BAG: 'ถุง',
  BOX: 'กล่อง',
  PCS: 'ชิ้น',
  PC: 'ชิ้น',
  EA: 'ชิ้น',
  PACK: 'แพ็ก',
  PKG: 'แพ็ก',
  SET: 'ชุด',
  BTL: 'ขวด',
  BOTTLE: 'ขวด',
  CAN: 'กระป๋อง',
  CASE: 'ลัง',
  CTN: 'ลัง',
  ROLL: 'ม้วน',
  SHEET: 'แผ่น',
  KG: 'กก.',
  G: 'กรัม',
  L: 'ลิตร',
  ML: 'มล.',
  M: 'เมตร',
  PAIR: 'คู่',
  DOZEN: 'โหล',
})

export const unitLabelTh = (unit) => {
  const code = String(unit ?? '').trim()
  return UNIT_LABELS_TH[code.toUpperCase()] ?? code
}

const readable = (key) => String(key ?? '').replace(/_/g, ' ').toLowerCase()

const labelFrom = (map, key, fallback) => {
  if (key == null || key === '') return fallback ?? ''
  return map[key] ?? readable(key)
}

export const statusLabelTh = (status) => labelFrom(STATUS_LABELS_TH, status)
export const priorityLabelTh = (priority) => labelFrom(PRIORITY_LABELS_TH, priority)
export const workItemTypeLabelTh = (type) => labelFrom(WORK_ITEM_TYPE_LABELS_TH, type)
export const modeLabelTh = (mode) => labelFrom(MODE_LABELS_TH, mode, MODE_LABELS[mode])
export const modeFlowTh = (mode) => MODE_FLOW_TH[mode] || ''
export const domainLabelTh = (key, fallback) => DOMAIN_LABELS_TH[key] ?? fallback ?? String(key ?? '')
export const dependencyTypeLabelTh = (type) => labelFrom(DEPENDENCY_TYPE_LABELS_TH, type)
export const dependencyEndpointLabelTh = (type) => labelFrom(DEPENDENCY_ENDPOINT_LABELS_TH, type)
export const perspectiveLabelTh = (perspective) => labelFrom(PERSPECTIVE_LABELS_TH, perspective)
export const sessionStepLabelTh = (step) => SESSION_STEP_LABELS_TH[step] ?? String(step ?? '')

// People / Employment display names. Stored enum values never change.
export const EMPLOYMENT_TYPE_LABELS_TH = Object.freeze({
  EMPLOYEE: 'พนักงานประจำ',
  CONTRACTOR: 'ผู้รับจ้าง',
  INTERN: 'นักศึกษาฝึกงาน',
  OWNER_OPERATOR: 'เจ้าของกิจการ',
})

export const EMPLOYMENT_STATUS_LABELS_TH = Object.freeze({
  ACTIVE: 'ทำงานอยู่',
  ON_LEAVE: 'ลาพัก',
  ENDED: 'สิ้นสุดแล้ว',
})

export const ROLE_LABELS_TH = Object.freeze({
  OWNER: 'เจ้าของ',
  ADMIN: 'ผู้ดูแล',
  MANAGER: 'ผู้จัดการ',
  MEMBER: 'สมาชิก',
  VIEWER: 'ผู้ดูข้อมูล',
})

export const employmentTypeLabelTh = (type) => labelFrom(EMPLOYMENT_TYPE_LABELS_TH, type)
export const employmentStatusLabelTh = (status) => labelFrom(EMPLOYMENT_STATUS_LABELS_TH, status)
export const roleLabelTh = (role) => ROLE_LABELS_TH[role] ?? String(role ?? '')
