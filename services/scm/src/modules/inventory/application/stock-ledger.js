// @req FR-155, FR-165 — the public movement command reserves GOODS_RECEIPT for Procurement's receipt writer.
// @spec ADR-074 D3 — callers cannot bypass recorded receipt cost provenance through Inventory.
// @tested test/component/inventory-stock.test.js, test/component/inventory-source-stock.test.js
import { PRODUCT_LOT_ENTITY, allocateFefo, movementDelta, movementRule, serialStatusAfter, stockSummaryRow, zCreateLot, zRecordMovement } from '../../../kernel/inventory/inventory.js'
import { dedicationRule, shelfLifeIssueRule } from '../../../kernel/inventory/inventory-wip.js'
import { toBaseQuantity } from '../../../kernel/inventory/inventory-governance.js'
import { onHandAtLocation } from '../../../kernel/inventory/warehouse-location.js'
import { STOCK_MOVEMENT_ENTITY, SERIAL_UNIT_ENTITY } from '../domain/entities.js'
import { inventoryAuthority } from '../../../infrastructure/delegation.js'
import { enqueueOutbox, recordAudit } from '../../../infrastructure/evidence.js'
import * as catalogRepo from '../adapters/catalog-repo.js'
import * as repo from '../adapters/inventory-repo.js'

// The Inventory core writer inside SCM — port of apps/server
// inventory-stock-service.appendMovement for RECEIPT, ISSUE and ADJUSTMENT, with the same
// order of checks: authority (read) → fence (first write-side statement) →
// product → unit conversion to base units (FR-204, ACTIVE conversions) →
// movementRule (kernel, shared with legacy) → on-hand → lot →
// dedication (ISSUE) → shelf life (ISSUE of a named lot) → rows (serials; FEFO
// across OPEN, non-expired lots for a LOT issue without a lot, one row per lot,
// lot-less remainder last) → lot receivedQty (RECEIPT) → audit → fence advance.
// Append-only: the store's triggers refuse UPDATE/DELETE of StockMovement.
//
// An ADJUSTMENT corrects with its own sign (a serial SKU refuses one, by kernel
// rule); a serial ISSUE names one IN_STOCK unit per quantity and moves it to
// ISSUED. Both joined in the stocktake tranche (D-3 retired).
//
// @req FR-174 — an issue that asks for `requireSourceStock` and names a source
// (a transfer, a manual issue, de-kitting, work-order consumption) takes only
// what that location holds: the quantity, each named serial and each lot picked
// are bounded by its signed ledger sum, read under the same fence. A lot also
// stays bounded by its Business-wide on-hand. An issue that names no location is
// bounded Business-wide only. A POS sale and the other internal callers do not
// ask for it (as in apps/server).

const failure = (status, code, details) => Object.assign(new Error(code), { status, code, retryable: false, ...(details ? { details } : {}) })

/**
 * Append one movement (several rows for a serial receipt or a FEFO issue)
 * inside the caller's unit of work. `input` has the legacy appendMovement shape.
 */
export function appendMovement(sql, scope, input, { now, requireSourceStock = false }) {
  const business = inventoryAuthority.require(scope, input.businessId, { write: true })
  repo.acquireFence(sql, { tenantId: business.tenantId, businessId: business.id, now })
  if (!['RECEIPT', 'ISSUE', 'ADJUSTMENT'].includes(input.kind)) throw failure(422, 'INVENTORY_MOVEMENT_KIND_INVALID', { kind: input.kind })
  const product = repo.productById(sql, input.productId)
  if (!product || product.businessId !== business.id || product.tenantId !== business.tenantId) throw failure(422, 'INVENTORY_PRODUCT_NOT_FOUND')
  // @req FR-204 — the caller's unit becomes base units here, before any rule.
  let data = { ...input, unit: undefined }
  let unitConversion = null
  if (input.unit && input.unit !== product.unit) {
    const converted = toBaseQuantity(product, input.quantity, input.unit, repo.activeConversionsOf(sql, product.id))
    if (!converted.ok) throw failure(422, converted.code, { unit: input.unit, baseUnit: product.unit })
    data = { ...input, quantity: converted.quantity, unit: undefined }
    unitConversion = { unit: converted.unit, factor: converted.factor, quantityInUnit: Math.trunc(input.quantity) }
  }
  const rule = movementRule(product, data)
  if (!rule.ok) throw failure(rule.code === 'INVENTORY_PRODUCT_ARCHIVED' || rule.code === 'INVENTORY_PRODUCT_PHASED_OUT' ? 409 : 422, rule.code)

  const delta = movementDelta(data.kind, data.quantity)
  const before = repo.onHandOf(sql, product.id)
  if (before + delta < 0) throw failure(409, 'INVENTORY_INSUFFICIENT_STOCK')
  if (!Number.isSafeInteger(before + delta) || before + delta > 2_147_483_647) throw failure(409, 'INVENTORY_QUANTITY_OVERFLOW')

  const boundedBySource = requireSourceStock && data.kind === 'ISSUE' && Boolean(data.sourceLocationId)
  const sourceRows = boundedBySource ? repo.movementsAt(sql, product.id, data.sourceLocationId) : null
  const heldAtSource = sourceRows ? onHandAtLocation(sourceRows, data.sourceLocationId) : null
  const sourceShortage = () => failure(409, 'INVENTORY_LOCATION_INSUFFICIENT_STOCK', { locationId: data.sourceLocationId, onHand: heldAtSource, requested: Math.abs(delta) })
  if (sourceRows && heldAtSource < Math.abs(delta)) throw sourceShortage()

  let lot = null
  if (data.lotId) {
    lot = repo.lotById(sql, data.lotId)
    if (!lot || lot.productId !== product.id) throw failure(422, 'PRODUCT_LOT_NOT_FOUND')
    if (lot.status === 'CLOSED' && data.kind === 'RECEIPT') throw failure(409, 'PRODUCT_LOT_CLOSED')
  } else if (data.lotCode) {
    lot = repo.lotByCode(sql, product.id, data.lotCode)
    if (lot?.status === 'CLOSED' && data.kind === 'RECEIPT') throw failure(409, 'PRODUCT_LOT_CLOSED')
    if (!lot && data.kind !== 'RECEIPT') throw failure(422, 'PRODUCT_LOT_NOT_FOUND')
    // @req FR-155 — a receipt's expiry: stored on a new lot, filled on an undated one, refused when it names another UTC day.
    const expiresAt = data.expiresAt ? iso(data.expiresAt) : null
    if (lot && expiresAt) {
      if (!lot.expiresAt) setLotExpiryIfUnset(sql, scope, { businessId: business.id, lotId: lot.id, expiresAt, expectedVersion: Number(lot.version) }, { now, requestId: data.requestId })
      else if (lot.expiresAt.slice(0, 10) !== expiresAt.slice(0, 10)) throw failure(409, 'PRODUCT_LOT_EXPIRY_CONFLICT')
    }
    const fresh = { code: data.lotCode, tenantId: business.tenantId, businessId: business.id, productId: product.id, now }
    lot ??= expiresAt ? repo.insertLot(sql, { ...fresh, expiresAt }) : repo.createLot(sql, fresh)
  }
  const occurredAt = data.occurredAt ?? now
  const occurredDate = new Date(occurredAt)
  if (data.kind === 'ISSUE') {
    const dedication = dedicationRule(product, { customerId: data.customerId ?? null, salesOrderId: data.salesOrderId ?? null })
    if (!dedication.ok) throw failure(409, dedication.code)
    if (lot) {
      const shelfLife = shelfLifeIssueRule(product, lot, occurredDate)
      if (!shelfLife.ok) throw failure(409, shelfLife.code, { lotId: lot.id, lotCode: lot.code, ageDays: shelfLife.ageDays, maxStorageDays: product.maxStorageDays })
    }
  }
  const base = {
    tenantId: business.tenantId, businessId: business.id, productId: product.id, lotId: lot?.id ?? null, kind: data.kind,
    reason: data.reason ?? null, reference: data.reference ?? null, actorId: scope.actorId, occurredAt, createdAt: now,
    sourceLocationId: data.sourceLocationId ?? null, targetLocationId: data.targetLocationId ?? null,
    costSatang: data.costSatang ?? null, customerId: data.customerId ?? null, salesOrderId: data.salesOrderId ?? null, workOrderId: data.workOrderId ?? null,
  }
  const rows = []
  const allocations = []
  if (product.trackingMode === 'SERIAL' && data.kind === 'ISSUE') {
    for (const serialNo of data.serialNos) {
      const unit = repo.serialByNo(sql, product.id, serialNo)
      if (!unit || unit.status !== 'IN_STOCK') throw failure(409, 'INVENTORY_SERIAL_NOT_IN_STOCK')
      if (sourceRows && onHandAtLocation(sourceRows.filter((r) => r.serialUnitId === unit.id), data.sourceLocationId) < 1) throw sourceShortage()
      const issued = repo.issueSerial(sql, unit, now)
      const row = repo.insertMovement(sql, { ...base, lotId: issued.lotId ?? base.lotId, serialUnitId: issued.id, quantity: movementDelta('ISSUE', 1) })
      recordAudit(sql, { entityType: SERIAL_UNIT_ENTITY, entityId: issued.id, action: 'SERIAL_UNIT_ISSUED', actorId: scope.actorId, tenantId: business.tenantId, businessId: business.id, requestId: data.requestId, now, payload: { businessId: business.id, productId: product.id, serialNo, status: issued.status, movementId: row.id } })
      rows.push(row)
    }
  } else if (product.trackingMode === 'SERIAL') {
    for (const serialNo of data.serialNos) {
      const existing = repo.serialByNo(sql, product.id, serialNo)
      if (existing && existing.status === serialStatusAfter('RECEIPT')) throw failure(409, 'INVENTORY_SERIAL_ALREADY_IN_STOCK')
      const unit = repo.receiveSerial(sql, { existing, serialNo, tenantId: business.tenantId, businessId: business.id, productId: product.id, lotId: lot?.id ?? null, now })
      const row = repo.insertMovement(sql, { ...base, lotId: unit.lotId ?? base.lotId, serialUnitId: unit.id, quantity: movementDelta(data.kind, 1) })
      recordAudit(sql, { entityType: SERIAL_UNIT_ENTITY, entityId: unit.id, action: 'SERIAL_UNIT_RECEIVED', actorId: scope.actorId, tenantId: business.tenantId, businessId: business.id, requestId: data.requestId, now, payload: { businessId: business.id, productId: product.id, serialNo, status: unit.status, movementId: row.id } })
      rows.push(row)
    }
  } else if (product.trackingMode === 'LOT' && data.kind === 'ISSUE') {
    const byLot = repo.onHandByLot(sql, product.id)
    // What this issue may take from a lot: its on-hand, and when bounded by its source no more than that location holds of it.
    const available = (lotId) => {
      const total = byLot.get(lotId) ?? 0
      return sourceRows ? Math.min(total, onHandAtLocation(sourceRows.filter((r) => r.lotId === lotId), data.sourceLocationId)) : total
    }
    if (lot) {
      if ((byLot.get(lot.id) ?? 0) < Math.abs(delta)) throw failure(409, 'INVENTORY_LOT_INSUFFICIENT_STOCK')
      if (available(lot.id) < Math.abs(delta)) throw sourceShortage()
      rows.push(repo.insertMovement(sql, { ...base, quantity: delta }))
      allocations.push({ lotId: lot.id, qty: Math.abs(delta) })
    } else {
      const lots = repo.openLotsOf(sql, product.id)
      const issuable = lots.filter((l) => shelfLifeIssueRule(product, l, occurredDate).ok)
      const { allocations: picked, remainder } = allocateFefo(issuable.map((l) => ({ ...l, onHand: available(l.id) })), Math.abs(delta))
      if (remainder > Math.max(0, available(null))) {
        const blocked = lots.filter((l) => !shelfLifeIssueRule(product, l, occurredDate).ok && available(l.id) > 0)
        if (blocked.length) throw failure(409, 'INVENTORY_LOT_STORAGE_EXPIRED', { blockedLots: blocked.map((l) => ({ lotId: l.id, lotCode: l.code, onHand: available(l.id) })), maxStorageDays: product.maxStorageDays })
        throw sourceRows ? sourceShortage() : failure(409, 'INVENTORY_INSUFFICIENT_STOCK')
      }
      for (const pick of picked) { rows.push(repo.insertMovement(sql, { ...base, lotId: pick.lotId, quantity: -pick.qty })); allocations.push(pick) }
      if (remainder > 0) { rows.push(repo.insertMovement(sql, { ...base, lotId: null, quantity: -remainder })); allocations.push({ lotId: null, qty: remainder }) }
    }
  } else {
    rows.push(repo.insertMovement(sql, { ...base, quantity: delta }))
  }
  if (lot && data.kind === 'RECEIPT') repo.addLotReceivedQty(sql, lot.id, Math.abs(delta), now)
  const after = before + delta
  recordAudit(sql, {
    entityType: STOCK_MOVEMENT_ENTITY, entityId: rows[0].id, action: `STOCK_${data.kind}_RECORDED`, actorId: scope.actorId,
    tenantId: business.tenantId, businessId: business.id, requestId: data.requestId, now,
    payload: { businessId: business.id, productId: product.id, code: product.code, kind: data.kind, quantity: delta, lotId: lot?.id ?? null, allocations: allocations.length ? allocations : undefined, serials: data.serialNos?.length ?? 0, onHandBefore: before, onHandAfter: after, reference: data.reference ?? null, sourceLocationId: base.sourceLocationId, targetLocationId: base.targetLocationId, costSatang: base.costSatang, customerId: base.customerId, salesOrderId: base.salesOrderId, workOrderId: base.workOrderId, ...(unitConversion ? { unitConversion } : {}), ...(data.expiresAt ? { expiresAt: iso(data.expiresAt) } : {}) },
  })
  if (repo.advanceFence(sql, { tenantId: business.tenantId, businessId: business.id }) !== 1) throw failure(409, 'INVENTORY_LEDGER_FENCE_EXHAUSTED')
  return { productId: product.id, kind: data.kind, quantity: delta, onHandBefore: before, onHandAfter: after, lotId: lot?.id ?? null, allocations, movements: rows, costSatang: base.costSatang, unitConversion }
}

/**
 * An ACTIVE, physical location of this Business — the source of a POS issue.
 * `business` is the {id, tenantId} the CALLER already authorized (legacy POS
 * checks the location under Commerce authority; the Inventory write authority is
 * asked for by appendMovement only when a counted line is issued).
 */
export function requireIssuableLocation(sql, business, locationId) {
  const location = repo.locationById(sql, locationId)
  if (!location || location.tenantId !== business.tenantId || location.businessId !== business.id || location.status !== 'ACTIVE' || location.isVirtual) throw Object.assign(new Error('WAREHOUSE_LOCATION_NOT_FOUND'), { status: 422, code: 'WAREHOUSE_LOCATION_NOT_FOUND', retryable: false })
  return { id: location.id, code: location.code, name: location.name }
}

/** Inventory-owned one-time expiry write with a version CAS and audit, offered to Procurement. */
export function setLotExpiryIfUnset(sql, scope, { businessId, lotId, expiresAt, expectedVersion }, { now, requestId }) {
  const business = inventoryAuthority.require(scope, businessId, { write: true })
  const lot = repo.lotById(sql, lotId)
  if (!lot || lot.businessId !== business.id) throw failure(422, 'PRODUCT_LOT_NOT_FOUND')
  if (lot.expiresAt) return { applied: false, reason: 'ALREADY_SET', version: Number(lot.version) }
  if (lot.manufacturedAt && Date.parse(expiresAt) <= Date.parse(lot.manufacturedAt)) throw failure(422, 'PRODUCT_LOT_EXPIRY_BEFORE_MANUFACTURE')
  if (expectedVersion != null && expectedVersion !== Number(lot.version)) throw failure(409, 'PRODUCT_LOT_VERSION_CONFLICT')

  const versionBefore = Number(lot.version)
  const written = repo.setLotExpiryIfUnset(sql, lotId, expiresAt, versionBefore, now)
  if (written !== 1) throw failure(409, 'PRODUCT_LOT_VERSION_CONFLICT')

  const version = versionBefore + 1
  recordAudit(sql, {
    entityType: PRODUCT_LOT_ENTITY, entityId: lot.id, action: 'PRODUCT_LOT_EXPIRY_SET', actorId: scope.actorId,
    tenantId: business.tenantId, businessId: business.id, requestId, now,
    payload: { businessId: business.id, lotCode: lot.code, productId: lot.productId, expiresAt, previous: null, version },
  })
  return { applied: true, version }
}

/** Every product of the Business with on-hand recomputed from the ledger; uncounted → null, never 0. */
export function stockSummary(sql, scope, { businessId, includeArchived = false }) {
  const business = inventoryAuthority.require(scope, businessId)
  const onHand = repo.onHandByProduct(sql, business.id)
  const products = catalogRepo.productsOf(sql, business.id, { includeArchived }).filter((p) => p.tenantId === business.tenantId)
  const rows = products.map((p) => stockSummaryRow(p, [{ quantity: Number(onHand.get(p.id) ?? 0) }]))
  return {
    businessId: business.id,
    products: rows,
    counts: {
      products: rows.length,
      tracked: rows.filter((r) => r.stockPolicy === 'TRACKED').length,
      untracked: rows.filter((r) => r.stockPolicy === 'UNTRACKED').length,
      services: rows.filter((r) => r.stockPolicy === 'SERVICE').length,
      phaseOut: rows.filter((r) => r.status === 'PHASE_OUT').length,
      belowSafetyStock: rows.filter((r) => r.belowSafetyStock).length,
      belowReorderPoint: rows.filter((r) => r.belowReorderPoint).length,
    },
  }
}

// ── Public stock commands (FR-155): one movement, an explicit lot; reads of lots and serial units ──
const iso = (value) => (value instanceof Date ? value.toISOString() : value)
export const movementWriterOf = (scope, body) => inventoryAuthority.require(scope, zRecordMovement.parse(body).businessId, { write: true }).id
export const lotWriterOf = (scope, body) => inventoryAuthority.require(scope, zCreateLot.parse(body).businessId, { write: true }).id

/** Append one movement in its own unit of work (legacy recordMovement). */
export function recordMovement(sql, scope, input, ctx) {
  const data = zRecordMovement.parse(input)
  if (data.reason === 'GOODS_RECEIPT') throw failure(422, 'INVENTORY_RECEIPT_REASON_RESERVED')
  const result = appendMovement(sql, scope, { ...data, occurredAt: iso(data.occurredAt), requestId: ctx.requestId }, { now: ctx.now, requireSourceStock: true })
  return { response: { movement: result }, affected: { productId: result.productId, kind: result.kind, quantity: result.quantity, movementIds: result.movements.map((m) => m.id) } }
}

export function createLot(sql, scope, input, ctx) {
  const data = zCreateLot.parse(input)
  const business = inventoryAuthority.require(scope, data.businessId, { write: true })
  const product = repo.productById(sql, data.productId)
  if (!product || product.businessId !== business.id) throw failure(422, 'INVENTORY_PRODUCT_NOT_FOUND')
  if (product.trackingMode === 'NONE' || product.stockPolicy !== 'TRACKED') throw failure(422, 'INVENTORY_LOT_NOT_TRACKED')
  if (data.factoryId) {
    const factory = catalogRepo.scopedRef(sql, 'factory', data.factoryId)
    if (!factory || factory.businessId !== business.id) throw failure(422, 'FACTORY_NOT_FOUND')
  }
  if (repo.lotByCode(sql, product.id, data.code)) throw failure(409, 'PRODUCT_LOT_CODE_TAKEN')
  const lot = repo.insertLot(sql, { code: data.code, tenantId: business.tenantId, businessId: business.id, productId: product.id, factoryId: data.factoryId ?? null, manufacturedAt: iso(data.manufacturedAt) ?? null, expiresAt: iso(data.expiresAt) ?? null, status: data.status ?? 'OPEN', now: ctx.now })
  recordAudit(sql, { entityType: PRODUCT_LOT_ENTITY, entityId: lot.id, action: 'PRODUCT_LOT_CREATED', actorId: scope.actorId, tenantId: business.tenantId, businessId: business.id, requestId: ctx.requestId, now: ctx.now, payload: { businessId: business.id, productId: product.id, code: lot.code, factoryId: lot.factoryId, expiresAt: lot.expiresAt } })
  enqueueOutbox(sql, { topic: 'scm.inventory.product-lot-created', aggregateType: PRODUCT_LOT_ENTITY, aggregateId: lot.id, aggregateVersion: lot.version, now: ctx.now, payload: { businessId: business.id, productId: product.id } })
  return { response: { lot }, affected: { lotId: lot.id } }
}

export function listLots(sql, scope, { businessId, productId }) {
  const business = inventoryAuthority.require(scope, typeof businessId === 'string' ? businessId.trim() : '')
  return repo.lotsWithOnHand(sql, business.id, productId || undefined)
}

export function listSerialUnits(sql, scope, { businessId, productId, lotId, status }) {
  const business = inventoryAuthority.require(scope, typeof businessId === 'string' ? businessId.trim() : '')
  return repo.serialsOf(sql, business.id, { productId: productId || undefined, lotId: lotId || undefined, status: status || undefined })
}

export function listMovements(sql, scope, { businessId, productId, limit = 200 }) {
  const business = inventoryAuthority.require(scope, businessId)
  const take = Math.min(Math.max(1, Number(limit) || 200), 500)
  return repo.movementsOf(sql, { businessId: business.id, productId, limit: take })
}
