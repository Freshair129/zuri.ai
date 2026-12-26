// @req FR-313, FR-314 — draft, check and publish versions of a Branch floor plan.
//   Edits change only the draft, publishing swaps the whole plan in one audited
//   transaction, and table, room and zone elements are linked to booking
//   resources. An earlier version can be copied into a new draft.
// @spec ADR-131; ADR-130 sections 3 and 4 (parents are confirmed by a person)
// @tested tests/integration/fr311-floor-and-seating.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { RESTAURANT_FLOOR_WRITE_PERMISSION, RESTAURANT_READ_PERMISSION } from '@/modules/identity/rbac'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { inBookingTransaction, lockResources } from '@/modules/booking/application/allocation-service'
import { listBranchResources, listLiveClaims, writeResource } from '@/modules/booking/application/floor-contract'
import { ancestorIds, descendantIds } from '@/modules/booking/domain/availability'
import { BOOKABLE_ELEMENT_TYPES, checkPlan, emptyPlanDoc, nameKey } from '../domain/floor-plan'
import { parsePlanDoc, readPlanDoc, writePlanDoc } from './plan-document'
import { actorOf, failure, floorScope } from './shared'

const zScope = { businessId: z.string().min(1), branchId: z.string().min(1) }
const zRead = z.object(zScope).passthrough()
const zCreateDraft = z.object({ ...zScope, fromVersionId: z.string().min(1).nullable().optional() }).strict()
const zSaveDraft = z.object({ ...zScope, version: z.number().int().positive(), doc: z.unknown() }).strict()
const zClaim = z.object({ ...zScope, version: z.number().int().positive() }).strict()

const read = (db, viewer, input) => floorScope(db, viewer, input, RESTAURANT_READ_PERMISSION)
const write = (db, viewer, input) => floorScope(db, viewer, input, RESTAURANT_FLOOR_WRITE_PERMISSION)

const planOf = (db, scope) => db.floorPlan.findUnique({ where: { branchId: scope.branchId } })
const draftOf = (db, planId) => db.floorPlanVersion.findFirst({ where: { planId, status: 'DRAFT' } })
const audit = (tx, viewer, scope, planId, action, payload) => recordAudit(tx, {
  entityType: 'FLOOR_PLAN', entityId: planId, action, payload, actorId: actorOf(viewer), tenantId: scope.tenantId, businessId: scope.businessId,
})

async function loadDraft(db, scope) {
  const plan = await planOf(db, scope)
  const draft = plan && await draftOf(db, plan.id)
  if (!draft) throw failure(404, 'Floor plan draft not found')
  return { plan, draft }
}

/** The published plan's summary, the open draft with its content and the version list. */
export async function getFloorPlan(input, { db = prisma, viewer } = {}) {
  const scope = await read(db, viewer, zRead.parse(input))
  const plan = await planOf(db, scope)
  if (!plan) return { plan: null, draft: null, versions: [] }
  const versions = await db.floorPlanVersion.findMany({
    where: { planId: plan.id }, orderBy: { number: 'desc' },
    select: { id: true, number: true, status: true, publishedAt: true, version: true },
  })
  const draft = versions.find((row) => row.status === 'DRAFT')
  return {
    plan: { id: plan.id, name: plan.name, publishedVersionId: plan.publishedVersionId },
    draft: draft ? { id: draft.id, number: draft.number, version: draft.version, doc: await readPlanDoc(db, draft.id) } : null,
    versions: versions.filter((row) => row.status !== 'DRAFT'),
  }
}

/** Seats shown on a copied plan follow the resource, which booking may have changed. */
function refreshFromResources(doc, resources) {
  const byId = new Map(resources.map((row) => [row.id, row]))
  return {
    ...doc,
    elements: doc.elements.map((element) => {
      const resource = byId.get(element.resourceId)
      if (!resource || element.type !== 'TABLE') return element
      return { ...element, style: { ...element.style, seats: resource.seatsPerUnit, maxExtraSeats: resource.maxExtraSeats } }
    }),
  }
}

export async function createDraft(input, { db = prisma, viewer } = {}) {
  const { fromVersionId, ...where } = zCreateDraft.parse(input)
  const scope = await write(db, viewer, where)
  const create = () => db.$transaction(async (tx) => {
    const plan = await planOf(tx, scope)
      ?? await tx.floorPlan.create({ data: { ...scope, name: 'ผังร้าน' } })
    if (await draftOf(tx, plan.id)) throw failure(409, 'FLOOR_DRAFT_EXISTS')
    const sourceId = fromVersionId ?? plan.publishedVersionId
    let doc = emptyPlanDoc()
    if (sourceId) {
      const source = await tx.floorPlanVersion.findFirst({ where: { id: sourceId, planId: plan.id } })
      if (!source) throw failure(404, 'Floor plan version not found')
      doc = refreshFromResources(await readPlanDoc(tx, source.id), await listBranchResources(tx, scope))
    }
    const last = await tx.floorPlanVersion.findFirst({ where: { planId: plan.id }, orderBy: { number: 'desc' } })
    const draft = await tx.floorPlanVersion.create({ data: { ...scope, planId: plan.id, number: (last?.number ?? 0) + 1 } })
    await writePlanDoc(tx, scope, draft.id, doc)
    await audit(tx, viewer, scope, plan.id, 'DRAFT_CREATED', { number: draft.number, fromVersionId: sourceId })
    return { id: draft.id, number: draft.number, version: draft.version, doc }
  })
  try {
    return await create()
  } catch (error) {
    // Two editors starting at once: one plan per Branch, one number per plan.
    if (error?.code === 'P2002') throw failure(409, 'FLOOR_DRAFT_EXISTS')
    throw error
  }
}

/** Win the draft's version or refuse: two editors never overwrite each other. */
async function claimDraft(tx, draft, version, data = {}) {
  const written = await tx.floorPlanVersion.updateMany({
    where: { id: draft.id, version, status: 'DRAFT' }, data: { ...data, version: { increment: 1 } },
  })
  if (written.count !== 1) throw failure(409, 'FLOOR_DRAFT_CHANGED')
}

export async function saveDraft(input, { db = prisma, viewer } = {}) {
  const { version, doc: raw, ...where } = zSaveDraft.parse(input)
  const scope = await write(db, viewer, where)
  const doc = parsePlanDoc(raw)
  const known = new Set((await listBranchResources(db, scope)).map((row) => row.id))
  if (doc.elements.some((element) => element.resourceId && !known.has(element.resourceId))) throw failure(422, 'RESOURCE_NOT_FOUND')
  const { draft } = await loadDraft(db, scope)
  return db.$transaction(async (tx) => {
    await claimDraft(tx, draft, version)
    await writePlanDoc(tx, scope, draft.id, doc)
    return { id: draft.id, number: draft.number, version: version + 1 }
  }, { maxWait: 10_000, timeout: 30_000 })
}

export async function discardDraft(input, { db = prisma, viewer } = {}) {
  const { version, ...where } = zClaim.parse(input)
  const scope = await write(db, viewer, where)
  const { plan, draft } = await loadDraft(db, scope)
  await db.$transaction(async (tx) => {
    await claimDraft(tx, draft, version)
    await tx.floorPlanVersion.delete({ where: { id: draft.id } })
    await audit(tx, viewer, scope, plan.id, 'DRAFT_DISCARDED', { number: draft.number })
  })
  return { discarded: true }
}

/**
 * Resources with a seated party or a current or future allocation, counting a
 * node's ancestors and descendants: a booked zone is booked at its tables.
 */
async function busyResourceIds(db, scope, now) {
  const resources = await listBranchResources(db, scope)
  const tree = new Map(resources.map((row) => [row.id, row]))
  const { allocations } = await listLiveClaims(db, scope, now)
  const seated = await db.tableSession.findMany({ where: { businessId: scope.businessId, branchId: scope.branchId, status: 'OPEN' }, select: { id: true } })
  const overstaying = seated.length
    ? await db.resourceAllocation.findMany({ where: { holderType: 'TABLE_SESSION', holderId: { in: seated.map((row) => row.id) }, releasedAt: null } })
    : []
  const busy = new Set()
  for (const { resourceId } of [...allocations, ...overstaying]) {
    for (const id of [resourceId, ...ancestorIds(tree, resourceId), ...descendantIds(tree, resourceId)]) busy.add(id)
  }
  return busy
}

async function runChecks(db, scope, plan, draft, now) {
  const doc = await readPlanDoc(db, draft.id)
  const published = plan.publishedVersionId ? await readPlanDoc(db, plan.publishedVersionId) : null
  return { doc, published, ...checkPlan(doc, { published, busyResourceIds: await busyResourceIds(db, scope, now) }) }
}

export async function checkDraft(input, { db = prisma, viewer, now = new Date() } = {}) {
  const scope = await read(db, viewer, zRead.parse(input))
  const { plan, draft } = await loadDraft(db, scope)
  const { errors, warnings } = await runChecks(db, scope, plan, draft, now)
  return { errors, warnings }
}

function freeCode(label, taken) {
  const base = String(label).trim().slice(0, 32)
  let code = base
  for (let n = 2; taken.has(nameKey(code)); n += 1) code = `${base.slice(0, 28)}-${n}`
  return code
}

/**
 * Bring the Branch's resources in line with the plan being published: create or
 * reuse one per unlinked table, room and zone, apply names, seats and confirmed
 * parents, and archive what the plan no longer holds.
 * @returns the elements with their resource ids
 */
async function syncResources(tx, scope, doc, published, actorId, now) {
  const existing = await listBranchResources(tx, scope)
  const byId = new Map(existing.map((row) => [row.id, row]))
  const used = new Set(doc.elements.map((element) => element.resourceId).filter(Boolean))
  const codes = new Set(existing.map((row) => nameKey(row.code)))
  const idByKey = new Map()
  const linked = new Map()
  const order = BOOKABLE_ELEMENT_TYPES
  const bookable = doc.elements.filter((element) => order.includes(element.type))
    .sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
  const { allocations } = await listLiveClaims(tx, scope, now)
  const tree = new Map(byId)

  for (const element of bookable) {
    const label = element.label.trim()
    let resource = byId.get(element.resourceId)
    if (element.resourceId && (!resource || resource.kind !== element.type)) throw failure(422, 'RESOURCE_NOT_FOUND')
    if (!resource) {
      resource = existing.find((row) => row.kind === element.type && !used.has(row.id) && nameKey(row.code) === nameKey(label))
      if (resource) used.add(resource.id)
    }
    const confirmed = element.style.parentKey
    const parentId = confirmed === undefined ? resource?.parentResourceId ?? null : confirmed === null ? null : idByKey.get(confirmed) ?? null
    if (parentId) {
      const parent = tree.get(parentId)
      const allowed = element.type === 'TABLE' ? ['ZONE', 'ROOM'] : element.type === 'ROOM' ? ['ZONE'] : []
      if (!parent || !allowed.includes(parent.kind)) throw failure(422, 'RESOURCE_PARENT_INVALID')
    }
    if (resource && (resource.parentResourceId ?? null) !== parentId) {
      const family = [resource.id, ...descendantIds(tree, resource.id)]
      if (allocations.some((row) => family.includes(row.resourceId))) throw failure(409, 'RESOURCE_HAS_ALLOCATIONS')
    }
    const seats = element.type === 'TABLE'
      ? { seatsPerUnit: element.style.seats ?? resource?.seatsPerUnit ?? 4, maxExtraSeats: element.style.maxExtraSeats ?? resource?.maxExtraSeats ?? 0 }
      : {}
    const fields = { name: label, parentResourceId: parentId, status: 'ACTIVE', ...seats }
    const changed = !resource || Object.entries(fields).some(([name, value]) => resource[name] !== value)
    if (!resource) {
      const code = freeCode(label, codes)
      codes.add(nameKey(code))
      resource = await writeResource(tx, { scope, fields: { ...fields, kind: element.type, code }, actorId })
    } else if (changed) {
      resource = await writeResource(tx, { scope, id: resource.id, fields, actorId })
    }
    tree.set(resource.id, resource)
    idByKey.set(element.key, resource.id)
    linked.set(element.key, resource.id)
  }

  const kept = new Set(linked.values())
  const removed = (published?.elements ?? []).map((element) => element.resourceId).filter((id) => id && !kept.has(id))
  for (const id of new Set(removed)) {
    for (const child of [...tree.values()].filter((row) => row.parentResourceId === id)) {
      tree.set(child.id, await writeResource(tx, { scope, id: child.id, fields: { parentResourceId: null }, actorId }))
    }
    if (tree.has(id)) await writeResource(tx, { scope, id, fields: { status: 'ARCHIVED' }, actorId })
  }
  return linked
}

export async function publishDraft(input, { db = prisma, viewer, now = new Date() } = {}) {
  const { version, ...where } = zClaim.parse(input)
  const scope = await write(db, viewer, where)
  const found = await loadDraft(db, scope)
  return inBookingTransaction(db, async (tx) => {
    await claimDraft(tx, found.draft, version, { status: 'PUBLISHED', publishedAt: now, publishedByPersonId: actorOf(viewer) })
    const plan = await planOf(tx, scope)
    // Lock every resource first, so no booking can land between the check and the swap.
    const ids = (await listBranchResources(tx, scope)).map((row) => row.id)
    if (ids.length) await lockResources(tx, scope, ids)
    const { doc, published, errors, warnings } = await runChecks(tx, scope, plan, found.draft, now)
    if (errors.length) throw failure(409, 'FLOOR_PLAN_INVALID', errors)
    const linked = await syncResources(tx, scope, doc, published, actorOf(viewer), now)
    for (const [stableKey, resourceId] of linked) {
      await tx.floorElement.updateMany({ where: { versionId: found.draft.id, stableKey }, data: { resourceId } })
    }
    if (plan.publishedVersionId) {
      await tx.floorPlanVersion.update({ where: { id: plan.publishedVersionId }, data: { status: 'ARCHIVED', version: { increment: 1 } } })
    }
    await tx.floorPlan.update({ where: { id: plan.id }, data: { publishedVersionId: found.draft.id, version: { increment: 1 } } })
    await audit(tx, viewer, scope, plan.id, 'PUBLISHED', { number: found.draft.number, warnings: warnings.length })
    return { id: found.draft.id, number: found.draft.number, warnings }
  })
}
