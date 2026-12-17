// @req FR-016, FR-120
// @spec SEC-008, BR-016, FR-074(c)
// @tested tests/integration/demo-provision.test.js
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import prisma from '@/lib/db'
import { createAccount } from '@/modules/identity/signup-service'
import { completeProfile, getOnboardingState } from '@/modules/identity/onboarding-service'
import { resolveViewer } from '@/modules/identity/resolve-viewer'
import { runDemoProvision, demoProvisionBusinessCode } from '../../scripts/lib/demo-provision.mjs'
import { main } from '../../scripts/demo-provision.mjs'

const suffix = randomUUID().slice(0, 8)
const emailFor = (tag) => `prov-${tag}-${suffix}@example.com`

async function signUp(tag, { profile = true } = {}) {
  const account = await createAccount({ email: emailFor(tag), displayName: `Prov ${tag}`, password: 'Provision-password-123', db: prisma })
  if (profile) await completeProfile({ personId: account.id, firstName: 'ทดสอบ', lastName: 'ระบบ', phone: '0800000000', db: prisma })
  return prisma.person.findUnique({ where: { id: account.id } })
}

const scopeCounts = async () => [
  await prisma.business.count(), await prisma.tenant.count(), await prisma.workspace.count(),
  await prisma.portfolio.count(), await prisma.membership.count(), await prisma.workspaceMembership.count(),
]

describe('demo provision for an existing account', () => {
  it('a fresh signup has nothing to open; dry run writes nothing; apply gives an owned tenant; a re-run is a no-op', async () => {
    const account = await signUp('ok')
    expect((await getOnboardingState({ personId: account.id })).nextStep).toBe('WAITING_ROOM')
    expect((await resolveViewer({ principalId: account.id, db: prisma })).ownedBusinessIds).toEqual([])

    const before = await scopeCounts()
    const dry = await runDemoProvision({ db: prisma, email: emailFor('ok') })
    expect(dry).toMatchObject({ mode: 'dry-run', status: 'would-create' })
    expect(await scopeCounts()).toEqual(before)

    const applied = await runDemoProvision({ db: prisma, email: emailFor('ok').toUpperCase(), apply: true })
    expect(applied.status).toBe('created')
    const business = await prisma.business.findUnique({ where: { code: demoProvisionBusinessCode(account.code) } })
    expect(business.name).toContain('(ข้อมูลตัวอย่าง)')
    expect(applied.ids.business).toBe(business.id)

    const viewer = await resolveViewer({ principalId: account.id, db: prisma })
    expect(viewer.ownedBusinessIds).toContain(business.id)
    expect((await getOnboardingState({ personId: account.id })).hasBusinessAccess).toBe(true)
    expect(await prisma.auditEvent.count({ where: { action: 'DEMO_TENANT_PROVISIONED', entityId: account.id } })).toBe(1)

    const afterFirst = await scopeCounts()
    const again = await runDemoProvision({ db: prisma, email: emailFor('ok'), apply: true })
    expect(again).toMatchObject({ status: 'already-provisioned', ids: { business: business.id } })
    expect(await scopeCounts()).toEqual(afterFirst)
  })

  it('only the named account gains authority', async () => {
    const target = await signUp('target')
    const bystander = await signUp('bystander')
    await runDemoProvision({ db: prisma, email: emailFor('target'), apply: true })
    expect(await prisma.membership.count({ where: { personId: bystander.id } })).toBe(0)
    expect(await prisma.workspaceMembership.count({ where: { personId: bystander.id } })).toBe(0)
    expect((await resolveViewer({ principalId: bystander.id, db: prisma })).ownedBusinessIds).toEqual([])
    expect((await resolveViewer({ principalId: target.id, db: prisma })).ownedBusinessIds).toHaveLength(1)
  })

  it('refuses an unknown account, an incomplete profile, and a Business code that is not a demo one', async () => {
    await expect(runDemoProvision({ db: prisma, email: emailFor('nobody'), apply: true })).rejects.toMatchObject({ code: 'DEMO_PROVISION_ACCOUNT_NOT_FOUND' })
    expect(await prisma.person.count({ where: { email: emailFor('nobody') } })).toBe(0)

    const noProfile = await signUp('noprofile', { profile: false })
    await expect(runDemoProvision({ db: prisma, email: emailFor('noprofile'), apply: true })).rejects.toMatchObject({ code: 'DEMO_PROVISION_PROFILE_INCOMPLETE' })
    expect(await prisma.membership.count({ where: { personId: noProfile.id } })).toBe(0)

    const squatted = await signUp('squat')
    const tenant = await prisma.tenant.create({
      data: { code: `TNT-SQ-${suffix}`, name: 'Real customer tenant', portfolio: { create: { code: `PF-SQ-${suffix}`, name: 'Real' } } },
    })
    await prisma.business.create({ data: { code: demoProvisionBusinessCode(squatted.code), name: 'Real customer business', tenantId: tenant.id } })
    await expect(runDemoProvision({ db: prisma, email: emailFor('squat'), apply: true })).rejects.toMatchObject({ code: 'DEMO_PROVISION_CODE_NOT_DEMO' })
  })

  it('the CLI writes only with a confirmed local target and prints no secret or e-mail', async () => {
    const account = await signUp('cli')
    const lines = []
    const log = (line) => lines.push(line)
    const env = { DATABASE_URL: 'file:./test.db' }
    await main(['--email', emailFor('cli')], env, { db: prisma, log })
    expect(await prisma.business.findUnique({ where: { code: demoProvisionBusinessCode(account.code) } })).toBeNull()
    // The dry run says in English that nothing was written, what it would create, what it never
    // creates, and the next UI step.
    const dryOutput = lines.join('\n')
    expect(dryOutput).toContain('DRY RUN: nothing was written')
    expect(dryOutput).toContain('NOT created')
    expect(dryOutput).toContain('/projects')
    await main(['--email', emailFor('cli'), '--apply', '--confirm-target', 'sqlite:test.db'], env, { db: prisma, log })
    expect(await prisma.business.findUnique({ where: { code: demoProvisionBusinessCode(account.code) } })).not.toBeNull()
    const output = lines.join('\n')
    expect(output).toContain('demo-provision.result')
    expect(output).toContain('APPLIED: created the following')
    expect(output).toContain('one empty starter Space')
    expect(output).toContain('projects, workstreams or work items')
    expect(output).not.toContain('Provision-password-123')
    expect(output).not.toContain(emailFor('cli'))
  })
})
