// @req FR-016 — a clearly-labelled fictional demo tenant that makes the console look alive on first login.
// @spec NFR-007, ADR-057, BR-002, BR-009 — idempotent by stable identity; every business write goes through
//   the application services (and so records its audit event) except the Customer and staff Person rows, for
//   which no creation service exists outside LINE ingest / self-signup (see directPersonWrite below).
// @tested tests/postgres/demo-seed.test.js
//
// This module is data + orchestration only. It never reads the environment, never prints, and never
// connects on its own: the caller passes the Prisma client and the owner credentials. The CLI
// (scripts/demo-seed.mjs) owns target safety, argument parsing and output.
//
// Everything created here is fictional. Names carry the "(ข้อมูลตัวอย่าง)" label, people use
// example.invalid addresses and a 000 telephone number, and no tax id, LINE id or real company appears.
//
// Re-running against a database seeded by an earlier version TOPS UP: every entity is found by its stable
// identity first, only absent rows are created, and a row that already exists is never modified. The one
// exception is the opt-in `reconcile` mode (CLI `--reconcile`), which may, through the application services,
// (a) move a demo project from its first-release status to the current one and (b) fill an EMPTY assignee on
// a demo work item. It never overwrites a value somebody has since changed.
import { randomUUID } from 'node:crypto'
import { createAccount } from '../../src/modules/identity/signup-service.js'
import { completeProfile, createOnboardingWorkspace } from '../../src/modules/identity/onboarding-service.js'
import { resolveViewer } from '../../src/modules/identity/resolve-viewer.js'
import { grantBusinessMembership } from '../../src/modules/identity/membership-grant-service.js'
import { createBusinessInGroup } from '../../src/modules/project-manager/application/scope-service.js'
import { createProject, createWorkstream, updateProject } from '../../src/modules/project-manager/application/project-service.js'
import { createItem, updateItem } from '../../src/modules/project-manager/application/work-service.js'
import { createMilestone } from '../../src/modules/project-manager/application/milestone-gate-service.js'
import { addTeamMember, attachTeamToProject, createTeam } from '../../src/modules/project-manager/application/team-service.js'
import {
  createBusinessKpi, createGoal, createKeyResult, createRoadmap, linkProjectToGoal, recordBusinessKpiObservation,
  recordKeyResultCheckIn, setGoalWig,
} from '../../src/modules/project-manager/application/business-strategy-mutation-service.js'
import {
  createBusinessLeadMeasure, createBusinessWeeklyCommitment, recordBusinessLeadMeasureValue, setBusinessWeeklyCommitmentDone,
} from '../../src/modules/project-manager/application/business-wig-execution-service.js'
import { weekStartFor } from '../../src/modules/project-manager/progress/week.js'
import { recordAudit } from '../../src/modules/project-manager/application/audit.js'
import { uniqueHumanCode } from '../../src/lib/ids.js'
import {
  createCategory,
  createProduct,
  createProductMaster,
} from '../../src/modules/inventory/application/inventory-catalog-service.js'
import { recordMovement } from '../../src/modules/inventory/application/inventory-stock-service.js'

export const DEMO_LABEL = '(ข้อมูลตัวอย่าง)'
export const DEMO_BUSINESS_CODE = 'DEMO-TH-001'
export const DEMO_BUSINESS_NAME = `ร้านกาแฟบ้านสวนตัวอย่าง ${DEMO_LABEL}`
export const DEMO_PORTFOLIO_NAME = `กลุ่มธุรกิจตัวอย่าง ${DEMO_LABEL}`
export const DEMO_WORKSPACE_NAME = `พื้นที่ทำงานตัวอย่าง ${DEMO_LABEL}`
export const DEMO_OWNER_NAME = `สมชาย ใจดี ${DEMO_LABEL}`
const DAY = 24 * 60 * 60 * 1000

/**
 * `profile: 'v1'` writes exactly what the first release of this loader wrote (no staff, no assignees, no
 * milestones, teams, stock movements or strategy, and PRJ-003 as PLANNED). It exists so the top-up contract
 * can be proven against a real previous shape; operators use the default `'current'`.
 */
export const DEMO_PROFILES = ['current', 'v1']

// Fictional people. example.invalid is reserved (RFC 2606) and never resolves.
const CUSTOMERS = [
  { code: 'DEMO-CUS-001', name: 'คุณสมศรี รักษ์ดี', stage: 'ACTIVE' },
  { code: 'DEMO-CUS-002', name: 'คุณวิชัย ตัวอย่างสุข', stage: 'ACTIVE' },
  { code: 'DEMO-CUS-003', name: 'คุณนภา แสนสบาย', stage: 'LEAD' },
  { code: 'DEMO-CUS-004', name: 'คุณประเสริฐ ใจงาม', stage: 'LEAD' },
  { code: 'DEMO-CUS-005', name: 'บริษัท ตัวอย่างพาณิชย์ จำกัด', stage: 'LEAD' },
]

// Fictional staff: Person + a MEMBER grant on the demo Business, no credential (nobody can sign in as them).
const STAFF = [
  { code: 'DEMO-STAFF-001', name: 'คุณมานะ ตั้งใจดี' },
  { code: 'DEMO-STAFF-002', name: 'คุณปราณี สุขสบาย' },
  { code: 'DEMO-STAFF-003', name: 'คุณธนา คิดการณ์ไกล' },
  { code: 'DEMO-STAFF-004', name: 'คุณอรุณี ใจเย็น' },
]
const staffEmail = (code) => `${code.toLowerCase()}@example.invalid`

const CATEGORIES = [
  { code: 'DEMO-CAT-COFFEE', nameTh: 'เมล็ดกาแฟและเครื่องดื่ม', nameEn: 'Coffee and drinks (demo)' },
  { code: 'DEMO-CAT-SERVICE', nameTh: 'บริการหน้าร้าน', nameEn: 'In-store services (demo)' },
]

const MASTERS = [
  { code: 'DEMO-PM-BEAN', category: 'DEMO-CAT-COFFEE', nameTh: 'เมล็ดกาแฟคั่วตัวอย่าง', nameEn: 'Roasted beans (demo)', baseCost: 120, nature: 'GOOD' },
  { code: 'DEMO-PM-DRIP', category: 'DEMO-CAT-COFFEE', nameTh: 'กาแฟดริปแบบซองตัวอย่าง', nameEn: 'Drip bags (demo)', baseCost: 18, nature: 'GOOD' },
  { code: 'DEMO-PM-WORKSHOP', category: 'DEMO-CAT-SERVICE', nameTh: 'เวิร์กช็อปชงกาแฟตัวอย่าง', nameEn: 'Brewing workshop (demo)', baseCost: 0, nature: 'SERVICE' },
]

const PRODUCTS = [
  { code: 'DEMO-SKU-BEAN-250', master: 'DEMO-PM-BEAN', name: `เมล็ดกาแฟคั่วกลาง 250 กรัม ${DEMO_LABEL}`, unit: 'BAG', safetyStock: 20 },
  { code: 'DEMO-SKU-BEAN-500', master: 'DEMO-PM-BEAN', name: `เมล็ดกาแฟคั่วเข้ม 500 กรัม ${DEMO_LABEL}`, unit: 'BAG', safetyStock: 10 },
  { code: 'DEMO-SKU-DRIP-10', master: 'DEMO-PM-DRIP', name: `กาแฟดริปแบบซอง 10 ซอง ${DEMO_LABEL}`, unit: 'BOX', safetyStock: 30 },
  { code: 'DEMO-SKU-WORKSHOP', master: 'DEMO-PM-WORKSHOP', name: `เวิร์กช็อปชงกาแฟ 2 ชั่วโมง ${DEMO_LABEL}`, unit: 'EA', stockPolicy: 'SERVICE' },
]

// Stock ledger. Identity = (product, reference). Receipts carry a unit cost in satang (so valuation shows
// prices); ISSUE rows are sales. Resulting on-hand: BEAN-250 55 (safety 20, healthy), BEAN-500 8 (safety 10,
// genuinely LOW), DRIP-10 50 (safety 30, healthy). The workshop is a service and has no ledger.
const MOVEMENTS = [
  { ref: 'DEMO-MOV-001', product: 'DEMO-SKU-BEAN-250', kind: 'RECEIPT', quantity: 80, costSatang: 9500, days: -28, reason: 'DEMO_OPENING_STOCK' },
  { ref: 'DEMO-MOV-002', product: 'DEMO-SKU-BEAN-500', kind: 'RECEIPT', quantity: 40, costSatang: 17500, days: -28, reason: 'DEMO_OPENING_STOCK' },
  { ref: 'DEMO-MOV-003', product: 'DEMO-SKU-DRIP-10', kind: 'RECEIPT', quantity: 120, costSatang: 12000, days: -27, reason: 'DEMO_OPENING_STOCK' },
  { ref: 'DEMO-MOV-004', product: 'DEMO-SKU-BEAN-250', kind: 'ISSUE', quantity: 25, days: -14, reason: 'DEMO_SALE' },
  { ref: 'DEMO-MOV-005', product: 'DEMO-SKU-BEAN-500', kind: 'ISSUE', quantity: 32, days: -9, reason: 'DEMO_SALE' },
  { ref: 'DEMO-MOV-006', product: 'DEMO-SKU-DRIP-10', kind: 'ISSUE', quantity: 70, days: -6, reason: 'DEMO_SALE' },
]

// Dates are offsets from the run time, so the console shows a plausible "this month".
// `assignee` is a STAFF code or 'OWNER'; `v1` is what the first release wrote, kept for profile 'v1' and for
// reconcile (a project is only moved if it still carries its v1 status).
const PROJECTS = [
  {
    code: 'DEMO-PRJ-001',
    name: `เปิดตัวกาแฟคั่วใหม่ ${DEMO_LABEL}`,
    description: `โครงการตัวอย่างสำหรับสาธิตระบบ ${DEMO_LABEL}`,
    status: 'ACTIVE', priority: 'HIGH', startDays: -21, targetDays: 24,
    v1: { status: 'ACTIVE', startDays: -21 },
    workstream: { code: 'DEMO-WST-001', name: `งานเปิดตัวสินค้า ${DEMO_LABEL}`, executionMode: 'PRODUCT_LAUNCH', status: 'ACTIVE' },
    // MILESTONE_READINESS: 2 of 5 done = 40%, consistent with an ACTIVE project that is under way.
    milestones: [
      { code: 'DEMO-MS-001', title: 'สูตรคั่วและรสชาติผ่านการทดสอบ', status: 'DONE', targetDays: -10 },
      { code: 'DEMO-MS-002', title: 'บรรจุภัณฑ์พร้อมพิมพ์', status: 'DONE', targetDays: -3 },
      { code: 'DEMO-MS-003', title: 'ภาพสินค้าและคำบรรยายพร้อมใช้', status: 'IN_PROGRESS', targetDays: 6 },
      { code: 'DEMO-MS-004', title: 'ราคาและโปรโมชันอนุมัติแล้ว', status: 'PLANNED', targetDays: 10 },
      { code: 'DEMO-MS-005', title: 'วันเปิดตัวกับลูกค้าประจำ', status: 'PLANNED', targetDays: 22 },
    ],
    items: [
      { code: 'DEMO-WI-001', subtype: 'DELIVERABLE', title: 'เลือกสูตรคั่วและทดสอบรสชาติ', status: 'DONE', startDays: -21, targetDays: -10, assignee: 'DEMO-STAFF-001' },
      { code: 'DEMO-WI-002', subtype: 'DELIVERABLE', title: 'ออกแบบฉลากและบรรจุภัณฑ์', status: 'DONE', startDays: -14, targetDays: -3, assignee: 'DEMO-STAFF-003' },
      { code: 'DEMO-WI-003', subtype: 'DELIVERABLE', title: 'ถ่ายภาพสินค้าและเขียนคำบรรยาย', status: 'IN_PROGRESS', startDays: -5, targetDays: 6, assignee: 'DEMO-STAFF-004' },
      { code: 'DEMO-WI-004', subtype: 'DELIVERABLE', title: 'ตั้งราคาและโปรโมชันเปิดตัว', status: 'REVIEW', startDays: -4, targetDays: 3, assignee: 'DEMO-STAFF-003', approver: true },
      { code: 'DEMO-WI-005', subtype: 'DELIVERABLE', title: 'นัดวันเปิดตัวกับลูกค้าประจำ', status: 'PLANNED', startDays: 5, targetDays: 20, assignee: 'OWNER' },
      { code: 'DEMO-WI-012', subtype: 'DELIVERABLE', title: 'สั่งบรรจุภัณฑ์รอบแรก', status: 'READY', startDays: 1, targetDays: 8, assignee: 'DEMO-STAFF-002', added: true },
      { code: 'DEMO-WI-013', subtype: 'DELIVERABLE', title: 'ทดลองชงกับทีมบาริสต้า', status: 'IN_PROGRESS', startDays: -2, targetDays: 4, assignee: 'DEMO-STAFF-001', added: true },
    ],
  },
  {
    code: 'DEMO-PRJ-002',
    name: `ปรับปรุงงานหน้าร้านประจำเดือน ${DEMO_LABEL}`,
    description: `รายการตรวจงานประจำของร้านตัวอย่าง ${DEMO_LABEL}`,
    status: 'ACTIVE', priority: 'MEDIUM', startDays: -30, targetDays: 15,
    v1: { status: 'ACTIVE', startDays: -30 },
    workstream: { code: 'DEMO-WST-002', name: `งานปฏิบัติการร้าน ${DEMO_LABEL}`, executionMode: 'OPERATIONS', status: 'ACTIVE' },
    milestones: [
      { code: 'DEMO-MS-006', title: 'ตรวจนับสต็อกรอบเดือนเสร็จ', status: 'DONE', targetDays: -25 },
      { code: 'DEMO-MS-007', title: 'พนักงานใหม่ผ่านการอบรมมาตรฐานการชง', status: 'IN_PROGRESS', targetDays: 10 },
    ],
    items: [
      { code: 'DEMO-WI-006', subtype: 'CHECKLIST_ITEM', title: 'ตรวจนับสต็อกเมล็ดกาแฟ', status: 'DONE', startDays: -30, targetDays: -25, assignee: 'DEMO-STAFF-002' },
      { code: 'DEMO-WI-007', subtype: 'CHECKLIST_ITEM', title: 'บำรุงรักษาเครื่องชงเอสเพรสโซ', status: 'DONE', startDays: -20, targetDays: -15, assignee: 'DEMO-STAFF-001' },
      { code: 'DEMO-WI-008', subtype: 'ISSUE', title: 'ตู้แช่นมมีเสียงดังผิดปกติ', status: 'BLOCKED', startDays: -6, targetDays: 2, assignee: 'DEMO-STAFF-002' },
      { code: 'DEMO-WI-009', subtype: 'CHECKLIST_ITEM', title: 'อบรมพนักงานใหม่เรื่องมาตรฐานการชง', status: 'IN_PROGRESS', startDays: -3, targetDays: 10, assignee: 'DEMO-STAFF-001' },
      { code: 'DEMO-WI-014', subtype: 'CHECKLIST_ITEM', title: 'ตรวจความสะอาดโซนที่นั่งประจำเดือน', status: 'DONE', startDays: -5, targetDays: -2, assignee: 'DEMO-STAFF-004', added: true },
      { code: 'DEMO-WI-015', subtype: 'CHECKLIST_ITEM', title: 'เปลี่ยนหลอดไฟโซนที่นั่ง', status: 'IN_PROGRESS', startDays: -4, targetDays: -1, assignee: 'DEMO-STAFF-002', added: true },
      { code: 'DEMO-WI-016', subtype: 'CHECKLIST_ITEM', title: 'จัดตารางกะพนักงานเดือนหน้า', status: 'PLANNED', startDays: 6, targetDays: 12, assignee: 'OWNER', added: true },
    ],
  },
  {
    code: 'DEMO-PRJ-003',
    name: `ติดตามลูกค้าองค์กร ${DEMO_LABEL}`,
    description: `ดีลตัวอย่างสำหรับสาธิตงานขาย ${DEMO_LABEL}`,
    // WEIGHTED_PIPELINE already reports ~44% for the two original deals, so the project is ACTIVE (first
    // release said PLANNED with a start date in the future, which contradicted its own progress).
    status: 'ACTIVE', priority: 'LOW', startDays: -10, targetDays: 60,
    v1: { status: 'PLANNED', startDays: 3 },
    workstream: { code: 'DEMO-WST-003', name: `งานขายองค์กร ${DEMO_LABEL}`, executionMode: 'B2B_SALES', status: 'ACTIVE', v1Status: 'PLANNED' },
    milestones: [
      { code: 'DEMO-MS-008', title: 'ส่งใบเสนอราคาให้ลูกค้าองค์กรรายแรก', status: 'IN_PROGRESS', targetDays: 14 },
    ],
    items: [
      { code: 'DEMO-WI-010', subtype: 'DEAL', title: 'เสนอราคากาแฟสำหรับสำนักงานตัวอย่าง', status: 'IN_PROGRESS', startDays: -2, targetDays: 14, numericValue: 45000, probability: 0.5, assignee: 'DEMO-STAFF-003' },
      { code: 'DEMO-WI-011', subtype: 'DEAL', title: 'ร้านอาหารตัวอย่างสั่งเมล็ดกาแฟประจำ', status: 'PLANNED', startDays: 4, targetDays: 30, numericValue: 18000, probability: 0.3, assignee: 'DEMO-STAFF-004' },
      { code: 'DEMO-WI-017', subtype: 'DEAL', title: 'โรงแรมตัวอย่างขอใบเสนอราคาดริปแบบซอง', status: 'IN_PROGRESS', startDays: -1, targetDays: 20, numericValue: 60000, probability: 0.6, assignee: 'DEMO-STAFF-003', added: true },
      { code: 'DEMO-WI-018', subtype: 'ACTIVITY', title: 'ส่งตัวอย่างเมล็ดกาแฟให้ลูกค้าองค์กร', status: 'DONE', startDays: -8, targetDays: -4, assignee: 'DEMO-STAFF-004', added: true },
    ],
  },
]

// Teams are Business-scoped groupings (they grant nothing). The Projects page counts Teams attached to Projects.
const TEAMS = [
  { code: 'DEMO-TEAM-001', name: `ทีมหน้าร้าน ${DEMO_LABEL}`, members: ['DEMO-STAFF-001', 'DEMO-STAFF-002', 'DEMO-STAFF-004'], projects: ['DEMO-PRJ-001', 'DEMO-PRJ-002'] },
  { code: 'DEMO-TEAM-002', name: `ทีมขายและการตลาด ${DEMO_LABEL}`, members: ['DEMO-STAFF-003', 'DEMO-STAFF-004'], projects: ['DEMO-PRJ-001', 'DEMO-PRJ-003'] },
]

// Business strategy: one roadmap, one WIG goal with measurable Key Results, one plain goal, and a KPI scorecard.
const ROADMAP = {
  code: 'DEMO-RM-001',
  title: `แผนธุรกิจปีนี้ ${DEMO_LABEL}`,
  description: `ทิศทางตัวอย่างสำหรับสาธิตหน้าภาพรวม ${DEMO_LABEL}`,
  horizons: [
    { key: 'NOW', label: 'ไตรมาสนี้', position: 0, targetDays: 75 },
    { key: 'NEXT', label: 'ครึ่งปีหน้า', position: 1, targetDays: 240 },
  ],
}
const GOALS = [
  {
    code: 'DEMO-GOAL-001', horizon: 'NOW', title: `เพิ่มยอดขายเมล็ดกาแฟคั่วใหม่ ${DEMO_LABEL}`, perspective: 'FINANCIAL', priority: 'HIGH', status: 'ACTIVE',
    startDays: -30, targetDays: 75, linkProjects: ['DEMO-PRJ-001'], wig: 'DEMO-KR-001',
    keyResults: [
      { code: 'DEMO-KR-001', title: 'ยอดขายเมล็ดกาแฟคั่วใหม่ต่อเดือน', metric: 'ยอดขายต่อเดือน', unit: 'บาท', baseline: 0, target: 150000, dueDays: 70, confidence: 4, checkIns: [[-7, 38000, 3, 'เริ่มขายแบบทดลอง'], [0, 62000, 4, 'ลูกค้าประจำสั่งเพิ่ม']] },
      { code: 'DEMO-KR-002', title: 'ลูกค้าประจำที่สั่งซ้ำ', metric: 'จำนวนลูกค้าสั่งซ้ำ', unit: 'ราย', baseline: 10, target: 40, dueDays: 70, confidence: 3, checkIns: [[-7, 14, 3, null], [0, 19, 3, 'ชวนผ่านหน้าร้าน']] },
    ],
    leadMeasure: { name: 'โพสต์แนะนำสินค้าต่อสัปดาห์', unit: 'โพสต์', weeklyTarget: 5, values: [[-7, 4, 'สัปดาห์ที่แล้วโพสต์ได้ 4 ครั้ง'], [0, 3, null]] },
  },
  {
    code: 'DEMO-GOAL-002', horizon: 'NEXT', title: `เตรียมเปิดสาขาที่สอง ${DEMO_LABEL}`, perspective: 'LEARNING_GROWTH', priority: 'MEDIUM', status: 'PLANNED',
    startDays: 60, targetDays: 240, linkProjects: [], keyResults: [],
  },
]
// Commitments belong to a week (Monday 00:00 Bangkok); identity = (week, owner, title).
const COMMITMENTS = [
  { weekOffset: -1, owner: 'DEMO-STAFF-004', title: 'ถ่ายภาพสินค้าใหม่ให้ครบ 10 ภาพ', measure: true, done: true },
  { weekOffset: 0, owner: 'DEMO-STAFF-004', title: 'โพสต์แนะนำกาแฟคั่วใหม่ 5 ครั้ง', measure: true, done: false },
  { weekOffset: 0, owner: 'DEMO-STAFF-003', title: 'ส่งใบเสนอราคาให้โรงแรมตัวอย่าง', measure: false, done: true },
  // The service requires a DIRECT Business membership, which the founder's tenant-wide OWNER grant is not.
  { weekOffset: 0, owner: 'DEMO-STAFF-001', title: 'ยืนยันวันเปิดตัวกับลูกค้าประจำ', measure: false, done: false },
]
const KPIS = [
  { name: 'ยอดขายรวมต่อเดือน', perspective: 'FINANCIAL', unit: 'บาท', target: 300000, warningThreshold: 240000, direction: 'UP', cadence: 'MONTHLY', observations: [[-60, 231000], [-30, 268000], [-2, 306000]] },
  { name: 'คะแนนความพึงพอใจลูกค้า', perspective: 'CUSTOMER', unit: 'คะแนน', target: 4.5, warningThreshold: 4.0, direction: 'UP', cadence: 'MONTHLY', observations: [[-30, 4.2], [-2, 4.4]] },
  { name: 'สัดส่วนวัตถุดิบเสียหาย', perspective: 'INTERNAL_PROCESS', unit: 'เปอร์เซ็นต์', target: 3, warningThreshold: 5, direction: 'DOWN', cadence: 'MONTHLY', observations: [[-30, 4.6], [-2, 5.8]] },
]

/** The entity kinds a run reports, in report order. */
export const DEMO_ENTITY_KINDS = [
  'person', 'portfolio', 'business', 'workspace', 'project', 'workstream', 'workItem',
  'customer', 'category', 'productMaster', 'product',
  'staff', 'milestone', 'team', 'teamMember', 'projectTeam', 'stockMovement',
  'roadmap', 'goal', 'keyResult', 'leadMeasure', 'weeklyCommitment', 'kpi', 'kpiObservation',
]
/** What `reconcile` can change on rows that already exist. */
export const DEMO_RECONCILE_KINDS = ['projectStatus', 'workItemAssignee']

function refusal(code, status = 409) {
  return Object.assign(new Error(code), { status, code })
}

const emptyCounts = () => Object.fromEntries(DEMO_ENTITY_KINDS.map((kind) => [kind, 0]))

/**
 * Create (apply) or plan (dry run) the demo tenant.
 *
 * Idempotent: each entity is found by its stable identity first, so a re-run creates nothing.
 * Never touches a row it did not create: a row that carries a demo code but not the demo label,
 * or an owner email that belongs to a non-demo account, is a refusal, not an overwrite.
 *
 * @param {object} input
 * @param {object} input.db Prisma client
 * @param {boolean} [input.apply]
 * @param {boolean} [input.reconcile] opt in to the two narrow updates described in the file header
 * @param {'current'|'v1'} [input.profile]
 * @param {{email:string, password:string}} input.owner credentials; never logged, never returned
 * @param {number} [input.now]
 * @returns {Promise<{mode:'dry-run'|'apply', created:Record<string,number>, existing:Record<string,number>, reconciled:Record<string,number>, ids:Record<string,string|null>}>}
 */
export async function runDemoSeed({ db, apply = false, reconcile = false, profile = 'current', owner, now = Date.now() } = {}) {
  if (!db) throw refusal('DEMO_SEED_DB_REQUIRED', 500)
  if (!DEMO_PROFILES.includes(profile)) throw refusal('DEMO_SEED_PROFILE_INVALID', 400)
  const email = typeof owner?.email === 'string' ? owner.email.trim().toLowerCase() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw refusal('DEMO_SEED_OWNER_EMAIL_INVALID', 400)
  if (typeof owner?.password !== 'string' || owner.password.length < 8) throw refusal('DEMO_SEED_OWNER_PASSWORD_INVALID', 400)

  const current = profile === 'current'
  const created = emptyCounts()
  const existing = emptyCounts()
  const reconciled = Object.fromEntries(DEMO_RECONCILE_KINDS.map((kind) => [kind, 0]))
  const ids = { business: null, workspace: null, portfolio: null, ownerPerson: null }
  const at = (days) => new Date(now + days * DAY)
  const mark = (kind, wasFound) => { (wasFound ? existing : created)[kind] += 1 }

  // ---- 1. Anchor: the demo Business, found by its stable code ----------------------------------
  const business = await db.business.findUnique({ where: { code: DEMO_BUSINESS_CODE } })
  if (business && !business.name.includes(DEMO_LABEL)) throw refusal('DEMO_SEED_CODE_NOT_DEMO')

  // ---- 2. Owner account -------------------------------------------------------------------------
  let person = await db.person.findFirst({ where: { email } })
  if (person && !person.displayName.includes(DEMO_LABEL)) throw refusal('DEMO_SEED_OWNER_EMAIL_NOT_DEMO')
  mark('person', Boolean(person))
  if (!person && apply) {
    const account = await createAccount({ email, displayName: DEMO_OWNER_NAME, password: owner.password, db })
    await completeProfile({ personId: account.id, displayName: DEMO_OWNER_NAME, firstName: 'สมชาย', lastName: 'ใจดี (ตัวอย่าง)', phone: '000-000-0000', db })
    person = await db.person.findUnique({ where: { id: account.id } })
  }
  ids.ownerPerson = person?.id ?? null

  // ---- 3. Portfolio (the group the owner administers) -------------------------------------------
  let portfolio = null
  if (business) {
    const tenant = await db.tenant.findUnique({ where: { id: business.tenantId }, select: { portfolioId: true } })
    portfolio = await db.portfolio.findUnique({ where: { id: tenant.portfolioId } })
  } else if (person) {
    const membership = await db.workspaceMembership.findFirst({
      where: { personId: person.id, role: 'OWNER', status: 'ACTIVE', portfolio: { name: DEMO_PORTFOLIO_NAME } },
      include: { portfolio: true },
    })
    portfolio = membership?.portfolio ?? null
  }
  mark('portfolio', Boolean(portfolio))
  if (!portfolio && apply) {
    const made = await createOnboardingWorkspace({ personId: person.id, name: DEMO_PORTFOLIO_NAME, db })
    portfolio = await db.portfolio.findUnique({ where: { id: made.portfolioId } })
  }
  ids.portfolio = portfolio?.id ?? null

  // ---- 4. Tenant + Business + Workspace + OWNER membership (one service transaction) -----------
  let workspace = null
  let viewer = null
  const loadViewer = async () => resolveViewer({ principalId: person.id, db })
  if (business) {
    workspace = await db.workspace.findFirst({ where: { businessId: business.id, provisioningKey: { not: null } } })
      ?? await db.workspace.findFirst({ where: { businessId: business.id }, orderBy: { createdAt: 'asc' } })
    if (person) viewer = await loadViewer()
  }
  mark('business', Boolean(business))
  mark('workspace', Boolean(workspace))
  let businessRow = business
  if (!business && apply) {
    viewer = await loadViewer()
    const made = await createBusinessInGroup({
      name: DEMO_BUSINESS_NAME, code: DEMO_BUSINESS_CODE, portfolioId: portfolio.id, workspaceName: DEMO_WORKSPACE_NAME,
    }, { viewer, db })
    businessRow = made.business
    workspace = made.workspace
    viewer = await loadViewer() // the OWNER membership just granted widens the viewer
  }
  ids.business = businessRow?.id ?? null
  ids.workspace = workspace?.id ?? null

  // The viewer is only needed from here on; a dry run on an empty database stops after counting.
  const canWrite = apply && businessRow && workspace && viewer
  const tenantId = businessRow?.tenantId ?? null

  // ---- 5. Staff: DIRECT Person write + a MEMBER grant through the identity service --------------
  // No service creates a Person without a credential or a channel identity, and a credential would be a
  // second login nobody should hold. So each staff Person is written here (with an audit event, in one
  // transaction) and then granted access through `grantBusinessMembership`, the one writer of Membership.
  const staffIds = { OWNER: person?.id ?? null }
  if (current) {
    for (const spec of STAFF) {
      const emailAddress = staffEmail(spec.code)
      const displayName = `${spec.name} ${DEMO_LABEL}`
      let row = businessRow ? await db.person.findFirst({ where: { email: emailAddress } }) : null
      if (row && !row.displayName.includes(DEMO_LABEL)) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
      const granted = row ? await db.membership.findFirst({ where: { personId: row.id, businessId: businessRow.id } }) : null
      mark('staff', Boolean(row && granted))
      if (canWrite) {
        if (!row) row = await directPersonWrite(db, { displayName, email: emailAddress, actorId: person.id, via: 'demo-seed:staff' })
        if (!granted) {
          await grantBusinessMembership({
            personId: row.id, tenantId, businessId: businessRow.id, domainKeys: ['projects'],
            grantSource: 'ADMIN', reason: 'demo-seed', actorId: person.id,
          }, { db })
        }
      }
      staffIds[spec.code] = row?.id ?? null
    }
  }

  // ---- 6. Projects, workstreams, work items, milestones (project-manager services) --------------
  const projectRows = {}
  const ownerName = DEMO_OWNER_NAME
  for (const spec of PROJECTS) {
    let project = businessRow ? await db.project.findUnique({ where: { code: spec.code } }) : null
    if (project && (project.businessId !== businessRow.id || !project.name.includes(DEMO_LABEL))) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('project', Boolean(project))
    const shape = current ? spec : { ...spec, ...spec.v1 }
    if (!project && canWrite) {
      project = await createProject({
        code: spec.code, workspaceId: workspace.id, businessId: businessRow.id, name: spec.name, description: spec.description,
        type: 'GENERAL', status: shape.status, priority: spec.priority, picPersonId: person.id,
        startAt: at(shape.startDays), targetAt: at(spec.targetDays),
      }, { viewer, db })
    } else if (project && reconcile && current && project.status === spec.v1.status && spec.v1.status !== spec.status) {
      // Opt-in: a project still on its first-release status moves to the current one, through the service.
      reconciled.projectStatus += 1
      if (canWrite) {
        await updateProject(project.id, { status: spec.status, startAt: at(spec.startDays) }, { viewer, db })
        project = await db.project.findUnique({ where: { code: spec.code } })
      }
    }
    projectRows[spec.code] = project
    let workstream = project ? await db.workstream.findUnique({ where: { code: spec.workstream.code } }) : null
    if (workstream && workstream.projectId !== project.id) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('workstream', Boolean(workstream))
    if (!workstream && canWrite) {
      const { v1Status, ...rest } = spec.workstream
      workstream = await createWorkstream({ ...rest, ...(current ? {} : v1Status ? { status: v1Status } : {}), projectId: project.id }, { viewer, db })
    }
    for (const item of spec.items) {
      if (!current && item.added) continue
      let row = workstream ? await db.workItem.findUnique({ where: { code: item.code } }) : null
      if (row && row.workstreamId !== workstream.id) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
      mark('workItem', Boolean(row))
      const assigneeRef = current ? staffIds[item.assignee] ?? null : null
      if (!row && canWrite) {
        await createItem({
          code: item.code, workstreamId: workstream.id, subtype: item.subtype, title: `${item.title} ${DEMO_LABEL}`,
          status: item.status, startAt: at(item.startDays), targetAt: at(item.targetDays),
          ...(item.numericValue != null ? { numericValue: item.numericValue, probability: item.probability } : {}),
          ...(current ? { assigneeRef, metadata: itemMetadata(item, ownerName) } : {}),
        }, { viewer, db })
      } else if (row && reconcile && current && !row.assigneeRef && row.title.includes(DEMO_LABEL) && (assigneeRef || !canWrite)) {
        // Opt-in: only an EMPTY assignee is filled; one somebody has set is never touched.
        reconciled.workItemAssignee += 1
        if (canWrite) await updateItem(row.id, { assigneeRef, metadata: itemMetadata(item, ownerName) }, { viewer, db })
      }
    }
    if (current) {
      for (const milestone of spec.milestones ?? []) {
        const row = project ? await db.milestone.findUnique({ where: { code: milestone.code } }) : null
        if (row && row.projectId !== project.id) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
        mark('milestone', Boolean(row))
        if (!row && canWrite) {
          await createMilestone({
            code: milestone.code, projectId: project.id, workstreamId: workstream.id, title: `${milestone.title} ${DEMO_LABEL}`,
            status: milestone.status, targetAt: at(milestone.targetDays),
            ...(milestone.status === 'DONE' ? { completedAt: at(milestone.targetDays) } : {}),
          }, { viewer, db })
        }
      }
    }
  }

  // ---- 7. Teams: createTeam / addTeamMember / attachTeamToProject --------------------------------
  if (current) {
    for (const spec of TEAMS) {
      let team = businessRow ? await db.team.findUnique({ where: { code: spec.code } }) : null
      if (team && (team.businessId !== businessRow.id || !team.name.includes(DEMO_LABEL))) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
      mark('team', Boolean(team))
      if (!team && canWrite) {
        team = await createTeam({ businessId: businessRow.id, code: spec.code, name: spec.name, description: `ทีมตัวอย่าง ${DEMO_LABEL}` }, { viewer, db })
      }
      for (const memberCode of spec.members) {
        const personId = staffIds[memberCode]
        const link = team && personId ? await db.teamMembership.findUnique({ where: { teamId_personId: { teamId: team.id, personId } } }) : null
        mark('teamMember', Boolean(link))
        if (!link && canWrite) await addTeamMember(team.id, { personId }, { viewer, db })
      }
      for (const projectCode of spec.projects) {
        const target = projectRows[projectCode]
        const link = team && target ? await db.projectTeam.findUnique({ where: { projectId_teamId: { projectId: target.id, teamId: team.id } } }) : null
        mark('projectTeam', Boolean(link))
        if (!link && canWrite) await attachTeamToProject(target.id, { teamId: team.id }, { viewer, db })
      }
    }
  }

  // ---- 8. Catalogue (inventory services) --------------------------------------------------------
  const byCode = async (model, code) => (tenantId ? db[model].findUnique({ where: { tenantId_code: { tenantId, code } } }) : null)
  const categoryIds = {}
  for (const spec of CATEGORIES) {
    let row = await byCode('inventoryCategory', spec.code)
    if (row && row.businessId !== businessRow.id) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('category', Boolean(row))
    if (!row && canWrite) {
      row = await createCategory({ businessId: businessRow.id, code: spec.code, nameTh: `${spec.nameTh} ${DEMO_LABEL}`, nameEn: spec.nameEn }, { viewer, db })
    }
    categoryIds[spec.code] = row?.id
  }
  const masterIds = {}
  for (const spec of MASTERS) {
    let row = await byCode('productMaster', spec.code)
    if (row && row.businessId !== businessRow.id) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('productMaster', Boolean(row))
    if (!row && canWrite) {
      row = await createProductMaster({
        businessId: businessRow.id, code: spec.code, categoryId: categoryIds[spec.category],
        nameTh: `${spec.nameTh} ${DEMO_LABEL}`, nameEn: spec.nameEn, baseCost: spec.baseCost, nature: spec.nature,
      }, { viewer, db })
    }
    masterIds[spec.code] = row?.id
  }
  const productIds = {}
  for (const spec of PRODUCTS) {
    let row = await byCode('product', spec.code)
    if (row && row.businessId !== businessRow.id) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('product', Boolean(row))
    if (!row && canWrite) {
      row = await createProduct({
        businessId: businessRow.id, code: spec.code, productMasterId: masterIds[spec.master], name: spec.name, unit: spec.unit,
        ...(spec.stockPolicy ? { stockPolicy: spec.stockPolicy } : { safetyStock: spec.safetyStock }),
      }, { viewer, db })
    }
    productIds[spec.code] = row?.id ?? null
  }

  // ---- 9. Stock ledger: recordMovement appends one audited ledger row per movement ---------------
  if (current) {
    for (const spec of MOVEMENTS) {
      const productId = productIds[spec.product]
      const row = productId ? await db.stockMovement.findFirst({ where: { productId, reference: spec.ref }, select: { id: true } }) : null
      mark('stockMovement', Boolean(row))
      if (!row && canWrite) {
        await recordMovement({
          businessId: businessRow.id, productId, kind: spec.kind, quantity: spec.quantity, reason: spec.reason, reference: spec.ref,
          occurredAt: at(spec.days), ...(spec.costSatang != null ? { costSatang: spec.costSatang } : {}),
        }, { viewer, db })
      }
    }
  }

  // ---- 10. Customers: DIRECT WRITE (no creation service exists outside LINE ingest) -------------
  // Customer rows are created by `line-ingest-service` from a real LINE event; there is no
  // application service for a manually-entered Customer, so this is one of the two places the loader
  // writes Prisma rows itself (the other is the staff Person above). It still records an audit event
  // per Customer, in the same transaction, and records no consent (consentStatus stays PENDING: demo
  // data never invents a consent). Conversation threads and messages are NOT seeded: the only writers
  // are the LINE ingest/reply paths, which mint a LINE channel identity and push through a transport.
  for (const spec of CUSTOMERS) {
    const row = tenantId ? await db.customer.findUnique({ where: { tenantId_code: { tenantId, code: spec.code } } }) : null
    if (row && (row.businessId !== businessRow.id || !row.displayName.includes(DEMO_LABEL))) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('customer', Boolean(row))
    if (!row && canWrite) await directCustomerWrite(db, { tenantId, businessId: businessRow.id, actorId: person.id, spec })
  }

  // ---- 11. Strategy: roadmap, goals, Key Results, WIG, lead measure, commitments, KPIs ----------
  if (current) {
    await seedStrategy({ db, businessRow, canWrite, viewer, now, at, mark, staffIds, projectRows })
  }

  return { mode: apply ? 'apply' : 'dry-run', created, existing, reconciled, ids }
}

const itemMetadata = (item, ownerName) => ({ delegator: ownerName, ...(item.approver ? { approver: ownerName } : {}) })

async function seedStrategy({ db, businessRow, canWrite, viewer, now, at, mark, staffIds, projectRows }) {
  const labelled = (row, field) => String(row?.[field] ?? '').includes(DEMO_LABEL)
  // -- roadmap + horizons
  let roadmap = businessRow ? await db.businessRoadmap.findUnique({ where: { code: ROADMAP.code } }) : null
  if (roadmap && (roadmap.businessId !== businessRow.id || !labelled(roadmap, 'title'))) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
  mark('roadmap', Boolean(roadmap))
  if (!roadmap && canWrite) {
    await createRoadmap({
      businessId: businessRow.id, code: ROADMAP.code, title: ROADMAP.title, description: ROADMAP.description,
      horizons: ROADMAP.horizons.map(({ targetDays, ...horizon }) => ({ ...horizon, targetAt: at(targetDays) })),
    }, { viewer, db })
    roadmap = await db.businessRoadmap.findUnique({ where: { code: ROADMAP.code } })
  }
  const horizons = roadmap ? await db.businessRoadmapHorizon.findMany({ where: { roadmapId: roadmap.id } }) : []
  const horizonId = (key) => horizons.find((horizon) => horizon.key === key)?.id ?? null

  // -- goals, Key Results, WIG, lead measure
  const goalRows = {}
  for (const spec of GOALS) {
    let goal = businessRow ? await db.businessGoal.findUnique({ where: { code: spec.code } }) : null
    if (goal && (goal.businessId !== businessRow.id || !labelled(goal, 'title'))) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('goal', Boolean(goal))
    let goalJustCreated = false
    if (!goal && canWrite && horizonId(spec.horizon)) {
      await createGoal({
        businessId: businessRow.id, code: spec.code, roadmapId: roadmap.id, horizonId: horizonId(spec.horizon), title: spec.title,
        status: spec.status, priority: spec.priority, perspective: spec.perspective, startAt: at(spec.startDays), targetAt: at(spec.targetDays),
      }, { viewer, db })
      goal = await db.businessGoal.findUnique({ where: { code: spec.code } })
      goalJustCreated = true
    }
    goalRows[spec.code] = goal
    for (const projectCode of spec.linkProjects) {
      const project = projectRows[projectCode]
      const link = goal && project ? await db.projectGoal.findUnique({ where: { projectId_goalId: { projectId: project.id, goalId: goal.id } } }) : null
      // A link is part of creating the goal; an existing goal's links are the operator's to manage.
      if (!link && goalJustCreated && project) await linkProjectToGoal(goal.id, { projectId: project.id }, { viewer, db })
    }
    let keyResultCreated = false
    const krRows = {}
    for (const kr of spec.keyResults) {
      let row = goal ? await db.businessKeyResult.findUnique({ where: { code: kr.code } }) : null
      if (row && (row.goalId !== goal.id || !labelled(row, 'title'))) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
      mark('keyResult', Boolean(row))
      if (!row && canWrite) {
        await createKeyResult(goal.id, {
          code: kr.code, title: `${kr.title} ${DEMO_LABEL}`, metric: kr.metric, unit: kr.unit, baseline: kr.baseline, target: kr.target,
          direction: 'UP', dueAt: at(kr.dueDays), confidence: kr.confidence,
        }, { viewer, db, now })
        row = await db.businessKeyResult.findUnique({ where: { code: kr.code } })
        keyResultCreated = true
        for (const [days, value, confidence, note] of kr.checkIns) {
          await recordKeyResultCheckIn(row.id, { value, confidence, note: note ? `${note} ${DEMO_LABEL}` : null }, { viewer, db, now: now + days * DAY })
        }
      }
      krRows[kr.code] = row
    }
    if (spec.wig && goal && canWrite && (goalJustCreated || keyResultCreated)) {
      const lag = krRows[spec.wig]
      const active = await db.businessGoal.count({ where: { businessId: businessRow.id, isWig: true, status: { not: 'ARCHIVED' } } })
      if (lag && !goal.isWig && active < 2) await setGoalWig(goal.id, { isWig: true, lagKeyResultId: lag.id }, { viewer, db })
    }
    if (spec.leadMeasure) {
      const lead = spec.leadMeasure
      let measure = goal ? await db.businessLeadMeasure.findFirst({ where: { goalId: goal.id, name: `${lead.name} ${DEMO_LABEL}` } }) : null
      mark('leadMeasure', Boolean(measure))
      const wigNow = goal ? await db.businessGoal.findUnique({ where: { id: goal.id }, select: { isWig: true } }) : null
      if (!measure && canWrite && wigNow?.isWig) {
        measure = await createBusinessLeadMeasure(goal.id, { name: `${lead.name} ${DEMO_LABEL}`, unit: lead.unit, weeklyTarget: lead.weeklyTarget, direction: 'UP' }, { viewer, db })
        for (const [weekOffset, value, note] of lead.values) {
          await recordBusinessLeadMeasureValue(measure.id, {
            weekStartAt: weekStartFor(now + weekOffset * DAY), value, note: note ? `${note} ${DEMO_LABEL}` : null,
          }, { viewer, db, now })
        }
      }
      goalRows[`${spec.code}:measure`] = measure
    }
  }

  // -- weekly commitments (identity = business + week + owner + title)
  const measure = goalRows['DEMO-GOAL-001:measure'] ?? null
  for (const spec of COMMITMENTS) {
    const weekStartAt = weekStartFor(now + spec.weekOffset * 7 * DAY)
    const title = `${spec.title} ${DEMO_LABEL}`
    const ownerPersonId = staffIds[spec.owner]
    const row = businessRow && ownerPersonId
      ? await db.businessWeeklyCommitment.findFirst({ where: { businessId: businessRow.id, weekStartAt, ownerPersonId, title } })
      : null
    mark('weeklyCommitment', Boolean(row))
    if (!row && canWrite && ownerPersonId) {
      const made = await createBusinessWeeklyCommitment({
        businessId: businessRow.id, weekStartAt, ownerPersonId, title, ...(spec.measure && measure ? { leadMeasureId: measure.id } : {}),
      }, { viewer, db, now })
      if (spec.done) await setBusinessWeeklyCommitmentDone(made.id, { done: true }, { viewer, db })
    }
  }

  // -- KPI scorecard (identity = business + name)
  for (const spec of KPIS) {
    const name = `${spec.name} ${DEMO_LABEL}`
    let kpi = businessRow ? await db.businessKpi.findFirst({ where: { businessId: businessRow.id, name } }) : null
    mark('kpi', Boolean(kpi))
    if (!kpi && canWrite) {
      kpi = await createBusinessKpi({
        businessId: businessRow.id, name, perspective: spec.perspective, unit: spec.unit, target: spec.target,
        warningThreshold: spec.warningThreshold, direction: spec.direction, cadence: spec.cadence,
      }, { viewer, db })
    }
    // Observations are only recorded for a KPI that has none, so a re-run never stacks a second series.
    const have = kpi ? await db.businessKpiObservation.count({ where: { kpiId: kpi.id } }) : 0
    for (const [days, value] of spec.observations) {
      mark('kpiObservation', have > 0)
      if (have === 0 && canWrite) {
        await recordBusinessKpiObservation(kpi.id, { value, observedAt: at(days), note: DEMO_LABEL }, { viewer, db, now })
      }
    }
  }
}

/**
 * A Person without a credential or channel identity. Written directly because no service creates one: the
 * identity services all start from a sign-up or a LINE event. Same shape as the Customer's Person below.
 */
async function directPersonWrite(db, { displayName, email, actorId, via }) {
  return db.$transaction(async (tx) => {
    const code = await uniqueHumanCode('PSN', displayName, async (candidate) =>
      Boolean(await tx.person.findUnique({ where: { code: candidate }, select: { id: true } })))
    const row = await tx.person.create({ data: { id: randomUUID(), code, displayName, email } })
    await recordAudit(tx, { entityType: 'PERSON', entityId: row.id, action: 'CREATED', actorId, payload: { code, via } })
    return row
  })
}

async function directCustomerWrite(db, { tenantId, businessId, actorId, spec }) {
  const displayName = `${spec.name} ${DEMO_LABEL}`
  const personEmail = `${spec.code.toLowerCase()}@example.invalid`
  await db.$transaction(async (tx) => {
    const personCode = await uniqueHumanCode('PSN', displayName, async (candidate) =>
      Boolean(await tx.person.findUnique({ where: { code: candidate }, select: { id: true } })))
    const customerPerson = await tx.person.create({
      data: { id: randomUUID(), code: personCode, displayName, email: personEmail },
      select: { id: true },
    })
    const customer = await tx.customer.create({
      data: { code: spec.code, tenantId, businessId, personId: customerPerson.id, displayName, lifecycleStage: spec.stage },
      select: { id: true },
    })
    await recordAudit(tx, {
      entityType: 'CUSTOMER', entityId: customer.id, action: 'CREATED', actorId,
      payload: { code: spec.code, businessId, via: 'demo-seed' },
    })
  })
}
