// @req FR-016 — a clearly-labelled fictional demo tenant that makes the console look alive on first login.
// @spec NFR-007, ADR-057, BR-002, BR-009 — idempotent by stable code; every business write goes through the
//   application services (and so records its audit event) except the Customer rows, for which no creation
//   service exists outside LINE ingest (see directCustomerWrite below).
// @tested tests/postgres/demo-seed.test.js
//
// This module is data + orchestration only. It never reads the environment, never prints, and never
// connects on its own: the caller passes the Prisma client and the owner credentials. The CLI
// (scripts/demo-seed.mjs) owns target safety, argument parsing and output.
//
// Everything created here is fictional. Names carry the "(ข้อมูลตัวอย่าง)" label, people use
// example.invalid addresses and a 000 telephone number, and no tax id, LINE id or real company appears.
import { randomUUID } from 'node:crypto'
import { createAccount } from '../../src/modules/identity/signup-service.js'
import { completeProfile, createOnboardingWorkspace } from '../../src/modules/identity/onboarding-service.js'
import { resolveViewer } from '../../src/modules/identity/resolve-viewer.js'
import { createBusinessInGroup } from '../../src/modules/project-manager/application/scope-service.js'
import { createProject, createWorkstream } from '../../src/modules/project-manager/application/project-service.js'
import { createItem } from '../../src/modules/project-manager/application/work-service.js'
import { recordAudit } from '../../src/modules/project-manager/application/audit.js'
import { uniqueHumanCode } from '../../src/lib/ids.js'
import {
  createCategory,
  createProduct,
  createProductMaster,
} from '../../src/modules/inventory/application/inventory-catalog-service.js'

export const DEMO_LABEL = '(ข้อมูลตัวอย่าง)'
export const DEMO_BUSINESS_CODE = 'DEMO-TH-001'
export const DEMO_BUSINESS_NAME = `ร้านกาแฟบ้านสวนตัวอย่าง ${DEMO_LABEL}`
export const DEMO_PORTFOLIO_NAME = `กลุ่มธุรกิจตัวอย่าง ${DEMO_LABEL}`
export const DEMO_WORKSPACE_NAME = `พื้นที่ทำงานตัวอย่าง ${DEMO_LABEL}`
export const DEMO_OWNER_NAME = `สมชาย ใจดี ${DEMO_LABEL}`
const DAY = 24 * 60 * 60 * 1000

// Fictional people. example.invalid is reserved (RFC 2606) and never resolves.
const CUSTOMERS = [
  { code: 'DEMO-CUS-001', name: 'คุณสมศรี รักษ์ดี', stage: 'ACTIVE' },
  { code: 'DEMO-CUS-002', name: 'คุณวิชัย ตัวอย่างสุข', stage: 'ACTIVE' },
  { code: 'DEMO-CUS-003', name: 'คุณนภา แสนสบาย', stage: 'LEAD' },
  { code: 'DEMO-CUS-004', name: 'คุณประเสริฐ ใจงาม', stage: 'LEAD' },
  { code: 'DEMO-CUS-005', name: 'บริษัท ตัวอย่างพาณิชย์ จำกัด', stage: 'LEAD' },
]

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

// Dates are offsets from the run time, so the console shows a plausible "this month".
const PROJECTS = [
  {
    code: 'DEMO-PRJ-001',
    name: `เปิดตัวกาแฟคั่วใหม่ ${DEMO_LABEL}`,
    description: `โครงการตัวอย่างสำหรับสาธิตระบบ ${DEMO_LABEL}`,
    status: 'ACTIVE', priority: 'HIGH', startDays: -21, targetDays: 24,
    workstream: { code: 'DEMO-WST-001', name: `งานเปิดตัวสินค้า ${DEMO_LABEL}`, executionMode: 'PRODUCT_LAUNCH', status: 'ACTIVE' },
    items: [
      { code: 'DEMO-WI-001', subtype: 'DELIVERABLE', title: 'เลือกสูตรคั่วและทดสอบรสชาติ', status: 'DONE', startDays: -21, targetDays: -10 },
      { code: 'DEMO-WI-002', subtype: 'DELIVERABLE', title: 'ออกแบบฉลากและบรรจุภัณฑ์', status: 'DONE', startDays: -14, targetDays: -3 },
      { code: 'DEMO-WI-003', subtype: 'DELIVERABLE', title: 'ถ่ายภาพสินค้าและเขียนคำบรรยาย', status: 'IN_PROGRESS', startDays: -5, targetDays: 6 },
      { code: 'DEMO-WI-004', subtype: 'DELIVERABLE', title: 'ตั้งราคาและโปรโมชันเปิดตัว', status: 'REVIEW', startDays: -4, targetDays: 3 },
      { code: 'DEMO-WI-005', subtype: 'DELIVERABLE', title: 'นัดวันเปิดตัวกับลูกค้าประจำ', status: 'PLANNED', startDays: 5, targetDays: 20 },
    ],
  },
  {
    code: 'DEMO-PRJ-002',
    name: `ปรับปรุงงานหน้าร้านประจำเดือน ${DEMO_LABEL}`,
    description: `รายการตรวจงานประจำของร้านตัวอย่าง ${DEMO_LABEL}`,
    status: 'ACTIVE', priority: 'MEDIUM', startDays: -30, targetDays: 15,
    workstream: { code: 'DEMO-WST-002', name: `งานปฏิบัติการร้าน ${DEMO_LABEL}`, executionMode: 'OPERATIONS', status: 'ACTIVE' },
    items: [
      { code: 'DEMO-WI-006', subtype: 'CHECKLIST_ITEM', title: 'ตรวจนับสต็อกเมล็ดกาแฟ', status: 'DONE', startDays: -30, targetDays: -25 },
      { code: 'DEMO-WI-007', subtype: 'CHECKLIST_ITEM', title: 'บำรุงรักษาเครื่องชงเอสเพรสโซ', status: 'DONE', startDays: -20, targetDays: -15 },
      { code: 'DEMO-WI-008', subtype: 'ISSUE', title: 'ตู้แช่นมมีเสียงดังผิดปกติ', status: 'BLOCKED', startDays: -6, targetDays: 2 },
      { code: 'DEMO-WI-009', subtype: 'CHECKLIST_ITEM', title: 'อบรมพนักงานใหม่เรื่องมาตรฐานการชง', status: 'IN_PROGRESS', startDays: -3, targetDays: 10 },
    ],
  },
  {
    code: 'DEMO-PRJ-003',
    name: `ติดตามลูกค้าองค์กร ${DEMO_LABEL}`,
    description: `ดีลตัวอย่างสำหรับสาธิตงานขาย ${DEMO_LABEL}`,
    status: 'PLANNED', priority: 'LOW', startDays: 3, targetDays: 60,
    workstream: { code: 'DEMO-WST-003', name: `งานขายองค์กร ${DEMO_LABEL}`, executionMode: 'B2B_SALES', status: 'PLANNED' },
    items: [
      { code: 'DEMO-WI-010', subtype: 'DEAL', title: 'เสนอราคากาแฟสำหรับสำนักงานตัวอย่าง', status: 'IN_PROGRESS', startDays: -2, targetDays: 14, numericValue: 45000, probability: 0.5 },
      { code: 'DEMO-WI-011', subtype: 'DEAL', title: 'ร้านอาหารตัวอย่างสั่งเมล็ดกาแฟประจำ', status: 'PLANNED', startDays: 4, targetDays: 30, numericValue: 18000, probability: 0.3 },
    ],
  },
]

/** The entity kinds a run reports, in report order. */
export const DEMO_ENTITY_KINDS = [
  'person', 'portfolio', 'business', 'workspace', 'project', 'workstream', 'workItem',
  'customer', 'category', 'productMaster', 'product',
]

function refusal(code, status = 409) {
  return Object.assign(new Error(code), { status, code })
}

const emptyCounts = () => Object.fromEntries(DEMO_ENTITY_KINDS.map((kind) => [kind, 0]))

/**
 * Create (apply) or plan (dry run) the demo tenant.
 *
 * Idempotent: each entity is found by its stable code first, so a re-run creates nothing.
 * Never touches a row it did not create: a row that carries a demo code but not the demo label,
 * or an owner email that belongs to a non-demo account, is a refusal, not an overwrite.
 *
 * @param {object} input
 * @param {object} input.db Prisma client
 * @param {boolean} [input.apply]
 * @param {{email:string, password:string}} input.owner credentials; never logged, never returned
 * @param {number} [input.now]
 * @returns {Promise<{mode:'dry-run'|'apply', created:Record<string,number>, existing:Record<string,number>, ids:Record<string,string|null>}>}
 */
export async function runDemoSeed({ db, apply = false, owner, now = Date.now() } = {}) {
  if (!db) throw refusal('DEMO_SEED_DB_REQUIRED', 500)
  const email = typeof owner?.email === 'string' ? owner.email.trim().toLowerCase() : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw refusal('DEMO_SEED_OWNER_EMAIL_INVALID', 400)
  if (typeof owner?.password !== 'string' || owner.password.length < 8) throw refusal('DEMO_SEED_OWNER_PASSWORD_INVALID', 400)

  const created = emptyCounts()
  const existing = emptyCounts()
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
      where: { personId: person.id, role: 'OWNER', portfolio: { name: DEMO_PORTFOLIO_NAME } },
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

  // ---- 5. Projects, workstreams, work items (project-manager services) --------------------------
  for (const spec of PROJECTS) {
    let project = businessRow ? await db.project.findUnique({ where: { code: spec.code } }) : null
    if (project && (project.businessId !== businessRow.id || !project.name.includes(DEMO_LABEL))) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('project', Boolean(project))
    if (!project && canWrite) {
      project = await createProject({
        code: spec.code, workspaceId: workspace.id, businessId: businessRow.id, name: spec.name, description: spec.description,
        type: 'GENERAL', status: spec.status, priority: spec.priority, picPersonId: person.id,
        startAt: at(spec.startDays), targetAt: at(spec.targetDays),
      }, { viewer, db })
    }
    let workstream = project ? await db.workstream.findUnique({ where: { code: spec.workstream.code } }) : null
    if (workstream && workstream.projectId !== project.id) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('workstream', Boolean(workstream))
    if (!workstream && canWrite) {
      workstream = await createWorkstream({ ...spec.workstream, projectId: project.id }, { viewer, db })
    }
    for (const item of spec.items) {
      let row = workstream ? await db.workItem.findUnique({ where: { code: item.code } }) : null
      if (row && row.workstreamId !== workstream.id) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
      mark('workItem', Boolean(row))
      if (!row && canWrite) {
        await createItem({
          code: item.code, workstreamId: workstream.id, subtype: item.subtype, title: `${item.title} ${DEMO_LABEL}`,
          status: item.status, startAt: at(item.startDays), targetAt: at(item.targetDays),
          ...(item.numericValue != null ? { numericValue: item.numericValue, probability: item.probability } : {}),
        }, { viewer, db })
      }
    }
  }

  // ---- 6. Catalogue (inventory services) --------------------------------------------------------
  const tenantId = businessRow?.tenantId ?? null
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
  for (const spec of PRODUCTS) {
    const row = await byCode('product', spec.code)
    if (row && row.businessId !== businessRow.id) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('product', Boolean(row))
    if (!row && canWrite) {
      await createProduct({
        businessId: businessRow.id, code: spec.code, productMasterId: masterIds[spec.master], name: spec.name, unit: spec.unit,
        ...(spec.stockPolicy ? { stockPolicy: spec.stockPolicy } : { safetyStock: spec.safetyStock }),
      }, { viewer, db })
    }
  }

  // ---- 7. Customers: DIRECT WRITE (no creation service exists outside LINE ingest) --------------
  // Customer rows are created by `line-ingest-service` from a real LINE event; there is no
  // application service for a manually-entered Customer, so this is the one place the loader writes
  // Prisma rows itself. It still records an audit event per Customer, in the same transaction, and
  // records no consent (consentStatus stays PENDING: demo data never invents a consent).
  for (const spec of CUSTOMERS) {
    const row = tenantId ? await db.customer.findUnique({ where: { tenantId_code: { tenantId, code: spec.code } } }) : null
    if (row && (row.businessId !== businessRow.id || !row.displayName.includes(DEMO_LABEL))) throw refusal('DEMO_SEED_CODE_NOT_DEMO')
    mark('customer', Boolean(row))
    if (!row && canWrite) await directCustomerWrite(db, { tenantId, businessId: businessRow.id, actorId: person.id, spec })
  }

  return { mode: apply ? 'apply' : 'dry-run', created, existing, ids }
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
