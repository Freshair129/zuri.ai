// @req FR-193 — an Employment may only name a Person already related to the
//   Business's Tenant. Without that, the OWNER of one Tenant could add another
//   Tenant's Person by id and read their name and email off the roster.
// @spec SEC-001, BR-001, ADR-078 D1
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer } from '../factories/viewer'
import { createEmployment, endEmployment } from '@/modules/people/application/employment-service'

const suffix = randomUUID().slice(0, 8)
let portfolio, tenant, business, sibling, foreignTenant, foreignBusiness, owner

const person = (name) => prisma.person.create({
  data: { code: `PER-EMPT-${name}-${suffix}`, displayName: name, email: `${name}-${suffix}@example.test` },
})
const hire = (personId) => createEmployment(
  { personId, tenantId: tenant.id, businessId: business.id }, { viewer: owner },
)

beforeAll(async () => {
  portfolio = await createPortfolio({ code: `PF-EMPT-${suffix}`, name: 'Boundary group' })
  const foreignPortfolio = await createPortfolio({ code: `PF-EMPTX-${suffix}`, name: 'Foreign group' })
  tenant = await createTenant({ portfolioId: portfolio.id, code: `TNT-EMPT-${suffix}`, name: 'Own' })
  foreignTenant = await createTenant({ portfolioId: foreignPortfolio.id, code: `TNT-EMPTX-${suffix}`, name: 'Foreign' })
  business = await createBusiness({ tenantId: tenant.id, code: `BUS-EMPT-${suffix}`, name: 'Own' })
  sibling = await createBusiness({ tenantId: tenant.id, code: `BUS-EMPT2-${suffix}`, name: 'Sibling' })
  foreignBusiness = await createBusiness({ tenantId: foreignTenant.id, code: `BUS-EMPTX-${suffix}`, name: 'Foreign' })
  owner = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [business.id] })
})

describe('FR-193 Employment stays inside the Tenant', () => {
  it('refuses a Person who belongs to another Tenant, the same way as an unknown id', async () => {
    const stranger = await person('stranger')
    const scope = { tenantId: foreignTenant.id, businessId: foreignBusiness.id }
    await prisma.membership.create({
      data: { ...scope, personId: stranger.id, scopeType: 'BUSINESS', role: 'MEMBER', status: 'ACTIVE' },
    })
    await prisma.employment.create({ data: { ...scope, personId: stranger.id } })

    await expect(hire(stranger.id)).rejects.toMatchObject({ status: 404, message: 'Person not found' })
    await expect(hire(randomUUID())).rejects.toMatchObject({ status: 404, message: 'Person not found' })
    expect(await prisma.employment.count({ where: { personId: stranger.id, businessId: business.id } })).toBe(0)
  })

  it('refuses a registered Person with no relationship to any Tenant', async () => {
    const unrelated = await person('unrelated')
    await expect(hire(unrelated.id)).rejects.toMatchObject({ status: 404 })
  })

  it('accepts a Workspace member of the Portfolio', async () => {
    const colleague = await person('workspace')
    await prisma.workspaceMembership.create({ data: { portfolioId: portfolio.id, personId: colleague.id } })
    await expect(hire(colleague.id)).resolves.toMatchObject({ personId: colleague.id })
  })

  it('accepts a LINE contact of this Tenant who has no login (ADR-078)', async () => {
    const contact = await person('line')
    await prisma.channelIdentity.create({
      data: { personId: contact.id, tenantId: tenant.id, channel: 'LINE', channelAccountId: `acc-${suffix}`, providerSubject: `U-${suffix}` },
    })
    await expect(hire(contact.id)).resolves.toMatchObject({ personId: contact.id })
  })

  it('refuses a contact whose link to this Tenant was revoked', async () => {
    const revoked = await person('revoked-line')
    await prisma.channelIdentity.create({
      data: { personId: revoked.id, tenantId: tenant.id, channel: 'LINE', channelAccountId: `acc-${suffix}`, providerSubject: `R-${suffix}`, status: 'REVOKED' },
    })
    await expect(hire(revoked.id)).rejects.toMatchObject({ status: 404 })
  })

  it('accepts someone this Tenant has employed before, in another Business', async () => {
    const mover = await person('mover')
    await prisma.employment.create({
      data: { personId: mover.id, tenantId: tenant.id, businessId: sibling.id, status: 'ENDED', endAt: new Date() },
    })
    await expect(hire(mover.id)).resolves.toMatchObject({ personId: mover.id })
  })

  it('re-hires a former staff member whose Membership was revoked', async () => {
    const former = await person('former')
    await prisma.membership.create({
      data: { personId: former.id, tenantId: tenant.id, businessId: business.id, scopeType: 'BUSINESS', role: 'MEMBER', status: 'REVOKED' },
    })
    const first = await hire(former.id)
    await endEmployment(first.id, { viewer: owner, reason: 'fixture' })
    await expect(hire(former.id)).resolves.toMatchObject({ personId: former.id })
  })
})
