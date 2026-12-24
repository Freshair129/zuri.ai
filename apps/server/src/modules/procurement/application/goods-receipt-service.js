import prisma from '@/lib/db'
import { retryOnCodeConflict } from '@/lib/ids'
import { z } from 'zod'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { appendMovement, mayManage as mayManageInventory, setLotExpiryIfUnset } from '@/modules/inventory'
import {
  deriveReceiptLineCost,
  GOODS_RECEIPT_ENTITY,
  currencyMinorUnitDigits,
  NON_TWO_DECIMAL_CURRENCIES,
  PURCHASE_ORDER_ENTITY,
  dayKey,
  goodsReceiptCode,
  planReceipt,
  receiptReference,
  zPostReceipt,
} from '../domain/procurement'
import { loadBusiness, notFound } from './procurement-authority'
import { PO_SELECT, RECEIPT_SELECT, purchaseOrderDto, receiptDto } from './purchase-order-service'

// @req FR-165, FR-175 — the only writer of GoodsReceipt: post what arrived against a
//   SENT purchase order. Every receipt line names one order line of that
//   order and may not receive more than the line still has outstanding
//   (refused whole with the per-line list). A line whose order line names a
//   counted SKU writes RECEIPT rows into the Inventory ledger through
//   Inventory's exported `appendMovement` inside this same transaction —
//   carrying `costSatang` computed from its agreed PO cost at the recorded FX
//   rate plus each recorded landed-cost component amortised across counted
//   quantity (or null if there is no cost basis, never zero).
//   `lotCode` names or creates the lot (LOT-tracked SKUs need one; a given
//   `expiresAt` is set through Inventory's versioned one-time setter; a lot
//   already dated another day refuses the whole receipt),
//   `serialNos` create the units (SERIAL-tracked SKUs need exactly one per
//   unit), and the reference
//   `PO:<code>/GRN:<code>` ties every ledger row back here. A free-text line
//   or an uncounted SKU is recorded on the receipt and touches no ledger. The
//   stock half needs Inventory's write authority on top of the buyer's — a
//   Procurement role never widens Inventory (ADR-066 D4). When the receipt
//   completes every line the order becomes RECEIVED in the same transaction.
//   A receipt is never edited or deleted: a wrong one is corrected by an
//   Inventory ADJUSTMENT. Generated `GRN-YYYYMMDD-NNN`; one audit row for
//   the receipt (and one for the order when it completes).
// @spec ADR-066; ADR-054 D3/D4; ADR-074 D3; BR-002; BR-027; SEC-001; FR-072; FR-155; FR-175
// @tested tests/integration/fr165-goods-receipt.test.js

const failure = (status, message) => Object.assign(new Error(message), { status })
const actor = (viewer) => viewer?.principal?.id ?? null

async function nextCode(tx, business, now) {
  const prefix = `GRN-${dayKey(now).replace(/-/g, '')}-`
  const count = await tx.goodsReceipt.count({ where: { tenantId: business.tenantId, code: { startsWith: prefix } } })
  for (let seq = count + 1; seq < count + 50; seq += 1) {
    const code = goodsReceiptCode(now, seq)
    const taken = await tx.goodsReceipt.findUnique({ where: { tenantId_code: { tenantId: business.tenantId, code } }, select: { id: true } })
    if (!taken) return code
  }
  throw failure(409, 'GOODS_RECEIPT_CODE_EXHAUSTED')
}

const isCounted = (orderLine) => orderLine.product?.stockPolicy === 'TRACKED'

// @req FR-165 — explicit Business-wide receipt projection, including the
// persisted purchase-order lines used by the registry and printed receipt.
// @tested tests/integration/fr165-goods-receipt.test.js
const RECEIPT_DETAIL_SELECT = {
  ...RECEIPT_SELECT, businessId: true,
  purchaseOrder: { select: { id: true, code: true, supplier: { select: { id: true, code: true, name: true } } } },
  lines: { select: {
    ...RECEIPT_SELECT.lines.select,
    purchaseOrderLine: { select: { description: true, product: { select: { code: true, stockPolicy: true } } } },
  } },
}
const INT32_MAX = 2147483647
const pageNumber = (maximum, fallback) => z.preprocess(
  value => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value,
  z.number().int().min(fallback === 0 ? 0 : 1).max(maximum).default(fallback),
)
const receiptQuery = z.object({ limit: pageNumber(200, 50), offset: pageNumber(1000000, 0) })

export async function listAllGoodsReceipts(businessId, { viewer, db = prisma, limit, offset } = {}) {
  const business = await loadBusiness(db, viewer, businessId)
  const query = receiptQuery.parse({ limit, offset })
  const rows = await db.goodsReceipt.findMany({
    where: { businessId: business.id, tenantId: business.tenantId },
    orderBy: [{ receivedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
    skip: query.offset, take: query.limit + 1, select: RECEIPT_DETAIL_SELECT,
  })
  return { receipts: rows.slice(0, query.limit).map(receiptDto), hasMore: rows.length > query.limit, ...query }
}

export async function getGoodsReceiptDetail(receiptId, { viewer, db = prisma } = {}) {
  const id = typeof receiptId === 'string' ? receiptId.trim() : ''
  if (!id) throw notFound()
  const row = await db.goodsReceipt.findUnique({ where: { id }, select: RECEIPT_DETAIL_SELECT })
  if (!row) throw notFound()
  await loadBusiness(db, viewer, row.businessId)
  return receiptDto(row)
}

export async function postGoodsReceipt(orderId, input, { viewer, db = prisma, now = new Date() } = {}) {
  const id = typeof orderId === 'string' ? orderId.trim() : ''
  if (!id) throw notFound()
  const data = zPostReceipt.parse(input)
  const result = await retryOnCodeConflict(() => db.$transaction(async (tx) => {
    const order = await tx.purchaseOrder.findUnique({ where: { id }, select: PO_SELECT })
    if (!order) throw notFound()
    const business = await loadBusiness(tx, viewer, order.businessId, { capability: 'receipt' })
    if (order.status !== 'SENT') throw failure(409, 'PURCHASE_ORDER_NOT_RECEIVABLE')
    // @req FR-196 — the same three-way-match shape as payment self-verify: the
    // person receiving cannot be the person who wrote the order, including a
    // Business OWNER (the capability gate above already let one through — this
    // is the refusal that gate does not answer). `selfVerifyAttested: true` is
    // the auditable exemption for a genuinely one-person Business.
    const posterId = actor(viewer)
    const selfVerified = Boolean(order.createdByPersonId) && order.createdByPersonId === posterId
    if (selfVerified && !data.selfVerifyAttested) throw failure(409, 'GOODS_RECEIPT_SELF_POST_FORBIDDEN')
    const plan = planReceipt(order.lines, data.lines)
    if (!plan.ok) throw Object.assign(failure(plan.code === 'PROCUREMENT_RECEIPT_LINE_NOT_FOUND' ? 422 : 409, plan.code), { details: plan.details })
    const byId = new Map(order.lines.map((line) => [line.id, line]))
    for (const line of data.lines) {
      const orderLine = byId.get(line.purchaseOrderLineId)
      if (!isCounted(orderLine) && (line.lotCode || line.expiresAt || line.serialNos?.length)) throw failure(422, 'PROCUREMENT_RECEIPT_LINE_NOT_COUNTED')
      // @req FR-168 — a goods receipt records what physically arrived at the
      // warehouse. A service never does: it is performed, not delivered. It may
      // sit on the purchase order (freight, installation) and be paid for
      // there, but signing for it on a delivery note is a category error, so it
      // is refused by code rather than accepted as a receipt of nothing.
      if (orderLine.product?.stockPolicy === 'SERVICE') throw failure(422, 'PROCUREMENT_RECEIPT_LINE_IS_A_SERVICE')
      if (orderLine.product?.status === 'ARCHIVED') throw failure(409, 'PRODUCT_ARCHIVED')
    }
    const stocked = data.lines.filter((line) => isCounted(byId.get(line.purchaseOrderLineId)))
    if (stocked.length && !mayManageInventory(viewer, business.id)) throw failure(403, 'PROCUREMENT_RECEIPT_REQUIRES_INVENTORY_AUTHORITY')

    const orderCurrency = order.currency ?? 'THB'
    const currency = orderCurrency.trim().toUpperCase()
    if (currency === 'THB' && data.fxCostSheetId) throw failure(422, 'PROCUREMENT_RECEIPT_FX_NOT_APPLICABLE')
    if (currency !== 'THB' && stocked.length
      && (NON_TWO_DECIMAL_CURRENCIES.includes(currency) || currencyMinorUnitDigits(currency) !== 2)) {
      throw Object.assign(failure(422, 'PROCUREMENT_RECEIPT_FX_CURRENCY_UNSUPPORTED'), { details: { currency } })
    }
    if (currency !== 'THB' && stocked.length && !data.fxCostSheetId) {
      throw Object.assign(failure(422, 'PROCUREMENT_RECEIPT_FX_RATE_REQUIRED'), { details: { currency: orderCurrency } })
    }
    let fxCostSheet = null
    if (data.fxCostSheetId) {
      fxCostSheet = await tx.supplierCostSheet.findUnique({
        where: { id: data.fxCostSheetId },
        select: { id: true, businessId: true, supplierId: true, currency: true, status: true, fxRateLocked: true },
      })
      if (!fxCostSheet
        || fxCostSheet.businessId !== business.id
        || fxCostSheet.supplierId !== order.supplierId
        || fxCostSheet.currency !== currency
        || !['CONFIRMED', 'SUPERSEDED'].includes(fxCostSheet.status)
        || !Number.isFinite(fxCostSheet.fxRateLocked)
        || fxCostSheet.fxRateLocked <= 0) {
        throw failure(422, 'PROCUREMENT_RECEIPT_FX_SHEET_INVALID')
      }
    }
    const fxRateLocked = fxCostSheet?.fxRateLocked ?? null
    const landedCosts = data.landedCosts ?? (data.batchCostSatang !== undefined
      ? [{ component: 'OTHER', amountSatang: data.batchCostSatang, note: 'batchCostSatang (untyped batch cost)' }]
      : [])
    const totalCountedQty = stocked.reduce((sum, line) => sum + line.qty, 0)
    const costByLineId = new Map(stocked.map((line) => {
      const orderLine = byId.get(line.purchaseOrderLineId)
      const cost = deriveReceiptLineCost({
        currency,
        agreedUnitCostSatang: orderLine.unitCostSatang,
        fxRateLocked,
        countedQty: totalCountedQty,
        components: landedCosts,
      })
      // This value is persisted to both GoodsReceiptLine.unitCostSatang and
      // StockMovement.costSatang, which are Int32 columns.
      if (cost.unitCostSatang > INT32_MAX) {
        throw Object.assign(failure(422, 'PROCUREMENT_RECEIPT_COST_OUT_OF_RANGE'), {
          details: { purchaseOrderLineId: line.purchaseOrderLineId },
        })
      }
      return [line.purchaseOrderLineId, cost]
    }))
    const landedCostsJson = data.batchCostSatang !== undefined || data.landedCosts !== undefined
      ? JSON.stringify(landedCosts)
      : null

    const code = await nextCode(tx, business, now)
    const receivedAt = data.receivedAt ?? now
    const receipt = await tx.goodsReceipt.create({
      data: {
        code, tenantId: business.tenantId, businessId: business.id, purchaseOrderId: order.id,
        supplierReference: data.supplierReference ?? null, notes: data.notes ?? null, receivedAt, postedByPersonId: actor(viewer),
        fxCostSheetId: fxCostSheet?.id ?? null, fxRateLocked, landedCostsJson,
        lines: { create: data.lines.map((line) => ({
          purchaseOrderLineId: line.purchaseOrderLineId, qty: line.qty, lotCode: line.lotCode ?? null,
          expiresAt: line.expiresAt ?? null, serialNosJson: line.serialNos?.length ? JSON.stringify(line.serialNos) : null,
          unitCostSatang: costByLineId.get(line.purchaseOrderLineId)?.unitCostSatang ?? null,
        })) },
      },
      select: RECEIPT_SELECT,
    })

    const reference = receiptReference(order.code, code)

    const posted = []
    for (const line of stocked) {
      const orderLine = byId.get(line.purchaseOrderLineId)
      const cost = costByLineId.get(line.purchaseOrderLineId)
      const movement = await appendMovement(tx, {
        businessId: business.id, productId: orderLine.productId, kind: 'RECEIPT', quantity: line.qty,
        costSatang: cost.unitCostSatang,
        ...(line.lotCode ? { lotCode: line.lotCode } : {}), ...(line.serialNos?.length ? { serialNos: line.serialNos } : {}),
        reason: 'GOODS_RECEIPT', reference, occurredAt: receivedAt,
      }, { viewer })
      if (movement.lotId && line.expiresAt) await setLotExpiryIfUnset(tx, { businessId: business.id, lotId: movement.lotId, expiresAt: line.expiresAt, refuseOtherDay: true }, { viewer })
      posted.push({
        purchaseOrderLineId: orderLine.id,
        productId: orderLine.productId,
        code: orderLine.product.code,
        quantity: line.qty,
        lotId: movement.lotId,
        onHandAfter: movement.onHandAfter,
        costSatang: movement.costSatang ?? cost.unitCostSatang,
      })
    }

    const change = { version: { increment: 1 } }
    if (plan.completesOrder) {
      change.status = 'RECEIVED'
      change.receivedAt = receivedAt
    }
    // @req FR-165 — compare-and-swap on the version read at the start. The plan
    // above (outstanding quantities, completesOrder) was made against that
    // version; a receipt committed by someone else since then invalidates it.
    // Without the predicate, PostgreSQL READ COMMITTED let concurrent receipts
    // each pass the outstanding check and over-receive (SCM-HANDOFF F-1,
    // tests/integration/scm-legacy-races.postgres.test.js). The loser writes
    // nothing: its receipt, movements and lot rows roll back with this error.
    const advanced = await tx.purchaseOrder.updateMany({ where: { id: order.id, version: order.version }, data: change })
    if (advanced.count !== 1) throw failure(409, 'PURCHASE_ORDER_VERSION_CONFLICT')
    await recordAudit(tx, {
      entityType: GOODS_RECEIPT_ENTITY, entityId: receipt.id, action: 'GOODS_RECEIPT_POSTED', actorId: actor(viewer),
      payload: {
        businessId: business.id, code, purchaseOrderCode: order.code,
        supplierReference: receipt.supplierReference,
        batchCostSatang: data.batchCostSatang ?? null,
        landedCosts,
        fxCostSheetId: fxCostSheet?.id ?? null,
        fxRateLocked,
        lines: data.lines.length,
        posted: posted.map((line) => {
          const cost = costByLineId.get(line.purchaseOrderLineId)
          return {
            ...line,
            agreedUnitCostSatang: cost.agreedUnitCostSatang,
            factoryUnitCostSatang: cost.factoryUnitCostSatang,
            componentUnitCostSatang: cost.componentUnitCostSatang,
            unitCostSatang: cost.unitCostSatang,
          }
        }),
        completesOrder: plan.completesOrder, selfVerified,
      },
    })
    if (plan.completesOrder) {
      await recordAudit(tx, {
        entityType: PURCHASE_ORDER_ENTITY, entityId: order.id, action: 'PURCHASE_ORDER_RECEIVED', actorId: actor(viewer),
        payload: { businessId: business.id, code: order.code, receiptCode: code, from: { status: 'SENT' }, to: { status: 'RECEIVED' }, version: order.version + 1 },
      })
    }
    const updated = await tx.purchaseOrder.findUnique({ where: { id: order.id }, select: PO_SELECT })
    return { receipt, order: updated, posted }
  }), { exhausted: () => failure(409, 'GOODS_RECEIPT_CODE_EXHAUSTED') })
  return { receipt: receiptDto(result.receipt), order: purchaseOrderDto(result.order), posted: result.posted }
}

export async function listGoodsReceipts(orderId, { viewer, db = prisma } = {}) {
  const id = typeof orderId === 'string' ? orderId.trim() : ''
  if (!id) throw notFound()
  const order = await db.purchaseOrder.findUnique({ where: { id }, select: { id: true, code: true, businessId: true } })
  if (!order) throw notFound()
  await loadBusiness(db, viewer, order.businessId)
  const rows = await db.goodsReceipt.findMany({ where: { purchaseOrderId: order.id }, orderBy: [{ receivedAt: 'asc' }, { createdAt: 'asc' }], select: RECEIPT_SELECT })
  return { purchaseOrderId: order.id, purchaseOrderCode: order.code, receipts: rows.map(receiptDto) }
}
