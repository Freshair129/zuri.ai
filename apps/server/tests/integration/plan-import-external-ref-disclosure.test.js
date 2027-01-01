// @req FR-019 — a refused external id says nothing about the record it points at
// @spec SEC-001, SEC-008
import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'

import prisma from '@/lib/db'
import { commitPlan, dryRunPlan } from '@/modules/project-manager/import/plan-import-service'
import { mintApiAccessKey } from '@/modules/identity/api-access-auth'
import { makeOperatorViewer } from '../factories/viewer'

const id = () => randomUUID().slice(0, 8)

async function world() {
  const portfolio = await prisma.portfolio.create({ data: { code: `PF-${id()}`, name: 'p' } })
  const tenant = await prisma.tenant.create({ data: { code: `TN-${id()}`, name: 't', portfolioId: portfolio.id } })
  const business = await prisma.business.create({ data: { code: `BU-${id()}`, name: 'b', tenantId: tenant.id } })
  const workspace = await prisma.workspace.create({
    data: { code: `WS-${id()}`, name: 'w', scopeType: 'BUSINESS', businessId: business.id, tenantId: tenant.id },
  })
  return { tenant, business, workspace }
}

const plan = (target, externalId) => ({
  schemaVersion: '1.0',
  scope: { workspaceCode: target.workspace.code },
  project: { code: `PJ-${id()}`, name: 'p', externalRefs: [{ system: 'erp', id: externalId }] },
  workstreams: [],
})

let mine, theirs, victim, viewer
const mapRef = async (entityType, entityId) => {
  const value = `EXT-${id()}`
  await prisma.externalRef.create({ data: { system: 'erp', value, entityType, entityId } })
  return value
}

beforeAll(async () => {
  ;[mine, theirs] = [await world(), await world()]
  const key = await mintApiAccessKey({
    label: 'import', tenantId: mine.tenant.id,
    viewer: makeOperatorViewer({ visibleBusinessIds: [], ownedBusinessIds: [] }),
  })
  viewer = { isApiAccess: true, tenantId: mine.tenant.id, serviceAccountId: key.id }
  victim = await prisma.project.create({
    data: { code: `PJ-${id()}`, name: 'secret', workspaceId: theirs.workspace.id, businessId: theirs.business.id },
  })
})

async function outcomes(externalId) {
  const input = plan(mine, externalId)
  const options = { workspaceId: mine.workspace.id, viewer }
  const preview = await dryRunPlan(input, options)
  const result = await commitPlan(input, options)
  expect(preview.valid).toBe(false)
  expect(result.committed).toBe(false)
  expect(JSON.stringify(preview)).toContain(input.project.code)
  return JSON.stringify([preview, result])
}

describe('refused external id', () => {
  it('does not reveal the code or id of a record outside the target scope', async () => {
    const told = await outcomes(await mapRef('PROJECT', victim.id))
    expect(told).not.toContain(victim.code)
    expect(told).not.toContain(victim.id)
  })

  it('does not reveal the id of a record that no longer exists', async () => {
    const gone = randomUUID()
    const told = await outcomes(await mapRef('PROJECT', gone))
    expect(told).not.toContain(gone)
  })

  it('answers a dependency on foreign records the same whether or not they have one', async () => {
    const stream = await prisma.workstream.create({
      data: { code: `WST-${id()}`, name: 's', projectId: victim.id, executionMode: 'SOFTWARE_SPRINT', progressStrategy: 'TASK_WEIGHT' },
    })
    await prisma.dependency.create({
      data: { sourceType: 'PROJECT', sourceId: victim.id, targetType: 'WORKSTREAM', targetId: stream.id, dependencyType: 'BLOCKS' },
    })
    const input = {
      schemaVersion: '1.0',
      scope: { workspaceCode: mine.workspace.code },
      project: { code: victim.code, name: 'p' },
      workstreams: [{ code: stream.code, name: 's', executionMode: 'SOFTWARE_SPRINT', progressStrategy: 'TASK_WEIGHT' }],
      dependencies: [{ sourceRef: victim.code, targetRef: stream.code, type: 'BLOCKS' }],
    }
    const preview = await dryRunPlan(input, { workspaceId: mine.workspace.id, viewer })
    expect(preview.errors.join(' ')).toContain('CONTRACT_REQUIRED')
  })
})
