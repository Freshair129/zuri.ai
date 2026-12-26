import prisma from '@/lib/db'
import { recordAudit } from '@/modules/project-manager/application/audit'
import {
  PRODUCT_LOT_ENTITY,
  SERIAL_UNIT_ENTITY,
  STOCK_MOVEMENT_ENTITY,
  allocateFefo,
  movementDelta,
  movementRule,
  serialStatusAfter,
  stockSummaryRow,
  zCreateLot,
  zRecordMovement,
} from '../domain/inventory'
import { dedicationRule, shelfLifeIssueRule } from '../domain/inventory-wip'
import { toBaseQuantity } from '../domain/inventory-governance'
import { onHandAtLocation } from '../domain/warehouse-location'
import { loadBusiness } from './inventory-authority'
import { INT32_MAX } from '../domain/inventory-stocktake'

// @req FR-155 — the only writer of the stock ledger. A movement is appended,
//   never edited: RECEIPT adds, ISSUE removes, ADJUSTMENT corrects with its
//   own sign. An UNTRACKED product is refused by code — it has no ledger. A
//   LOT-tracked receipt names or creates its lot (and the lot's receivedQty
//   follows); a LOT-tracked issue that names a lot may not exceed that lot's
//   on-hand, and one that names no lot is consumed FEFO — first expiry, first
//   out — across OPEN lots, one ledger row per lot touched, with any units
//   that no lot holds (an adjustment without a lot) taken last. A
//   SERIAL-tracked movement names exactly one serial per unit, creating the
//   unit on receipt and moving it to ISSUED on issue, and an ISSUE of a serial
//   that is not IN_STOCK is refused. An ISSUE that would take on-hand below
//   zero is refused. On-hand is never stored: the summary recomputes it from
//   the ledger on every read. Every write is one transaction with one audit
//   row; manager authority throughout. `appendMovement` is the transaction-
//   scoped core so a recipe build (FR-156) can issue several components and
//   receive the output atomically.
//
// @req FR-174, FR-175 — since ADR-074 a movement may also carry where it came
//   from, where it went and what one unit cost landed, in satang. All of those
//   are optional and none changes an existing rule: a row that names no
//   location is exactly what every row written before ADR-074 is.
// @req FR-176 — an ISSUE of a customer-dedicated SKU for the wrong customer or
//   the wrong sales order is refused here, before a row is written (BR-028).
// @req FR-179 — an ISSUE never takes stock out of a lot past its product's
//   storage limit; FEFO skips such lots entirely, and an issue that could only
//   be satisfied from them is refused as `INVENTORY_LOT_STORAGE_EXPIRED`
//   rather than as a shortage, because the two need different fixes (BR-030).
// @req FR-204 — a movement that names a `unit` other than the product's base
//   unit is converted through the product's ACTIVE unit conversions before a
//   row is written, so the ledger only ever counts base units (BR-037); an
//   unknown unit is refused, and a serial-tracked product accepts none.
// @req FR-155 — a receipt that names a lot by code may carry `expiresAt`. A new
//   lot is created with it; an existing undated lot takes it (audited with the
//   previous value, `PRODUCT_LOT_EXPIRY_SET`); a lot dated another day refuses
//   the whole receipt (`PRODUCT_LOT_EXPIRY_CONFLICT`); the same UTC day is
//   accepted and the stored value kept.
// @req FR-201, FR-205 — the summary counts services apart from uncounted goods
//   and reports the phased-out SKUs; a phased-out SKU refuses a receipt
//   through `movementRule`.
// @req FR-174 — an issue that asks for `requireSourceStock` and names a source
//   (a transfer, a manual issue, de-kitting, work-order consumption) takes only
//   what that location holds: the quantity, each named serial and each lot
//   picked are bounded by its signed ledger sum, read under the same fence.
//   Unlocated and elsewhere-held units do not count; a lot also stays bounded by
//   its Business-wide on-hand, which an unlocated issue may have drawn down. An
//   issue that names no location is bounded Business-wide only. The other
//   internal callers do not ask for it yet.
// @req FR-183 — `unlocatedFallback` (a POS sale) takes from the named location
//   first and the rest from unlocated stock, one row for each, and is refused
//   only when the location's signed sum plus any positive unlocated stock is
//   short (a negative unlocated balance does not count against the location),
//   or the Business-wide on-hand (of the SKU, or of the lot) is. A lot is taken from the
//   location's lots (FEFO) before the unlocated ones, a serial from whichever of
//   the two holds it. Stock held at another location does not count.
// @spec BR-002 (lot numbers and serials are attributes, never keys); SEC-001; FR-072;
//   ADR-074 D1, D2, D3, D4, D7; BR-026, BR-027, BR-028, BR-030
// @tested tests/integration/fr155-inventory-stock.test.js,
//   tests/integration/fr174-warehouse-locations.test.js,
//   tests/integration/fr183-pos.test.js,
//   tests/integration/fr179-shelf-life-guard.test.js,
//   tests/integration/fr155-receipt-lot-expiry.test.js

const failure = (status, message) => Object.assign(new Error(message), { status })
const actor = (viewer) => viewer?.principal?.id ?? null

const PRODUCT_SELECT = { id: true, code: true, tenantId: true, businessId: true, name: true, unit: true, stockPolicy: true, trackingMode: true, safetyStock: true, status: true, itemKind: true, dedicatedCustomerId: true, dedicatedSalesOrderId: true, maintenanceIntervalDays: true, maxStorageDays: true, reorderPoint: true, reorderQty: true, leadTimeDays: true }
const LOT_SELECT = { id: true, code: true, tenantId: true, businessId: true, productId: true, factoryId: true, manufacturedAt: true, expiresAt: true, lastMaintainedAt: true, receivedQty: true, status: true, createdAt: true, updatedAt: true, version: true }
const SERIAL_SELECT = { id: true, serialNo: true, tenantId: true, businessId: true, productId: true, lotId: true, status: true, createdAt: true, updatedAt: true, version: true }
const MOVEMENT_SELECT = { id: true, tenantId: true, businessId: true, productId: true, lotId: true, serialUnitId: true, kind: true, quantity: true, reason: true, reference: true, actorId: true, occurredAt: true, createdAt: true, sourceLocationId: true, targetLocationId: true, costSatang: true, customerId: true, salesOrderId: true, workOrderId: true }

// @req FR-184 — every writer that reads the ledger obtains this lock-only
// per-Business fence before its first write-side ledger read. The revision is
// advanced after a successful append, so stocktake snapshots can detect a
// movement that happened after they were observed.
// @spec ADR-074 D1, D2; BR-008, BR-012, BR-026
// @tested tests/integration/fr184-inventory-stocktake.test.js
export async function acquireLedgerFence(tx, { tenantId, businessId } = {}) {
  return tx.inventoryLedgerFence.upsert({
    where: { tenantId_businessId: { tenantId, businessId } },
    create: { tenantId, businessId, mutationRevision: 0 },
    // An UPDATE is intentional even when the revision is unchanged: this is
    // the portable row lock for PostgreSQL and SQLite's writer reservation.
    update: { mutationRevision: { increment: 0 }, updatedAt: new Date() },
  })
}

export async function advanceLedgerFence(tx, { tenantId, businessId } = {}) {
  const result = await tx.inventoryLedgerFence.updateMany({
    where: { tenantId, businessId, mutationRevision: { lt: INT32_MAX } },
    data: { mutationRevision: { increment: 1 } },
  })
  if (result.count !== 1) throw failure(409, 'INVENTORY_LEDGER_FENCE_EXHAUSTED')
}

async function loadProductForWrite(tx, viewer, businessId, productId) {
  const business = await loadBusiness(tx, viewer, businessId, { write: true })
  const product = await tx.product.findUnique({ where: { id: productId }, select: PRODUCT_SELECT })
  if (!product || product.businessId !== business.id) throw failure(422, 'INVENTORY_PRODUCT_NOT_FOUND')
  return { business, product }
}

async function onHandOf(tx, productId) {
  const agg = await tx.stockMovement.aggregate({ where: { productId }, _sum: { quantity: true } })
  return agg._sum.quantity ?? 0
}

/** On-hand per lot of one product, from the ledger; lot-less rows sum under `null`. */
async function onHandByLot(tx, productId) {
  const groups = await tx.stockMovement.groupBy({ by: ['lotId'], where: { productId }, _sum: { quantity: true } })
  const map = new Map()
  for (const g of groups) map.set(g.lotId ?? null, g._sum.quantity ?? 0)
  return map
}

/**
 * The ledger rows of one product that `onHandAtLocation` needs for these
 * buckets; a `null` bucket is the unlocated stock.
 */
async function movementsIn(tx, productId, locationIds) {
  const OR = locationIds.flatMap((id) => (id === null
    ? [{ quantity: { gt: 0 }, targetLocationId: null }, { quantity: { lt: 0 }, sourceLocationId: null }]
    : [{ sourceLocationId: id }, { targetLocationId: id }]))
  return tx.stockMovement.findMany({
    where: { productId, OR },
    select: { quantity: true, lotId: true, serialUnitId: true, sourceLocationId: true, targetLocationId: true },
  })
}

const locationShortage = (locationId, details) =>
  Object.assign(failure(409, 'INVENTORY_LOCATION_INSUFFICIENT_STOCK'), { details: { locationId, ...details } })

// What these buckets hold between them. Unlocated stock (`null`) only adds: a
// negative unlocated balance never reduces what a location holds.
const heldIn = (rows, locationIds) => locationIds.reduce((sum, id) => {
  const held = onHandAtLocation(rows, id)
  return sum + (id === null ? Math.max(0, held) : held)
}, 0)

// ── Lot ─────────────────────────────────────────────────────────────────────

export async function createLot(input, { viewer, db = prisma } = {}) {
  const data = zCreateLot.parse(input)
  return db.$transaction(async (tx) => {
    const { business, product } = await loadProductForWrite(tx, viewer, data.businessId, data.productId)
    if (product.trackingMode === 'NONE' || product.stockPolicy !== 'TRACKED') throw failure(422, 'INVENTORY_LOT_NOT_TRACKED')
    if (data.factoryId) {
      const factory = await tx.factory.findUnique({ where: { id: data.factoryId }, select: { businessId: true } })
      if (!factory || factory.businessId !== business.id) throw failure(422, 'FACTORY_NOT_FOUND')
    }
    const taken = await tx.productLot.findUnique({ where: { productId_code: { productId: product.id, code: data.code } }, select: { id: true } })
    if (taken) throw failure(409, 'PRODUCT_LOT_CODE_TAKEN')
    const lot = await tx.productLot.create({
      data: { code: data.code, tenantId: business.tenantId, businessId: business.id, productId: product.id, factoryId: data.factoryId ?? null, manufacturedAt: data.manufacturedAt ?? null, expiresAt: data.expiresAt ?? null, status: data.status ?? 'OPEN' },
      select: LOT_SELECT,
    })
    await recordAudit(tx, { entityType: PRODUCT_LOT_ENTITY, entityId: lot.id, action: 'PRODUCT_LOT_CREATED', actorId: actor(viewer), payload: { businessId: business.id, productId: product.id, code: lot.code, factoryId: lot.factoryId, expiresAt: lot.expiresAt } })
    return lot
  })
}

/**
 * Set a lot's first expiry inside the caller's transaction, with a version CAS.
 * A receipt passes `refuseOtherDay`: a lot dated another day refuses instead of
 * keeping its date in silence.
 */
export async function setLotExpiryIfUnset(tx, { businessId, lotId, expiresAt, expectedVersion, refuseOtherDay = false } = {}, { viewer } = {}) {
  const business = await loadBusiness(tx, viewer, businessId, { write: true })
  const lot = await tx.productLot.findUnique({
    where: { id: lotId },
    select: { id: true, code: true, businessId: true, productId: true, manufacturedAt: true, expiresAt: true, version: true },
  })
  if (!lot || lot.businessId !== business.id) throw failure(422, 'PRODUCT_LOT_NOT_FOUND')
  if (lot.expiresAt) {
    if (refuseOtherDay && utcDay(lot.expiresAt) !== utcDay(expiresAt)) throw failure(409, 'PRODUCT_LOT_EXPIRY_CONFLICT')
    return { applied: false, reason: 'ALREADY_SET', version: lot.version }
  }
  if (lot.manufacturedAt && expiresAt <= lot.manufacturedAt) throw failure(422, 'PRODUCT_LOT_EXPIRY_BEFORE_MANUFACTURE')
  if (expectedVersion != null && expectedVersion !== lot.version) throw failure(409, 'PRODUCT_LOT_VERSION_CONFLICT')

  const written = await tx.productLot.updateMany({
    where: { id: lot.id, version: lot.version, expiresAt: null },
    data: { expiresAt, version: { increment: 1 } },
  })
  if (written.count !== 1) throw failure(409, 'PRODUCT_LOT_VERSION_CONFLICT')

  const version = lot.version + 1
  await recordAudit(tx, {
    entityType: PRODUCT_LOT_ENTITY, entityId: lot.id, action: 'PRODUCT_LOT_EXPIRY_SET', actorId: actor(viewer),
    payload: { businessId: business.id, lotCode: lot.code, productId: lot.productId, expiresAt, previous: null, version },
  })
  return { applied: true, version }
}

export async function listLots({ businessId, productId, viewer, db = prisma } = {}) {
  const business = await loadBusiness(db, viewer, businessId)
  const lots = await db.productLot.findMany({ where: { businessId: business.id, ...(productId ? { productId } : {}) }, orderBy: [{ createdAt: 'asc' }], select: LOT_SELECT })
  if (!lots.length) return lots
  const groups = await db.stockMovement.groupBy({ by: ['lotId'], where: { lotId: { in: lots.map((l) => l.id) } }, _sum: { quantity: true } })
  const onHand = new Map(groups.map((g) => [g.lotId, g._sum.quantity ?? 0]))
  return lots.map((lot) => ({ ...lot, onHand: onHand.get(lot.id) ?? 0 }))
}

export async function listSerialUnits({ businessId, productId, lotId, status, viewer, db = prisma } = {}) {
  const business = await loadBusiness(db, viewer, businessId)
  return db.serialUnit.findMany({
    where: { businessId: business.id, ...(productId ? { productId } : {}), ...(lotId ? { lotId } : {}), ...(status ? { status } : {}) },
    orderBy: [{ serialNo: 'asc' }], select: SERIAL_SELECT,
  })
}

// ── Movement ────────────────────────────────────────────────────────────────

const utcDay = (date) => date.toISOString().slice(0, 10)

async function resolveLot(tx, business, product, data, { viewer } = {}) {
  if (data.lotId) {
    const lot = await tx.productLot.findUnique({ where: { id: data.lotId }, select: LOT_SELECT })
    if (!lot || lot.productId !== product.id) throw failure(422, 'PRODUCT_LOT_NOT_FOUND')
    if (lot.status === 'CLOSED' && data.kind === 'RECEIPT') throw failure(409, 'PRODUCT_LOT_CLOSED')
    return lot
  }
  if (data.lotCode) {
    const existing = await tx.productLot.findUnique({ where: { productId_code: { productId: product.id, code: data.lotCode } }, select: LOT_SELECT })
    if (existing) {
      if (existing.status === 'CLOSED' && data.kind === 'RECEIPT') throw failure(409, 'PRODUCT_LOT_CLOSED')
      if (data.expiresAt) {
        if (!existing.expiresAt) await setLotExpiryIfUnset(tx, { businessId: business.id, lotId: existing.id, expiresAt: data.expiresAt, expectedVersion: existing.version }, { viewer })
        else if (utcDay(existing.expiresAt) !== utcDay(data.expiresAt)) throw failure(409, 'PRODUCT_LOT_EXPIRY_CONFLICT')
      }
      return existing
    }
    if (data.kind !== 'RECEIPT') throw failure(422, 'PRODUCT_LOT_NOT_FOUND')
    return tx.productLot.create({ data: { code: data.lotCode, tenantId: business.tenantId, businessId: business.id, productId: product.id, expiresAt: data.expiresAt ?? null }, select: LOT_SELECT })
  }
  return null
}

/**
 * The transaction-scoped core: append one movement (several rows for a
 * serial product or a FEFO issue) inside the caller's transaction. `data` is
 * an already-parsed `zRecordMovement` value.
 */
export async function appendMovement(tx, input, { viewer, requireSourceStock = false, unlocatedFallback = false } = {}) {
  // Authorization is a read and must precede the fence. After it succeeds,
  // acquiring the fence is the first write-side statement in this writer;
  // reading Product or on-hand before it would let a stocktake observe a
  // moving ledger. Provider-specific concurrency is proven by the real DB
  // tests rather than by this ordering comment.
  const business = await loadBusiness(tx, viewer, input.businessId, { write: true })
  await acquireLedgerFence(tx, { tenantId: business.tenantId, businessId: business.id })
  const product = await tx.product.findUnique({ where: { id: input.productId }, select: PRODUCT_SELECT })
  if (!product || product.businessId !== business.id) throw failure(422, 'INVENTORY_PRODUCT_NOT_FOUND')
  // @req FR-204 — the caller's unit becomes base units here, before any rule
  //   reads the quantity; the row and every calculation below see base units.
  let data = input
  let unitConversion = null
  if (input.unit && input.unit !== product.unit) {
    const conversions = await tx.productUnitConversion.findMany({ where: { productId: product.id, status: 'ACTIVE' }, select: { unit: true, factor: true, status: true } })
    const converted = toBaseQuantity(product, input.quantity, input.unit, conversions)
    if (!converted.ok) throw Object.assign(failure(422, converted.code), { details: { unit: input.unit, baseUnit: product.unit } })
    data = { ...input, quantity: converted.quantity, unit: undefined }
    unitConversion = { unit: converted.unit, factor: converted.factor, quantityInUnit: Math.trunc(input.quantity) }
  } else if (input.unit) {
    data = { ...input, unit: undefined }
  }
  const rule = movementRule(product, data)
  if (!rule.ok) throw failure(rule.code === 'INVENTORY_PRODUCT_ARCHIVED' || rule.code === 'INVENTORY_PRODUCT_PHASED_OUT' ? 409 : 422, rule.code)

  const delta = movementDelta(data.kind, data.quantity)
  const before = await onHandOf(tx, product.id)
  if (before + delta < 0) throw failure(409, 'INVENTORY_INSUFFICIENT_STOCK')

  // The buckets a bounded issue may take from, in the order it takes them.
  const boundedBySource = (requireSourceStock || unlocatedFallback) && data.kind === 'ISSUE' && Boolean(data.sourceLocationId)
  const sources = boundedBySource ? [data.sourceLocationId, ...(unlocatedFallback ? [null] : [])] : null
  const sourceRows = sources ? await movementsIn(tx, product.id, sources) : null
  const sourceShortage = () => locationShortage(data.sourceLocationId, {
    onHand: onHandAtLocation(sourceRows, data.sourceLocationId),
    ...(unlocatedFallback ? { unlocated: onHandAtLocation(sourceRows, null) } : {}),
    requested: Math.abs(delta),
  })
  if (sources && heldIn(sourceRows, sources) < Math.abs(delta)) throw sourceShortage()

  const lot = await resolveLot(tx, business, product, data, { viewer })
  const occurredAt = data.occurredAt ?? new Date()

  // @req FR-176 — a customer-dedicated SKU (BR-028) leaves stock only for the
  //   customer and the order it was branded for. An issue that names neither
  //   is a write-off or a correction and is allowed; one that names the wrong
  //   party is refused here, before a single row is written.
  if (data.kind === 'ISSUE') {
    const dedication = dedicationRule(product, { customerId: data.customerId ?? null, salesOrderId: data.salesOrderId ?? null })
    if (!dedication.ok) throw failure(409, dedication.code)
  }
  // @req FR-179 — an issue never takes stock out of a lot that has been in
  //   storage past its product's limit (BR-030). FEFO below additionally skips
  //   such lots when no lot is named, so a pick refuses rather than dispatches
  //   a dead battery.
  if (data.kind === 'ISSUE' && lot) {
    const shelfLife = shelfLifeIssueRule(product, lot, occurredAt)
    if (!shelfLife.ok) throw Object.assign(failure(409, shelfLife.code), { details: { lotId: lot.id, lotCode: lot.code, ageDays: shelfLife.ageDays, maxStorageDays: product.maxStorageDays } })
  }

  const base = {
    tenantId: business.tenantId, businessId: business.id, productId: product.id, lotId: lot?.id ?? null, kind: data.kind,
    reason: data.reason ?? null, reference: data.reference ?? null, actorId: actor(viewer), occurredAt,
    // @req FR-174, FR-175 — a movement carries where it moved and what a unit
    //   cost. An ISSUE leaves its source; a RECEIPT arrives at its target; a
    //   transfer is the pair (BR-026).
    sourceLocationId: data.sourceLocationId ?? null,
    targetLocationId: data.targetLocationId ?? null,
    costSatang: data.costSatang ?? null,
    customerId: data.customerId ?? null,
    salesOrderId: data.salesOrderId ?? null,
    workOrderId: data.workOrderId ?? null,
  }
  const rows = []
  const allocations = []

  if (product.trackingMode === 'SERIAL') {
    const nextStatus = serialStatusAfter(data.kind)
    for (const serialNo of data.serialNos) {
      let from = base.sourceLocationId
      let unit = await tx.serialUnit.findUnique({ where: { productId_serialNo: { productId: product.id, serialNo } }, select: SERIAL_SELECT })
      if (data.kind === 'RECEIPT') {
        if (unit && unit.status === 'IN_STOCK') throw failure(409, 'INVENTORY_SERIAL_ALREADY_IN_STOCK')
        unit = unit
          ? await tx.serialUnit.update({ where: { id: unit.id }, data: { status: nextStatus, lotId: lot?.id ?? unit.lotId, version: { increment: 1 } }, select: SERIAL_SELECT })
          : await tx.serialUnit.create({ data: { serialNo, tenantId: business.tenantId, businessId: business.id, productId: product.id, lotId: lot?.id ?? null, status: nextStatus }, select: SERIAL_SELECT })
      } else {
        if (!unit || unit.status !== 'IN_STOCK') throw failure(409, 'INVENTORY_SERIAL_NOT_IN_STOCK')
        if (sources) {
          const unitRows = sourceRows.filter((r) => r.serialUnitId === unit.id)
          from = sources.find((id) => onHandAtLocation(unitRows, id) >= 1)
          if (from === undefined) throw sourceShortage()
        }
        unit = await tx.serialUnit.update({ where: { id: unit.id }, data: { status: nextStatus, version: { increment: 1 } }, select: SERIAL_SELECT })
      }
      const row = await tx.stockMovement.create({ data: { ...base, sourceLocationId: from, lotId: unit.lotId ?? base.lotId, serialUnitId: unit.id, quantity: movementDelta(data.kind, 1) }, select: MOVEMENT_SELECT })
      await recordAudit(tx, { entityType: SERIAL_UNIT_ENTITY, entityId: unit.id, action: data.kind === 'RECEIPT' ? 'SERIAL_UNIT_RECEIVED' : 'SERIAL_UNIT_ISSUED', actorId: actor(viewer), payload: { businessId: business.id, productId: product.id, serialNo, status: unit.status, movementId: row.id } })
      rows.push(row)
    }
  } else if (product.trackingMode === 'LOT' && data.kind === 'ISSUE') {
    const byLot = await onHandByLot(tx, product.id)
    // A bounded issue walks its buckets in order; an unbounded one has a single
    // pass over the whole ledger (`undefined`).
    const tiers = sources ?? [undefined]
    const taken = new Map()
    const lotRows = (lotId) => sourceRows.filter((r) => r.lotId === lotId)
    // What this issue may take from a lot: its on-hand, and when bounded no more
    // than the named buckets hold of it between them.
    const available = (lotId) => {
      const total = byLot.get(lotId) ?? 0
      return sources ? Math.min(total, heldIn(lotRows(lotId), sources)) : total
    }
    const offer = (lotId, tier) => {
      const left = available(lotId) - (taken.get(lotId) ?? 0)
      return Math.max(0, tier === undefined ? left : Math.min(left, onHandAtLocation(lotRows(lotId), tier)))
    }
    const picks = []
    const take = (lotId, qty, tier) => {
      if (qty <= 0) return
      taken.set(lotId, (taken.get(lotId) ?? 0) + qty)
      picks.push({ lotId, qty, tier })
    }
    let remaining = Math.abs(delta)
    if (lot) {
      // An issue that names its lot may not take more than that lot holds.
      if ((byLot.get(lot.id) ?? 0) < remaining) throw failure(409, 'INVENTORY_LOT_INSUFFICIENT_STOCK')
      if (available(lot.id) < remaining) throw sourceShortage()
      for (const tier of tiers) {
        const qty = Math.min(remaining, offer(lot.id, tier))
        take(lot.id, qty, tier)
        remaining -= qty
      }
    } else {
      // FEFO across open lots; whatever no lot holds (an adjustment without a lot) goes last.
      const lots = await tx.productLot.findMany({ where: { productId: product.id, status: 'OPEN' }, select: { id: true, code: true, expiresAt: true, manufacturedAt: true, lastMaintainedAt: true, createdAt: true, status: true } })
      // @req FR-179 — a lot past its storage limit is not a candidate. FEFO
      //   still orders by expiry among the rest; this only removes the ones no
      //   pick may take (BR-030).
      const issuable = lots.filter((l) => shelfLifeIssueRule(product, l, occurredAt).ok)
      for (const tier of tiers) {
        if (!remaining) break
        const { allocations: picked, remainder } = allocateFefo(issuable.map((l) => ({ ...l, onHand: offer(l.id, tier) })), remaining)
        for (const pick of picked) take(pick.lotId, pick.qty, tier)
        const loose = Math.min(remainder, offer(null, tier))
        take(null, loose, tier)
        remaining = remainder - loose
      }
    }
    if (remaining > 0) {
      // Distinguish "there is not enough" from "there is enough, but the only
      // lots holding it may not leave the shelf" — the second is a
      // maintenance job, not a purchase order.
      const lots = await tx.productLot.findMany({ where: { productId: product.id, status: 'OPEN' }, select: { id: true, code: true, expiresAt: true, manufacturedAt: true, lastMaintainedAt: true, createdAt: true, status: true } })
      const blocked = lots.filter((l) => !shelfLifeIssueRule(product, l, occurredAt).ok && available(l.id) > 0)
      if (blocked.length) {
        throw Object.assign(failure(409, 'INVENTORY_LOT_STORAGE_EXPIRED'), {
          details: { blockedLots: blocked.map((l) => ({ lotId: l.id, lotCode: l.code, onHand: available(l.id) })), maxStorageDays: product.maxStorageDays },
        })
      }
      throw sources ? sourceShortage() : failure(409, 'INVENTORY_INSUFFICIENT_STOCK')
    }
    for (const { lotId, qty, tier } of picks) {
      const sourceLocationId = tier === undefined ? base.sourceLocationId : tier
      rows.push(await tx.stockMovement.create({ data: { ...base, sourceLocationId, lotId, quantity: -qty }, select: MOVEMENT_SELECT }))
      allocations.push({ lotId, qty, ...(unlocatedFallback ? { sourceLocationId } : {}) })
    }
  } else if (sources) {
    // Location first; what it lacks comes from the next bucket.
    let remaining = Math.abs(delta)
    for (const tier of sources) {
      const qty = Math.min(remaining, Math.max(0, onHandAtLocation(sourceRows, tier)))
      if (!qty) continue
      rows.push(await tx.stockMovement.create({ data: { ...base, sourceLocationId: tier, quantity: -qty }, select: MOVEMENT_SELECT }))
      remaining -= qty
    }
  } else {
    rows.push(await tx.stockMovement.create({ data: { ...base, quantity: delta }, select: MOVEMENT_SELECT }))
  }

  if (lot && data.kind === 'RECEIPT') {
    await tx.productLot.update({ where: { id: lot.id }, data: { receivedQty: { increment: Math.abs(delta) }, version: { increment: 1 } } })
  }
  const after = before + delta
  await recordAudit(tx, {
    entityType: STOCK_MOVEMENT_ENTITY, entityId: rows[0].id, action: `STOCK_${data.kind}_RECORDED`, actorId: actor(viewer),
    payload: {
      businessId: business.id, productId: product.id, code: product.code, kind: data.kind, quantity: delta, lotId: lot?.id ?? null,
      allocations: allocations.length ? allocations : undefined, serials: data.serialNos?.length ?? 0,
      onHandBefore: before, onHandAfter: after, reference: data.reference ?? null,
      sourceLocationId: base.sourceLocationId, targetLocationId: base.targetLocationId, costSatang: base.costSatang,
      ...(unlocatedFallback && sources ? { unlocatedQuantity: -rows.filter((r) => r.sourceLocationId === null).reduce((sum, r) => sum + r.quantity, 0) } : {}),
      customerId: base.customerId, salesOrderId: base.salesOrderId, workOrderId: base.workOrderId,
      ...(unitConversion ? { unitConversion } : {}),
      ...(data.expiresAt ? { expiresAt: data.expiresAt } : {}),
    },
  })
  await advanceLedgerFence(tx, { tenantId: business.tenantId, businessId: business.id })
  return { productId: product.id, kind: data.kind, quantity: delta, onHandBefore: before, onHandAfter: after, lotId: lot?.id ?? null, allocations, movements: rows, costSatang: base.costSatang, unitConversion }
}

/** Append one movement in its own transaction. */
export async function recordMovement(input, { viewer, db = prisma } = {}) {
  const data = zRecordMovement.parse(input)
  if (data.reason === 'GOODS_RECEIPT') throw failure(422, 'INVENTORY_RECEIPT_REASON_RESERVED')
  return db.$transaction((tx) => appendMovement(tx, data, { viewer, requireSourceStock: true }))
}

export async function listMovements({ businessId, productId, limit = 200, viewer, db = prisma } = {}) {
  const business = await loadBusiness(db, viewer, businessId)
  const take = Math.min(Math.max(1, Number(limit) || 200), 500)
  return db.stockMovement.findMany({ where: { businessId: business.id, ...(productId ? { productId } : {}) }, orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }], take, select: MOVEMENT_SELECT })
}

/** Every product of the Business with its recomputed on-hand; uncounted products carry null, never zero. */
export async function stockSummary({ businessId, includeArchived = false, viewer, db = prisma } = {}) {
  const business = await loadBusiness(db, viewer, businessId)
  const products = await db.product.findMany({
    where: { businessId: business.id, ...(includeArchived ? {} : { status: { not: 'ARCHIVED' } }) },
    orderBy: [{ code: 'asc' }],
    select: { ...PRODUCT_SELECT, movements: { select: { quantity: true } } },
  })
  const rows = products.map(({ movements, ...product }) => stockSummaryRow(product, movements))
  return {
    businessId: business.id,
    products: rows,
    counts: {
      products: rows.length,
      tracked: rows.filter((r) => r.stockPolicy === 'TRACKED').length,
      // @req FR-201 — an uncounted good and a service are different classes
      //   (ADR-083 D1); a reader that wants "everything without a ledger" adds
      //   the two, and a reader that wants "goods we do not count" no longer
      //   gets the services folded in.
      untracked: rows.filter((r) => r.stockPolicy === 'UNTRACKED').length,
      services: rows.filter((r) => r.stockPolicy === 'SERVICE').length,
      phaseOut: rows.filter((r) => r.status === 'PHASE_OUT').length,
      belowSafetyStock: rows.filter((r) => r.belowSafetyStock).length,
      belowReorderPoint: rows.filter((r) => r.belowReorderPoint).length,
    },
  }
}
