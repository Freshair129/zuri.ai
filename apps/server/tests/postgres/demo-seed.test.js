// @req FR-016
// @spec NFR-007, ADR-057
// @tested tests/postgres/demo-seed.test.js
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { runDemoSeed } from '../../scripts/lib/demo-seed.mjs'
import { createAccount } from '@/modules/identity/signup-service'
import { completeProfile, createOnboardingWorkspace } from '@/modules/identity/onboarding-service'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import { createBusinessInGroup } from '@/modules/project-manager/application/scope-service'
import { listProjects } from '@/modules/project-manager/application/project-service'
import { listProducts } from '@/modules/inventory/application/inventory-catalog-service'
import { stockSummary } from '@/modules/inventory/application/inventory-stock-service'
import { computeProjectProgress } from '@/modules/project-manager/application/progress-service'

const ownerEmail = `demo-seed-${randomUUID()}@example.invalid`
const ownerPassword = 'Demo-seed-password-123'
const tables = [
  'person', 'portfolio', 'tenant', 'business', 'project', 'workItem', 'customer', 'product', 'auditEvent',
  'membership', 'team', 'teamMembership', 'projectTeam', 'milestone', 'stockMovement', 'businessRoadmap', 'businessGoal',
  'businessKeyResult', 'businessKeyResultCheckIn', 'businessLeadMeasure', 'businessLeadMeasureValue',
  'businessWeeklyCommitment', 'businessKpi', 'businessKpiObservation', 'projectGoal',
]
const zeroed = (counts) => Object.values(counts).every((count) => count === 0)
const owner = { email: ownerEmail, password: ownerPassword }

async function counts() {
  return Object.fromEntries(await Promise.all(tables.map(async (table) => [table, await prisma[table].count()])))
}

describe('demo seed on embedded PostgreSQL', () => {
  it('dry-runs, applies the first-release shape, tops it up without touching existing rows, reconciles on request, and preserves tenant isolation', async () => {
    const beforeDryRun = await counts()
    const dryRun = await runDemoSeed({ db: prisma, apply: false, owner })
    expect(await counts()).toEqual(beforeDryRun)
    expect(dryRun.mode).toBe('dry-run')
    expect(Object.values(dryRun.created).some((count) => count > 0)).toBe(true)

    const wrongEmail = `existing-${randomUUID()}@example.invalid`
    await prisma.person.create({ data: { code: `EXIST-${randomUUID().slice(0, 8)}`, email: wrongEmail, displayName: 'Existing real person' } })
    await expect(runDemoSeed({ db: prisma, apply: true, owner: { email: wrongEmail, password: ownerPassword } }))
      .rejects.toMatchObject({ code: 'DEMO_SEED_OWNER_EMAIL_NOT_DEMO' })
    expect(await prisma.business.findUnique({ where: { code: 'DEMO-TH-001' } })).toBeNull()

    // ---- First-release shape (profile 'v1'): what an already-seeded demo database looks like ------
    const legacy = await runDemoSeed({ db: prisma, apply: true, profile: 'v1', owner })
    expect(legacy.created).toMatchObject({ business: 1, project: 3, workItem: 11, customer: 5, category: 2, productMaster: 3, product: 4, staff: 0, team: 0, kpi: 0, stockMovement: 0 })
    const business = await prisma.business.findUnique({ where: { code: 'DEMO-TH-001' } })
    expect(business.name).toContain('(ข้อมูลตัวอย่าง)')
    expect(business.legalEntityId).toBeNull()
    expect(await prisma.workItem.count({ where: { workstream: { project: { businessId: business.id } }, assigneeRef: { not: null } } })).toBe(0)
    expect((await prisma.project.findUnique({ where: { code: 'DEMO-PRJ-003' } })).status).toBe('PLANNED')
    const legacyItemCodes = Array.from({ length: 11 }, (_, index) => `DEMO-WI-${String(index + 1).padStart(3, '0')}`)
    const frozen = async () => ({
      projects: await prisma.project.findMany({ where: { businessId: business.id }, orderBy: { code: 'asc' } }),
      // progressCache is an advisory value that any progress read refreshes; it is not a seeded fact.
      workstreams: (await prisma.workstream.findMany({ where: { project: { businessId: business.id } }, orderBy: { code: 'asc' } }))
        .map(({ progressCache, updatedAt, ...row }) => row),
      items: await prisma.workItem.findMany({ where: { code: { in: legacyItemCodes } }, orderBy: { code: 'asc' } }),
      customers: await prisma.customer.findMany({ where: { businessId: business.id }, orderBy: { code: 'asc' } }),
      products: await prisma.product.findMany({ where: { businessId: business.id }, orderBy: { code: 'asc' } }),
    })
    const legacyRows = await frozen()

    // ---- Top-up: a dry run reports the new rows and writes nothing --------------------------------
    const beforeTopUpDryRun = await counts()
    const topUpPlan = await runDemoSeed({ db: prisma, apply: false, owner })
    expect(await counts()).toEqual(beforeTopUpDryRun)
    expect(topUpPlan.created).toMatchObject({ staff: 4, team: 2, milestone: 8, workItem: 7, stockMovement: 6, roadmap: 1, goal: 2, keyResult: 2, kpi: 3 })

    // ---- Top-up apply: new rows only, every existing row unchanged --------------------------------
    const result = await runDemoSeed({ db: prisma, apply: true, owner })
    expect(result.created).toMatchObject({
      business: 0, project: 0, customer: 0, product: 0,
      staff: 4, team: 2, teamMember: 5, projectTeam: 4, milestone: 8, workItem: 7, stockMovement: 6,
      roadmap: 1, goal: 2, keyResult: 2, leadMeasure: 1, weeklyCommitment: 4, kpi: 3, kpiObservation: 7,
    })
    expect(result.existing).toMatchObject({ business: 1, project: 3, workItem: 11, customer: 5, product: 4 })
    expect(await frozen()).toEqual(legacyRows)
    expect(await prisma.project.count({ where: { businessId: business.id } })).toBe(3)
    expect(await prisma.workItem.count({ where: { workstream: { project: { businessId: business.id } } } })).toBe(18)
    expect(await prisma.customer.count({ where: { businessId: business.id } })).toBe(5)
    expect(await prisma.inventoryCategory.count({ where: { businessId: business.id } })).toBe(2)
    expect(await prisma.productMaster.count({ where: { businessId: business.id } })).toBe(3)
    expect(await prisma.product.count({ where: { businessId: business.id } })).toBe(4)
    expect(await prisma.membership.count({ where: { tenantId: business.tenantId, personId: result.ids.ownerPerson, role: 'OWNER' } })).toBeGreaterThan(0)
    const projectIds = (await prisma.project.findMany({ where: { businessId: business.id }, select: { id: true } })).map(({ id }) => id)
    const itemIds = (await prisma.workItem.findMany({ where: { workstream: { project: { businessId: business.id } } }, select: { id: true } })).map(({ id }) => id)
    expect(await prisma.auditEvent.count({ where: { entityType: 'PROJECT', action: 'CREATED', entityId: { in: projectIds } } })).toBe(3)
    expect(await prisma.auditEvent.count({ where: { entityType: 'WORK_ITEM', action: 'CREATED', entityId: { in: itemIds } } })).toBe(18)
    expect(await prisma.auditEvent.count({ where: { entityType: 'BUSINESS', action: 'CREATED', entityId: business.id } })).toBeGreaterThan(0)
    const demoCustomers = await prisma.customer.findMany({ where: { businessId: business.id }, include: { person: true } })
    expect(demoCustomers.every((customer) => customer.person.email?.endsWith('@example.invalid'))).toBe(true)
    expect(JSON.stringify(result)).not.toContain(ownerPassword)

    // Staff are fictional, credential-less, labelled and example.invalid-only; every write left an audit row.
    const staff = await prisma.person.findMany({ where: { email: { startsWith: 'demo-staff-' } }, include: { credential: true } })
    expect(staff).toHaveLength(4)
    expect(staff.every((row) => row.email.endsWith('@example.invalid') && row.displayName.includes('(ข้อมูลตัวอย่าง)') && row.credential === null)).toBe(true)
    expect(await prisma.auditEvent.count({ where: { entityType: 'PERSON', action: 'CREATED', entityId: { in: staff.map((row) => row.id) } } })).toBe(4)
    const staffMembershipIds = (await prisma.membership.findMany({ where: { personId: { in: staff.map((row) => row.id) } }, select: { id: true } })).map(({ id }) => id)
    expect(staffMembershipIds).toHaveLength(4)
    expect(await prisma.auditEvent.count({ where: { entityType: 'MEMBERSHIP', entityId: { in: staffMembershipIds } } })).toBe(4)

    // Inventory: ledger-derived stock, one genuinely low SKU, a unit cost on every receipt.
    const ownerViewer = await resolveViewer({ principalId: result.ids.ownerPerson, db: prisma })
    const stock = await stockSummary({ businessId: business.id, viewer: ownerViewer, db: prisma })
    const onHand = Object.fromEntries(stock.products.map((row) => [row.code, row.onHand]))
    expect(onHand).toMatchObject({ 'DEMO-SKU-BEAN-250': 55, 'DEMO-SKU-BEAN-500': 8, 'DEMO-SKU-DRIP-10': 50 })
    expect(stock.counts.belowSafetyStock).toBe(1)
    expect(stock.products.find((row) => row.code === 'DEMO-SKU-BEAN-500').belowSafetyStock).toBe(true)
    expect(await prisma.stockMovement.count({ where: { businessId: business.id, kind: 'RECEIPT', costSatang: null } })).toBe(0)
    const movementIds = (await prisma.stockMovement.findMany({ where: { businessId: business.id }, select: { id: true } })).map(({ id }) => id)
    expect(movementIds).toHaveLength(6)
    expect(await prisma.auditEvent.count({ where: { entityId: { in: movementIds } } })).toBeGreaterThanOrEqual(6)

    // Work: every NEW item has a due date and an assignee, with a spread of states and one overdue item;
    // Teams are attached to Projects (the Projects page counter).
    const added = await prisma.workItem.findMany({ where: { code: { in: ['DEMO-WI-012', 'DEMO-WI-013', 'DEMO-WI-014', 'DEMO-WI-015', 'DEMO-WI-016', 'DEMO-WI-017', 'DEMO-WI-018'] } } })
    expect(added).toHaveLength(7)
    expect(added.every((item) => item.targetAt && item.assigneeRef)).toBe(true)
    expect(new Set(added.map((item) => item.status)).size).toBeGreaterThan(3)
    expect(added.some((item) => item.targetAt < new Date() && item.status !== 'DONE')).toBe(true)
    expect(await prisma.projectTeam.count({ where: { projectId: { in: projectIds } } })).toBe(4)
    expect((await prisma.projectTeam.findMany({ where: { projectId: { in: projectIds } }, distinct: ['teamId'] })).length).toBe(2)
    const progress = Object.fromEntries(await Promise.all(projectIds.map(async (id) => {
      const row = await computeProjectProgress(id, { db: prisma })
      return [row.code, row.percent]
    })))
    expect(progress['DEMO-PRJ-001']).toBe(40) // 2 of 5 milestones done: no longer "ACTIVE at 0%"

    // Strategy: roadmap, a WIG whose Key Results move its progress, commitments and a KPI scorecard with history.
    const goal = await prisma.businessGoal.findUnique({ where: { code: 'DEMO-GOAL-001' } })
    expect(goal).toMatchObject({ isWig: true, status: 'ACTIVE' })
    expect(goal.progress).toBeGreaterThan(0)
    expect(await prisma.businessKpi.count({ where: { businessId: business.id } })).toBe(3)
    expect(await prisma.businessKpiObservation.count({ where: { kpi: { businessId: business.id } } })).toBe(7)
    expect(await prisma.businessWeeklyCommitment.count({ where: { businessId: business.id, done: true } })).toBe(2)

    // ---- Re-run is a no-op ------------------------------------------------------------------------
    const beforeRepeat = await counts()
    const repeated = await runDemoSeed({ db: prisma, apply: true, owner })
    expect(zeroed(repeated.created)).toBe(true)
    expect(zeroed(repeated.reconciled)).toBe(true)
    expect(await counts()).toEqual(beforeRepeat)
    expect(await frozen()).toEqual(legacyRows)

    // ---- Reconcile is opt-in: so far PRJ-003 is still PLANNED and the 11 first-release items unassigned
    expect((await prisma.project.findUnique({ where: { code: 'DEMO-PRJ-003' } })).status).toBe('PLANNED')
    const humanChoice = await prisma.person.findFirst({ where: { email: 'demo-staff-002@example.invalid' } })
    await prisma.workItem.update({ where: { code: 'DEMO-WI-001' }, data: { assigneeRef: humanChoice.id } })
    const beforeReconcilePlan = await counts()
    const plan = await runDemoSeed({ db: prisma, apply: false, reconcile: true, owner })
    expect(await counts()).toEqual(beforeReconcilePlan)
    expect(plan.reconciled).toEqual({ projectStatus: 1, workItemAssignee: 10 })
    const reconciled = await runDemoSeed({ db: prisma, apply: true, reconcile: true, owner })
    expect(reconciled.reconciled).toEqual({ projectStatus: 1, workItemAssignee: 10 })
    expect(zeroed(reconciled.created)).toBe(true)
    expect((await prisma.project.findUnique({ where: { code: 'DEMO-PRJ-003' } })).status).toBe('ACTIVE')
    expect((await prisma.workItem.findUnique({ where: { code: 'DEMO-WI-001' } })).assigneeRef).toBe(humanChoice.id) // a value someone set is never overwritten
    expect(await prisma.workItem.count({ where: { workstream: { project: { businessId: business.id } }, assigneeRef: null } })).toBe(0)
    const beforeReconcileRepeat = await counts()
    const reconcileRepeat = await runDemoSeed({ db: prisma, apply: true, reconcile: true, owner })
    expect(reconcileRepeat.reconciled).toEqual({ projectStatus: 0, workItemAssignee: 0 })
    expect(zeroed(reconcileRepeat.created)).toBe(true)
    expect(await counts()).toEqual(beforeReconcileRepeat)

    const secondEmail = `other-${randomUUID()}@example.invalid`
    const account = await createAccount({ email: secondEmail, displayName: 'Other owner', password: ownerPassword, db: prisma })
    await completeProfile({ personId: account.id, displayName: 'Other owner', firstName: 'Other', lastName: 'Owner', phone: '000-000-0000', db: prisma })
    const starter = await createOnboardingWorkspace({ personId: account.id, name: `Other group ${randomUUID()}`, db: prisma })
    const secondViewer = await resolveViewer({ principalId: account.id, db: prisma })
    const secondBusiness = await createBusinessInGroup({
      name: 'Other business', code: `OTHER-${randomUUID().slice(0, 8)}`, portfolioId: starter.portfolioId,
    }, { viewer: secondViewer, db: prisma })
    const isolatedViewer = await resolveViewer({ principalId: account.id, db: prisma })
    expect(isolatedViewer.visibleBusinessIds).not.toContain(business.id)
    const scopedProjects = await listProjects({ tenantId: secondBusiness.tenant.id })
    expect(JSON.stringify(scopedProjects)).not.toContain('DEMO-PRJ')
    expect(JSON.stringify(scopedProjects)).not.toContain('ข้อมูลตัวอย่าง')
    expect(await prisma.product.findMany({ where: { tenantId: secondBusiness.tenant.id, code: { startsWith: 'DEMO-' } } })).toHaveLength(0)
    expect(await prisma.team.count({ where: { businessId: secondBusiness.business.id } })).toBe(0)
    expect(await prisma.businessKpi.count({ where: { businessId: secondBusiness.business.id } })).toBe(0)
    await expect(listProducts({ businessId: business.id, viewer: isolatedViewer, db: prisma })).rejects.toMatchObject({ status: 404 })
  }, 240_000)
})
