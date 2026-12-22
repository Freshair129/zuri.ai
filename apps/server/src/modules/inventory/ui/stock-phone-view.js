// @req FR-299 — the pure presentation rules of the phone stock screens: which
//   cards a search and chip show, which SKUs a movement may name, what a field
//   must say before the form is sent and how a refusal reads in Thai.
// @req FR-155, FR-204 — the same movement contract and unit conversions as the
//   desktop form; the server still decides every rule.
// @spec ADR-125 D4, D5 — presentation only.
// @tested tests/unit/inventory-phone.test.js
import { zInventoryCode } from '../domain/inventory'
import { baseQuantityPreview, skuConsoleErrorText } from './sku-console'

export const MOVEMENT_TITLE = { RECEIPT: 'รับสินค้าเข้า', ISSUE: 'จ่ายสินค้าออก', ADJUSTMENT: 'ปรับยอดสต๊อก' }
export const MOVEMENT_VERB = { RECEIPT: 'รับเข้า', ISSUE: 'จ่ายออก', ADJUSTMENT: 'ปรับยอด' }
export const MOVEMENT_QUANTITY_LABEL = { RECEIPT: 'จำนวนที่รับ', ISSUE: 'จำนวนที่จ่าย', ADJUSTMENT: 'จำนวนที่ปรับ (ติดลบเพื่อลดยอด)' }

export function filterProducts(products, { query = '', chip = 'all' } = {}) {
  const needle = query.trim().toLowerCase()
  return products.filter((p) => (chip !== 'low' || p.belowSafetyStock)
    && (!needle || `${p.code} ${p.name ?? ''}`.toLowerCase().includes(needle)))
}

/** Counted SKUs the ledger accepts for this kind (FR-155, FR-205). */
export function movableProducts(products, kind) {
  return products.filter((p) => p.stockPolicy === 'TRACKED' && p.status !== 'ARCHIVED'
    && !(kind === 'RECEIPT' && p.status === 'PHASE_OUT')
    && !(kind === 'ADJUSTMENT' && p.trackingMode === 'SERIAL'))
}

export const serialList = (text) => String(text ?? '').split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)

/**
 * The corrections a movement draft needs, keyed by field, and the signed base
 * quantity the ledger would write (null while the draft cannot say).
 */
export function movementCheck({ product, kind, quantity, unit, conversions = [], lotCode = '', expiresAt = '', serialText = '' }) {
  const problems = {}
  const text = String(quantity ?? '').trim()
  const number = Number(text)
  let base = null
  if (!text) problems.quantity = 'ใส่จำนวนก่อน'
  else if (!Number.isInteger(number)) problems.quantity = 'ใส่จำนวนเป็นเลขเต็ม ไม่มีทศนิยม'
  else if (kind === 'ADJUSTMENT' && number === 0) problems.quantity = 'ใส่จำนวนที่ต้องการเพิ่มหรือลด ต้องไม่เป็น 0'
  else if (kind !== 'ADJUSTMENT' && number <= 0) problems.quantity = 'จำนวนต้องมากกว่า 0'
  else {
    const preview = baseQuantityPreview(product, number, unit, conversions)
    if (preview.ok) base = preview.quantity
    else problems.quantity = preview.text
  }

  const lot = lotCode.trim()
  if (product?.trackingMode === 'LOT' && kind === 'RECEIPT' && !lot) problems.lotCode = 'ใส่เลข Lot ตามฉลากของสินค้า'
  else if (lot && !zInventoryCode.safeParse(lot).success) problems.lotCode = 'เลข Lot ใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข จุด ขีด และ _ (ไม่เกิน 64 ตัว)'

  // Only a SERIAL receipt can reach this: a LOT receipt already requires the lot.
  if (kind === 'RECEIPT' && expiresAt && !lot && !problems.lotCode) problems.lotCode = 'ใส่เลข Lot ก่อน วันหมดอายุเก็บไว้กับ Lot'

  if (product?.trackingMode === 'SERIAL') {
    const serials = serialList(serialText)
    if (new Set(serials).size !== serials.length) problems.serials = 'มี Serial ซ้ำกัน ลบตัวที่ซ้ำออก'
    else if (base !== null && serials.length !== Math.abs(base)) problems.serials = `ใส่ Serial ให้ครบ ${Math.abs(base)} ตัว ตอนนี้มี ${serials.length} ตัว`
  }

  const signed = base === null ? null : (kind === 'ISSUE' ? -base : base)
  return { problems, base, delta: signed }
}

const REFUSALS = {
  PRODUCT_LOT_EXPIRY_CONFLICT: 'Lot นี้มีวันหมดอายุเป็นวันอื่นอยู่แล้ว ยังไม่ได้บันทึกรับเข้า ตรวจเลข Lot และวันที่บนฉลาก',
  PRODUCT_LOT_EXPIRY_BEFORE_MANUFACTURE: 'วันหมดอายุต้องอยู่หลังวันผลิตของ Lot นี้ ยังไม่ได้บันทึกรับเข้า',
  PRODUCT_LOT_VERSION_CONFLICT: 'มีคนแก้ Lot นี้พร้อมกัน ยังไม่ได้บันทึกรับเข้า กดบันทึกอีกครั้ง',
  INVENTORY_LOT_REQUIRED: 'สินค้านี้นับตาม Lot ใส่เลข Lot ก่อนบันทึก',
  INVENTORY_LOT_INSUFFICIENT_STOCK: 'Lot ที่ระบุมีของไม่พอ ลดจำนวนหรือเว้น Lot ว่าง',
  INVENTORY_LOT_STORAGE_EXPIRED: 'ของที่เหลืออยู่ใน Lot ที่เกินระยะเก็บ จ่ายออกไม่ได้',
  PRODUCT_LOT_NOT_FOUND: 'ไม่พบ Lot นี้ ตรวจเลข Lot อีกครั้ง',
  PRODUCT_LOT_CLOSED: 'Lot นี้ปิดแล้ว ใช้เลข Lot อื่น',
  INVENTORY_SERIAL_ALREADY_IN_STOCK: 'มี Serial ที่อยู่ในสต๊อกแล้ว ตรวจเลขอีกครั้ง',
  INVENTORY_SERIAL_NOT_IN_STOCK: 'มี Serial ที่ไม่ได้อยู่ในสต๊อก ตรวจเลขอีกครั้ง',
  INVENTORY_INSUFFICIENT_STOCK: 'สต๊อกไม่พอ ลดจำนวนแล้วลองอีกครั้ง',
}

/** A refused stock write or read, in Thai. */
export function stockFailureDetail(message, status) {
  if (REFUSALS[message]) return REFUSALS[message]
  if (/expiresAt/.test(message)) return 'วันหมดอายุใช้ได้เฉพาะการรับเข้าที่ระบุเลข Lot และต้องเป็นวันที่ที่ถูกต้อง'
  if (status === 403 || message === 'Business not found') return 'บัญชีนี้ไม่มีสิทธิ์บันทึกสต๊อกของธุรกิจนี้ ขอสิทธิ์จากเจ้าของธุรกิจ'
  if (/fetch|network/i.test(message)) return 'ติดต่อระบบไม่ได้ ข้อมูลที่กรอกยังอยู่ ตรวจสัญญาณแล้วบันทึกอีกครั้ง'
  return skuConsoleErrorText({ message, status })
}
