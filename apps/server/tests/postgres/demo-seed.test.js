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

const ownerEmail = `demo-seed-${randomUUID()}@example.invalid`
const ownerPassword = 'Demo-seed-password-123'
const tables = ['person', 'portfolio', 'tenant', 'business', 'project', 'workItem', 'customer', 'product', 'auditEvent']

async function counts() {
  return Object.fromEntries(await Promise.all(tables.map(async (table) => [table, await prisma[table].count()])))
}

describe('demo seed on embedded PostgreSQL', () => {
  it('dry-runs, applies once, refuses unsafe owner reuse, and preserves tenant isolation', async () => {
    const beforeDryRun = await counts()
    const dryRun = await runDemoSeed({ db: prisma, apply: false, owner: { email: ownerEmail, password: ownerPassword } })
    expect(await counts()).toEqual(beforeDryRun)
    expect(dryRun.mode).toBe('dry-run')
    expect(Object.values(dryRun.created).some((count) => count > 0)).toBe(true)

    const wrongEmail = `existing-${randomUUID()}@example.invalid`
    await prisma.person.create({ data: { code: `EXIST-${randomUUID().slice(0, 8)}`, email: wrongEmail, displayName: 'Existing real person' } })
    await expect(runDemoSeed({ db: prisma, apply: true, owner: { email: wrongEmail, password: ownerPassword } }))
      .rejects.toMatchObject({ code: 'DEMO_SEED_OWNER_EMAIL_NOT_DEMO' })
    expect(await prisma.business.findUnique({ where: { code: 'DEMO-TH-001' } })).toBeNull()

    const result = await runDemoSeed({ db: prisma, apply: true, owner: { email: ownerEmail, password: ownerPassword } })
    expect(result.created).toMatchObject({ business: 1, project: 3, workItem: 11, customer: 5, category: 2, productMaster: 3, product: 4 })
    const business = await prisma.business.findUnique({ where: { code: 'DEMO-TH-001' } })
    expect(business.name).toContain('(ข้อมูลตัวอย่าง)')
    expect(business.legalEntityId).toBeNull()
    expect(await prisma.project.count({ where: { businessId: business.id } })).toBe(3)
    expect(await prisma.workItem.count({ where: { workstream: { project: { businessId: business.id } } } })).toBe(11)
    expect(await prisma.customer.count({ where: { businessId: business.id } })).toBe(5)
    expect(await prisma.inventoryCategory.count({ where: { businessId: business.id } })).toBe(2)
    expect(await prisma.productMaster.count({ where: { businessId: business.id } })).toBe(3)
    expect(await prisma.product.count({ where: { businessId: business.id } })).toBe(4)
    expect(await prisma.membership.count({ where: { tenantId: business.tenantId, personId: result.ids.ownerPerson, role: 'OWNER' } })).toBeGreaterThan(0)
    const projectIds = (await prisma.project.findMany({ where: { businessId: business.id }, select: { id: true } })).map(({ id }) => id)
    const itemIds = (await prisma.workItem.findMany({ where: { workstream: { project: { businessId: business.id } } }, select: { id: true } })).map(({ id }) => id)
    expect(await prisma.auditEvent.count({ where: { entityType: 'PROJECT', action: 'CREATED', entityId: { in: projectIds } } })).toBe(3)
    expect(await prisma.auditEvent.count({ where: { entityType: 'WORK_ITEM', action: 'CREATED', entityId: { in: itemIds } } })).toBe(11)
    expect(await prisma.auditEvent.count({ where: { entityType: 'BUSINESS', action: 'CREATED', entityId: business.id } })).toBeGreaterThan(0)
    const demoCustomers = await prisma.customer.findMany({ where: { businessId: business.id }, include: { person: true } })
    expect(demoCustomers.every((customer) => customer.person.email?.endsWith('@example.invalid'))).toBe(true)
    expect(demoCustomers.every((customer) => !customer.person.email || customer.person.email.endsWith('@example.invalid'))).toBe(true)
    expect(JSON.stringify(result)).not.toContain(ownerPassword)

    const beforeRepeat = await counts()
    const repeated = await runDemoSeed({ db: prisma, apply: true, owner: { email: ownerEmail, password: ownerPassword } })
    expect(Object.values(repeated.created).every((count) => count === 0)).toBe(true)
    expect(await counts()).toEqual(beforeRepeat)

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
    await expect(listProducts({ businessId: business.id, viewer: isolatedViewer, db: prisma })).rejects.toMatchObject({ status: 404 })
  })
})
