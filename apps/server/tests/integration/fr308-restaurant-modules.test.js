// @req FR-308 — module switches, the restaurant preset and server-side enforcement.
// @spec ADR-130; BR-001; SEC-001
// @tested tests/integration/fr308-restaurant-modules.test.js
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer, ownsElsewhere } from '../factories/viewer'
import { BUSINESS_CAPABILITIES, businessHasCapability } from '@/lib/business-capabilities'
import { applyBusinessPreset, updateBusinessCapability } from '@/modules/business/application/business-capability-service'
import { assertModuleAccess } from '@/modules/business/application/business-module-access'
import { BOOKING_RESERVATION_WRITE_PERMISSION, ROLE_PERMISSIONS } from '@/modules/identity/rbac'

const MODULES = ['reservations', 'walkInQueue', 'tableService']
let tenant, business, branch

const owner = () => makeViewer({ ownedBusinessIds: [business.id], visibleBusinessIds: [business.id] })
const row = () => prisma.business.findUnique({ where: { id: business.id } })
const enabled = async () => {
  const current = await row()
  return MODULES.filter((key) => businessHasCapability(current, key))
}

async function seedBusiness() {
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  const portfolio = await createPortfolio({ name: `FR308 ${suffix}`, code: `PF-F308-${suffix}` })
  tenant = await createTenant({ portfolioId: portfolio.id, name: `FR308 T ${suffix}`, code: `TNT-F308-${suffix}` })
  business = await createBusiness({ tenantId: tenant.id, name: `FR308 Biz ${suffix}`, code: `BUS-F308-${suffix}` })
  branch = await createBranch({ tenantId: tenant.id, businessId: business.id, name: `FR308 Br ${suffix}`, code: `BR-F308-${suffix}` })
}

describe('FR-308 modules that are not built', () => {
  const shipped = MODULES.map((key) => BUSINESS_CAPABILITIES[key].built)
  beforeAll(async () => {
    // All three modules ship built; the refusal is proven by switching the flags off.
    for (const key of MODULES) BUSINESS_CAPABILITIES[key].built = false
    await seedBusiness()
  })
  afterAll(() => MODULES.forEach((key, i) => { BUSINESS_CAPABILITIES[key].built = shipped[i] }))

  it('are off by default, and neither the switch nor the preset can turn them on', async () => {
    expect(await enabled()).toEqual([])
    expect(shipped).toEqual([true, true, true])
    for (const capability of MODULES) {
      expect(BUSINESS_CAPABILITIES[capability]).toMatchObject({ default: false, built: false })
      await expect(updateBusinessCapability(business.id, { version: business.version, capability, enabled: true }, { viewer: owner() }))
        .rejects.toMatchObject({ status: 409, message: 'MODULE_NOT_BUILT' })
    }
    await expect(applyBusinessPreset(business.id, { version: business.version, preset: 'restaurant' }, { viewer: owner() }))
      .rejects.toMatchObject({ status: 409, message: 'MODULE_NOT_BUILT' })
    expect((await row()).version).toBe(business.version)
  })
})

describe('FR-308 built modules', () => {
  const shipped = MODULES.map((key) => BUSINESS_CAPABILITIES[key].built)
  beforeAll(async () => {
    for (const key of MODULES) BUSINESS_CAPABILITIES[key].built = true
    await seedBusiness()
  })
  afterAll(() => MODULES.forEach((key, i) => { BUSINESS_CAPABILITIES[key].built = shipped[i] }))

  it('the restaurant preset turns the three modules on in one version bump with one audit event', async () => {
    const result = await applyBusinessPreset(business.id, { version: business.version, preset: 'restaurant' }, { viewer: owner() })
    expect(result.version).toBe(business.version + 1)
    expect(await enabled()).toEqual(MODULES)
    expect(businessHasCapability(await row(), 'physicalStock')).toBe(true)
    const events = await prisma.auditEvent.findMany({ where: { entityType: 'BUSINESS', entityId: business.id, action: 'PRESET_APPLIED' } })
    expect(events).toHaveLength(1)
    expect(JSON.parse(events[0].payloadJson)).toMatchObject({ preset: 'restaurant', enabled: MODULES })
    business = await row()
  })

  it('refuses a stale version, a non-owner and another Business', async () => {
    await expect(applyBusinessPreset(business.id, { version: business.version - 1, preset: 'restaurant' }, { viewer: owner() }))
      .rejects.toMatchObject({ status: 409 })
    await expect(applyBusinessPreset(business.id, { version: business.version, preset: 'restaurant' }, { viewer: ownsElsewhere() }))
      .rejects.toMatchObject({ status: 400 })
  })

  it('the helper admits an owner and refuses another Business, a missing permission and a switched-off module', async () => {
    const options = { module: 'reservations', permission: BOOKING_RESERVATION_WRITE_PERMISSION }
    await expect(assertModuleAccess(prisma, owner(), business.id, options)).resolves.toMatchObject({ id: business.id, tenantId: tenant.id })
    await expect(assertModuleAccess(prisma, ownsElsewhere(), business.id, options)).rejects.toMatchObject({ status: 404 })
    const member = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [] })
    await expect(assertModuleAccess(prisma, member, business.id, options)).rejects.toMatchObject({ status: 404 })
    expect(Object.values(ROLE_PERMISSIONS).flat()).not.toContain(BOOKING_RESERVATION_WRITE_PERMISSION)

    await updateBusinessCapability(business.id, { version: business.version, capability: 'reservations', enabled: false }, { viewer: owner() })
    await expect(assertModuleAccess(prisma, owner(), business.id, options)).rejects.toMatchObject({ status: 409, message: 'MODULE_DISABLED' })
    await expect(assertModuleAccess(prisma, owner(), business.id, { ...options, module: ['reservations', 'tableService'] }))
      .resolves.toMatchObject({ id: business.id })
    business = await row()
    await applyBusinessPreset(business.id, { version: business.version, preset: 'restaurant' }, { viewer: owner() })
    business = await row()
  })

  it('cannot turn off a module while it has open work, and can once the work is closed', async () => {
    const scope = { tenantId: tenant.id, businessId: business.id, branchId: branch.id }
    const at = new Date('2026-12-27T11:00:00Z')
    const reservation = await prisma.reservation.create({ data: { ...scope, code: 'RSV-OPEN', contactName: 'A', partySize: 2, startAt: at, endAt: at } })
    const ticket = await prisma.queueTicket.create({ data: { ...scope, serviceDay: '2026-12-27', number: 1, partySize: 2, callingName: 'B' } })
    const session = await prisma.tableSession.create({ data: { ...scope, code: 'TS-OPEN', partySize: 2, expectedEndAt: at } })
    for (const capability of MODULES) {
      await expect(updateBusinessCapability(business.id, { version: business.version, capability, enabled: false }, { viewer: owner() }))
        .rejects.toMatchObject({ status: 409, message: 'MODULE_HAS_OPEN_WORK' })
    }
    await prisma.reservation.update({ where: { id: reservation.id }, data: { status: 'CANCELLED' } })
    await prisma.queueTicket.update({ where: { id: ticket.id }, data: { status: 'SKIPPED' } })
    await prisma.tableSession.update({ where: { id: session.id }, data: { status: 'CLOSED' } })
    for (const capability of MODULES) {
      business = await row()
      await updateBusinessCapability(business.id, { version: business.version, capability, enabled: false }, { viewer: owner() })
    }
    expect(await enabled()).toEqual([])
    expect(await prisma.reservation.count({ where: { businessId: business.id } })).toBe(1)
  })
})
