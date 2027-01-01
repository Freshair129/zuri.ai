// @req FR-073 — a plan import may only use a Repository of the Business it writes to
// @spec SEC-001, SEC-008
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'

import prisma from '@/lib/db'
import { mintApiAccessKey } from '@/modules/identity/api-access-auth'
import { commitPlan, dryRunPlan } from '@/modules/project-manager/import/plan-import-service'
import { createPipelinePreviewDb } from '@/modules/project-manager/import/pipeline-preview-db'
import { canImportRepository } from '@/modules/project-manager/import/repository-scope'
import { readPipelineState } from '@/modules/project-manager/application/pipeline-state'
import { makeOperatorViewer } from '../factories/viewer'

const id = () => randomUUID().slice(0, 8)
const ORIGINAL = 'https://example.test/original'
const CHANGED = 'https://example.test/changed'

async function tenantWorld() {
  const portfolio = await prisma.portfolio.create({ data: { code: `PF-${id()}`, name: 'p' } })
  const tenant = await prisma.tenant.create({ data: { code: `TN-${id()}`, name: 't', portfolioId: portfolio.id } })
  return { tenant, ...(await businessWorld(tenant)) }
}

async function businessWorld(tenant) {
  const business = await prisma.business.create({ data: { code: `BU-${id()}`, name: 'b', tenantId: tenant.id } })
  const workspace = await prisma.workspace.create({
    data: { code: `WS-${id()}`, name: 'w', scopeType: 'BUSINESS', businessId: business.id, tenantId: tenant.id },
  })
  return { business, workspace }
}

const repository = (businessId) => prisma.repository.create({
  data: { code: `RP-${id()}`, businessId, provider: 'GITHUB', url: ORIGINAL },
})

const plan = (world, repoCode) => ({
  schemaVersion: '1.0',
  scope: { workspaceCode: world.workspace.code },
  project: { code: `PJ-${id()}`, name: 'p' },
  workstreams: [],
  repositories: [{ code: repoCode, provider: 'GITHUB', url: CHANGED }],
})

let mine, theirs, viewer
const commit = (world, repoCode) => commitPlan(plan(world, repoCode), { workspaceId: world.workspace.id, viewer })
const stored = (repo) => prisma.repository.findUnique({ where: { id: repo.id }, include: { projects: true } })

async function expectRefused(repo) {
  const preview = await dryRunPlan(plan(mine, repo.code), { workspaceId: mine.workspace.id, viewer })
  expect(preview.valid).toBe(false)
  const linksBefore = (await stored(repo)).projects.length
  const result = await commit(mine, repo.code)
  expect(result.committed).toBe(false)
  expect(result.errors.join(' ')).toContain(repo.code)
  const after = await stored(repo)
  expect(after.url).toBe(ORIGINAL)
  expect(after.projects).toHaveLength(linksBefore)
}

beforeAll(async () => {
  mine = await tenantWorld()
  theirs = await tenantWorld()
  const key = await mintApiAccessKey({
    label: 'import', tenantId: mine.tenant.id,
    viewer: makeOperatorViewer({ visibleBusinessIds: [], ownedBusinessIds: [] }),
  })
  viewer = { isApiAccess: true, tenantId: mine.tenant.id, serviceAccountId: key.id }
})

describe('plan import and Repository scope', () => {
  it("refuses another Tenant's Repository", async () => {
    await expectRefused(await repository(theirs.business.id))
  })

  it('refuses a Repository with no Business and no link', async () => {
    await expectRefused(await repository(null))
  })

  it('refuses a Repository with no Business that another Tenant uses', async () => {
    const repo = await repository(null)
    const project = await prisma.project.create({
      data: { code: `PJ-${id()}`, name: 'p', workspaceId: theirs.workspace.id, businessId: theirs.business.id },
    })
    await prisma.projectRepository.create({ data: { projectId: project.id, repoId: repo.id, role: 'PRIMARY' } })
    await expectRefused(repo)
  })

  it('gives a new Repository the Business it was imported into', async () => {
    const code = `RP-${id()}`
    expect((await commit(mine, code)).committed).toBe(true)
    expect((await prisma.repository.findUnique({ where: { code } })).businessId).toBe(mine.business.id)
  })

  it("updates and links the Business's own Repository", async () => {
    const repo = await repository(mine.business.id)
    expect((await commit(mine, repo.code)).committed).toBe(true)
    const after = await stored(repo)
    expect(after.url).toBe(CHANGED)
    expect(after.projects).toHaveLength(1)
  })

  it('still uses an older Repository with no Business that only this Business uses', async () => {
    const repo = await repository(null)
    const project = await prisma.project.create({
      data: { code: `PJ-${id()}`, name: 'p', workspaceId: mine.workspace.id, businessId: mine.business.id },
    })
    await prisma.projectRepository.create({ data: { projectId: project.id, repoId: repo.id, role: 'PRIMARY' } })
    expect((await commit(mine, repo.code)).committed).toBe(true)
    expect((await stored(repo)).url).toBe(CHANGED)
  })

  it('judges the same older Repository inside the in-memory bundle preview', async () => {
    const repo = await repository(null)
    const data = { name: 'p', workspaceId: mine.workspace.id, businessId: mine.business.id }
    const existing = await prisma.project.create({ data: { code: `PJ-${id()}`, ...data } })
    await prisma.projectRepository.create({ data: { projectId: existing.id, repoId: repo.id, role: 'PRIMARY' } })
    const preview = createPipelinePreviewDb(prisma, await readPipelineState(prisma))
    const planned = await preview.project.create({ data: { code: `PJ-${id()}`, ...data } })
    await preview.projectRepository.create({ data: { projectId: planned.id, repoId: repo.id, role: 'REFERENCE' } })
    expect(await canImportRepository(preview, repo, mine.business.id, viewer)).toBe(true)
    expect(await canImportRepository(preview, repo, theirs.business.id, viewer)).toBe(false)
  })

  it('lets a Tenant-wide key use a Repository of another Business in the same Tenant', async () => {
    const sibling = await businessWorld(mine.tenant)
    const repo = await repository(sibling.business.id)
    expect((await commit(mine, repo.code)).committed).toBe(true)
  })
})
