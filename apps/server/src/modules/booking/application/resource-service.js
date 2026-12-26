// @req FR-309 — the Branch registry of bookable resources, their blocks and the
//   service hours. Tree rules: a zone has no parent, a room sits in a zone, a
//   table in a zone or a room (so no cycle can form); a pool has neither parent
//   nor children. A block flags the reservations it hits and cancels none.
// @spec ADR-130 sections 3 and 4; BR-001; SEC-001
// @tested tests/integration/fr309-bookable-resources.test.js
import { z } from 'zod'
import prisma from '@/lib/db'
import { BOOKABLE_RESOURCE_KINDS, BOOKABLE_RESOURCE_STATUSES } from '@/lib/validation/enums'
import { BOOKING_READ_PERMISSION, BOOKING_RESOURCE_WRITE_PERMISSION } from '@/modules/identity/rbac'
import { assertModuleAccess, loadBranch } from '@/modules/business/application/business-module-access'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { ancestorIds, descendantIds, isPool, overlaps, peakQuantity } from '../domain/availability'
import {
  activeAllocations, bookingError, flagReservations, inBookingTransaction, liveBlocks, lockResources, scopeData,
} from './allocation-service'

export const RESOURCE_MODULES = ['reservations', 'walkInQueue', 'tableService']
const PARENT_KINDS = { ZONE: [], ROOM: ['ZONE'], TABLE: ['ZONE', 'ROOM'] }
const actor = (viewer) => viewer?.principal?.id ?? null
const count = z.number().int().min(0).max(1000)
const instant = z.string().datetime({ offset: true }).transform((value) => new Date(value))

const zResource = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  code: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(120),
  kind: z.enum(BOOKABLE_RESOURCE_KINDS),
  parentResourceId: z.string().min(1).nullable().optional(),
  quantity: z.number().int().min(1).max(1000).default(1),
  seatsPerUnit: count.default(0),
  maxExtraSeats: count.default(0),
}).strict()

const zResourceUpdate = z.object({
  version: z.number().int().positive(),
  code: z.string().trim().min(1).max(32).optional(),
  name: z.string().trim().min(1).max(120).optional(),
  parentResourceId: z.string().min(1).nullable().optional(),
  quantity: z.number().int().min(1).max(1000).optional(),
  seatsPerUnit: count.optional(),
  maxExtraSeats: count.optional(),
  status: z.enum(BOOKABLE_RESOURCE_STATUSES).optional(),
}).strict()

const zBlock = z.object({
  resourceId: z.string().min(1),
  quantity: z.number().int().min(1).default(1),
  reason: z.string().trim().min(1).max(500),
  startAt: instant,
  endAt: instant.nullable().optional(),
}).strict()

const zServiceHours = z.object({
  businessId: z.string().min(1),
  branchId: z.string().min(1),
  rows: z.array(z.object({
    weekday: z.number().int().min(0).max(6).nullable().optional(),
    serviceDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    opensMinute: z.number().int().min(0).max(1439).default(0),
    closesMinute: z.number().int().min(1).max(2880).default(1440),
    closed: z.boolean().default(false),
  }).strict().refine((row) => (row.weekday == null) !== (row.serviceDay == null), 'one of weekday or serviceDay')
    .refine((row) => row.closed || row.closesMinute > row.opensMinute, 'closes must be after opens')).max(100),
}).strict()

const access = (db, viewer, businessId, permission = BOOKING_RESOURCE_WRITE_PERMISSION) =>
  assertModuleAccess(db, viewer, businessId, { module: RESOURCE_MODULES, permission })

async function assertShape(tx, scope, { kind, parentResourceId, quantity }) {
  const pool = isPool({ kind })
  if (!pool && quantity !== 1) throw bookingError(422, 'UNIQUE_RESOURCE_QUANTITY')
  if (!parentResourceId) return
  if (pool) throw bookingError(422, 'POOL_HAS_NO_PARENT')
  const parent = await tx.bookableResource.findUnique({ where: { id: parentResourceId } })
  if (!parent || parent.branchId !== scope.branchId || parent.status !== 'ACTIVE' || !PARENT_KINDS[kind].includes(parent.kind)) {
    throw bookingError(422, 'RESOURCE_PARENT_INVALID')
  }
}

const codeTaken = (error) => (error?.code === 'P2002' ? bookingError(409, 'RESOURCE_CODE_TAKEN') : error)

function audit(tx, viewer, scope, entityType, entityId, action, payload) {
  return recordAudit(tx, {
    entityType, entityId, action, payload, actorId: actor(viewer), tenantId: scope.tenantId, businessId: scope.businessId,
  })
}

export async function createBookableResource(input, { db = prisma, viewer } = {}) {
  const data = zResource.parse(input)
  const business = await access(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  try {
    return await inBookingTransaction(db, async (tx) => {
      if (data.parentResourceId) await lockResources(tx, scope, [data.parentResourceId])
      await assertShape(tx, scope, data)
      const { businessId, branchId, ...fields } = data
      const created = await tx.bookableResource.create({ data: { ...scopeData(scope), ...fields } })
      await audit(tx, viewer, scope, 'BOOKABLE_RESOURCE', created.id, 'CREATED', { code: created.code, kind: created.kind })
      return created
    })
  } catch (error) {
    throw codeTaken(error)
  }
}

async function loadResource(db, viewer, resourceId, permission) {
  const resource = await db.bookableResource.findUnique({ where: { id: String(resourceId) } })
  if (!resource) throw bookingError(404, 'Resource not found')
  const business = await access(db, viewer, resource.businessId, permission)
  return { resource, scope: { tenantId: business.tenantId, businessId: business.id, branchId: resource.branchId } }
}

export async function updateBookableResource(resourceId, input, { db = prisma, viewer, now = new Date() } = {}) {
  const { version, ...patch } = zResourceUpdate.parse(input)
  const { resource, scope } = await loadResource(db, viewer, resourceId)
  try {
    return await inBookingTransaction(db, async (tx) => {
      const tree = await lockResources(tx, scope, [resource.id, ...(patch.parentResourceId ? [patch.parentResourceId] : [])])
      const current = tree.get(resource.id)
      // The lock above already bumped the row once.
      if (current.version !== version + 1) throw bookingError(409, 'RESOURCE_CHANGED')
      const next = { ...current, ...patch }
      await assertShape(tx, scope, next)
      const moved = (next.parentResourceId ?? null) !== (current.parentResourceId ?? null)
      const archived = next.status === 'ARCHIVED' && current.status !== 'ARCHIVED'
      const family = [current.id, ...descendantIds(tree, current.id)]
      const upcoming = await activeAllocations(tx, family, now)
      if ((moved || archived) && upcoming.length) throw bookingError(409, 'RESOURCE_HAS_ALLOCATIONS')
      if (archived && descendantIds(tree, current.id).some((id) => tree.get(id).status === 'ACTIVE')) {
        throw bookingError(409, 'RESOURCE_HAS_CHILDREN')
      }
      if (isPool(current) && next.quantity < current.quantity) {
        const claims = [...upcoming, ...await liveBlocks(tx, [current.id], now)]
        const over = upcoming.filter((row) => peakQuantity(claims, row.startAt, row.endAt) > next.quantity)
        await flagReservations(tx, over, 'POOL_REDUCED', now)
      }
      const updated = await tx.bookableResource.update({ where: { id: current.id }, data: patch })
      await audit(tx, viewer, scope, 'BOOKABLE_RESOURCE', current.id, 'UPDATED', patch)
      return updated
    })
  } catch (error) {
    throw codeTaken(error)
  }
}

export async function listBookableResources({ businessId, branchId }, { db = prisma, viewer } = {}) {
  const business = await access(db, viewer, businessId, BOOKING_READ_PERMISSION)
  const scope = await loadBranch(db, business, branchId)
  return db.bookableResource.findMany({ where: scope, orderBy: [{ kind: 'asc' }, { code: 'asc' }] })
}

/** Damage or closure. Returns the block and the reservations it flagged. */
export async function createResourceBlock(input, { db = prisma, viewer } = {}) {
  const data = zBlock.parse(input)
  const { resource, scope } = await loadResource(db, viewer, data.resourceId)
  const endAt = data.endAt ?? null
  if (endAt && +endAt <= +data.startAt) throw bookingError(422, 'INTERVAL_INVALID')
  if (data.quantity > resource.quantity) throw bookingError(422, 'BLOCK_OVER_QUANTITY')
  return inBookingTransaction(db, async (tx) => {
    const tree = await lockResources(tx, scope, [resource.id])
    const block = await tx.resourceBlock.create({
      data: {
        ...scopeData(scope), resourceId: resource.id, quantity: data.quantity, reason: data.reason,
        startAt: data.startAt, endAt, createdByPersonId: actor(viewer),
      },
    })
    const family = isPool(resource)
      ? [resource.id]
      : [resource.id, ...ancestorIds(tree, resource.id), ...descendantIds(tree, resource.id)]
    let hit = (await activeAllocations(tx, family, data.startAt))
      .filter((row) => overlaps(row.startAt, row.endAt, data.startAt, endAt))
    if (isPool(resource)) {
      const claims = [...await activeAllocations(tx, family, data.startAt), ...await liveBlocks(tx, family, data.startAt)]
      hit = hit.filter((row) => peakQuantity(claims, row.startAt, row.endAt) > tree.get(resource.id).quantity)
    }
    const affectedReservationIds = await flagReservations(tx, hit, data.reason)
    await audit(tx, viewer, scope, 'RESOURCE_BLOCK', block.id, 'CREATED', { resourceId: resource.id, reason: data.reason, affectedReservationIds })
    return { ...block, affectedReservationIds }
  })
}

/** "Fixed": the block stops at `now`. Flags stay until staff deal with them. */
export async function endResourceBlock(blockId, input, { db = prisma, viewer, now = new Date() } = {}) {
  const { version } = z.object({ version: z.number().int().positive() }).strict().parse(input)
  const block = await db.resourceBlock.findUnique({ where: { id: String(blockId) } })
  if (!block) throw bookingError(404, 'Block not found')
  const { scope } = await loadResource(db, viewer, block.resourceId)
  return inBookingTransaction(db, async (tx) => {
    await lockResources(tx, scope, [block.resourceId])
    const written = await tx.resourceBlock.updateMany({
      where: { id: block.id, version },
      data: { endAt: now > block.startAt ? now : block.startAt, version: { increment: 1 } },
    })
    if (written.count !== 1) throw bookingError(409, 'BLOCK_CHANGED')
    await audit(tx, viewer, scope, 'RESOURCE_BLOCK', block.id, 'ENDED', {})
    return tx.resourceBlock.findUnique({ where: { id: block.id } })
  })
}

/** Replace a Branch's whole set of opening windows. An empty list unrestricts it. */
export async function replaceServiceHours(input, { db = prisma, viewer } = {}) {
  const data = zServiceHours.parse(input)
  const business = await access(db, viewer, data.businessId)
  const scope = await loadBranch(db, business, data.branchId)
  return db.$transaction(async (tx) => {
    await tx.serviceHours.deleteMany({ where: scope })
    for (const row of data.rows) await tx.serviceHours.create({ data: { ...scope, ...row } })
    await audit(tx, viewer, scope, 'SERVICE_HOURS', scope.branchId, 'REPLACED', { rows: data.rows })
    return tx.serviceHours.findMany({ where: scope })
  })
}

export async function listServiceHours({ businessId, branchId }, { db = prisma, viewer } = {}) {
  const business = await access(db, viewer, businessId, BOOKING_READ_PERMISSION)
  const scope = await loadBranch(db, business, branchId)
  return db.serviceHours.findMany({ where: scope })
}

/** Blocks still in force or yet to start, for the setup screen. */
export async function listResourceBlocks({ businessId, branchId }, { db = prisma, viewer, now = new Date() } = {}) {
  const business = await access(db, viewer, businessId, BOOKING_READ_PERMISSION)
  const scope = await loadBranch(db, business, branchId)
  return db.resourceBlock.findMany({
    where: { ...scope, OR: [{ endAt: null }, { endAt: { gt: now } }] },
    orderBy: { startAt: 'asc' },
  })
}
