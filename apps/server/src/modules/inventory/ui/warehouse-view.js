// @req FR-307 — the pure presentation rules of the Warehouse console: one row
//   per location with what it holds, the stock that names no location as its
//   own entry, the checks before a move is sent and why one was refused.
// @spec ADR-129 D2; BR-026 — the server still decides every rule.
// @tested tests/unit/warehouse-console.test.js
import { serialList } from './stock-phone-view'

const byCode = (a, b) => (a.code ?? '').localeCompare(b.code ?? '')
const sum = (items) => items.reduce((total, item) => total + item.onHand, 0)
const summary = (items) => ({ items, onHand: sum(items), skuCount: items.length })

/**
 * `products` is the stock summary (Business-wide on-hand), `located` the
 * per-product location view. A counted SKU's unlocated units are its on-hand
 * minus what its locations hold, so a SKU that was never located is not lost.
 */
export function buildWarehouseView({ locations = [], products = [], located = [] } = {}) {
  const counted = new Map(products.filter((p) => p.stockPolicy === 'TRACKED').map((p) => [p.productId, p]))
  const byProduct = new Map(located.map((row) => [row.productId, row.located ?? []]))
  const held = new Map()
  const unlocated = []
  for (const product of counted.values()) {
    const rows = byProduct.get(product.productId) ?? []
    const item = { productId: product.productId, code: product.code, name: product.name, trackingMode: product.trackingMode, unit: product.unit }
    for (const row of rows) {
      if (!row.onHand) continue
      if (!held.has(row.locationId)) held.set(row.locationId, [])
      held.get(row.locationId).push({ ...item, onHand: row.onHand })
    }
    const rest = (product.onHand ?? 0) - sum(rows)
    if (rest) unlocated.push({ ...item, onHand: rest })
  }
  const places = locations
    .filter((location) => location.status !== 'ARCHIVED' || held.has(location.id))
    .map((location) => ({ ...location, ...summary((held.get(location.id) ?? []).sort(byCode)) }))
    .sort(byCode)
  return { places, unlocated: summary(unlocated.sort(byCode)), locatedOnHand: sum(places) }
}

/** Places whose own code or name, or whose goods, contain the search text. */
export function matchPlaces(places, query = '') {
  const needle = query.trim().toLowerCase()
  if (!needle) return places
  const has = (row) => `${row.code} ${row.name ?? ''}`.toLowerCase().includes(needle)
  return places.filter((place) => has(place) || place.items.some(has))
}

/** The corrections a move draft needs, keyed by field, and the transfer body once there are none. */
export function moveCheck({ item, sourceId, targetId, quantity, lotCode = '', serialText = '' }) {
  const problems = {}
  if (!item) problems.item = 'เลือกสินค้าที่จะย้าย'
  if (!targetId) problems.targetId = 'เลือกจุดปลายทาง'
  else if (targetId === sourceId) problems.targetId = 'จุดปลายทางต้องไม่ใช่จุดเดิม'
  const text = String(quantity ?? '').trim()
  const number = Number(text)
  if (!text) problems.quantity = 'ใส่จำนวนก่อน'
  else if (!Number.isInteger(number) || number <= 0) problems.quantity = 'ใส่จำนวนเป็นเลขเต็มที่มากกว่า 0'
  else if (item && number > item.onHand) problems.quantity = `จุดนี้มี ${item.onHand} ย้ายได้ไม่เกินนี้`

  const serials = serialList(serialText)
  if (item?.trackingMode === 'SERIAL' && !problems.quantity) {
    if (new Set(serials).size !== serials.length) problems.serials = 'มี Serial ซ้ำกัน ลบตัวที่ซ้ำออก'
    else if (serials.length !== number) problems.serials = `ใส่ Serial ให้ครบ ${number} ตัว ตอนนี้มี ${serials.length} ตัว`
  }
  if (Object.keys(problems).length) return { problems, body: null }

  const lot = lotCode.trim()
  return {
    problems,
    body: {
      productId: item.productId,
      sourceLocationId: sourceId,
      targetLocationId: targetId,
      quantity: number,
      ...(item.trackingMode === 'LOT' && lot ? { lotCode: lot } : {}),
      ...(item.trackingMode === 'SERIAL' ? { serialNos: serials } : {}),
    },
  }
}

const REFUSALS = {
  INVENTORY_INSUFFICIENT_STOCK: 'ยอดคงเหลือไม่พอ โหลดใหม่แล้วตรวจยอดอีกครั้ง',
  INVENTORY_LOCATION_INSUFFICIENT_STOCK: 'จุดต้นทางมีของไม่พอ โหลดใหม่แล้วตรวจยอดในจุดนั้นอีกครั้ง',
  INVENTORY_LOT_INSUFFICIENT_STOCK: 'Lot นี้เหลือไม่พอ',
  INVENTORY_LOT_STORAGE_EXPIRED: 'Lot เก็บเกินอายุที่กำหนด ต้องบำรุงรักษาก่อนย้าย',
  INVENTORY_TRANSFER_LOT_UNKNOWN: 'ของบางส่วนในจุดนี้ไม่มี Lot จึงย้ายไม่ได้',
  INVENTORY_CUSTOM_COMPONENT_NOT_RETURNABLE: 'ของที่สกรีนหรือสลักเฉพาะลูกค้าแล้ว ย้ายกลับเข้าคลังทั่วไปไม่ได้',
  INVENTORY_SERIAL_NOT_IN_STOCK: 'มี Serial ที่ไม่อยู่ในสต็อก',
  WAREHOUSE_LOCATION_NOT_FOUND: 'ไม่พบจุดจัดเก็บ อาจถูกเลิกใช้แล้ว',
}

/** Why a move was refused. A 404 is the FR-072 refusal of a viewer without manage authority. */
export function transferErrorText(message, status) {
  if (status === 404 || status === 403) return 'คุณไม่มีสิทธิ์ย้ายของใน Business นี้'
  return REFUSALS[message] ?? `ย้ายไม่สำเร็จ (${message})`
}
