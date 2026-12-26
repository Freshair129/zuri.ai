// @req FR-313, FR-314 — pure floor plan rules shared by the editor and the
//   server: element types, the empty plan, geometry (centimetres, centre based,
//   degrees), door snapping, the parent suggestion and the publish checks.
// @spec ADR-131 (plan data model, publish rules; 90 cm is a warning default only)
// @tested tests/unit/restaurant-floor-domain.test.js
import { FLOOR_ELEMENT_TYPES } from '@/lib/validation/enums'

import { UNIQUE_RESOURCE_KINDS } from '@/lib/validation/enums'

export const AISLE_WARNING_CM = 90
// Zones first, then rooms, then tables: publish registers parents before children.
export const BOOKABLE_ELEMENT_TYPES = UNIQUE_RESOURCE_KINDS
export const AREA_ELEMENT_TYPES = UNIQUE_RESOURCE_KINDS.filter((kind) => kind !== 'TABLE')
export const MAX_FLOORS = 10
export const MAX_ELEMENTS_PER_FLOOR = 150

export const SYSTEM_LAYERS = [
  { key: 'zones', name: 'โซนและห้อง' },
  { key: 'aisles', name: 'ทางเดิน' },
  { key: 'structure', name: 'โครงสร้าง' },
  { key: 'doors', name: 'ประตู หน้าต่าง' },
  { key: 'furniture', name: 'โต๊ะและอุปกรณ์' },
]

const TYPES = {
  WALL: { th: 'กำแพง', layer: 'structure', min: [30, 8] },
  PILLAR: { th: 'เสา', layer: 'structure', min: [15, 15] },
  STAIRS: { th: 'บันได', layer: 'structure', min: [70, 100] },
  DOOR: { th: 'ประตู', layer: 'doors', min: [60, 8], onWall: true },
  WINDOW: { th: 'หน้าต่าง', layer: 'doors', min: [40, 8], onWall: true },
  AISLE: { th: 'ทางเดิน', layer: 'aisles', min: [40, 40], flat: true },
  TABLE: { th: 'โต๊ะ', layer: 'furniture', min: [50, 50] },
  BAR: { th: 'เคาน์เตอร์', layer: 'furniture', min: [60, 35] },
  KITCHEN: { th: 'เตาครัว', layer: 'furniture', min: [60, 40] },
  TOILET: { th: 'ห้องน้ำ', layer: 'furniture', min: [80, 80] },
  PLANT: { th: 'ต้นไม้', layer: 'furniture', min: [30, 30] },
  ZONE: { th: 'โซน', layer: 'zones', min: [150, 150], flat: true },
  ROOM: { th: 'ห้องส่วนตัว', layer: 'zones', min: [150, 150], flat: true },
}
if (FLOOR_ELEMENT_TYPES.some((type) => !TYPES[type])) throw new Error('FLOOR_ELEMENT_TYPE_UNDESCRIBED')
export const ELEMENT_TYPES = TYPES

export const PALETTE = [
  { key: 't2', label: 'โต๊ะ 2 ที่', type: 'TABLE', w: 70, h: 70, style: { seats: 2 } },
  { key: 't4', label: 'โต๊ะ 4 ที่', type: 'TABLE', w: 120, h: 80, style: { seats: 4 } },
  { key: 't6', label: 'โต๊ะยาว 6', type: 'TABLE', w: 180, h: 85, style: { seats: 6 } },
  { key: 'r4', label: 'โต๊ะกลม 4', type: 'TABLE', w: 95, h: 95, style: { seats: 4, round: true } },
  { key: 'r8', label: 'โต๊ะกลม 8', type: 'TABLE', w: 150, h: 150, style: { seats: 8, round: true } },
  { key: 'wall', label: 'กำแพง', type: 'WALL', w: 300, h: 15, style: {} },
  { key: 'door', label: 'ประตู', type: 'DOOR', w: 90, h: 15, style: {} },
  { key: 'door2', label: 'ประตูคู่', type: 'DOOR', w: 160, h: 15, style: {} },
  { key: 'window', label: 'หน้าต่าง', type: 'WINDOW', w: 180, h: 15, style: {} },
  { key: 'pillar', label: 'เสา', type: 'PILLAR', w: 35, h: 35, style: {} },
  { key: 'stairs', label: 'บันได', type: 'STAIRS', w: 120, h: 260, style: {} },
  { key: 'aisle', label: 'ทางเดิน', type: 'AISLE', w: 400, h: 120, style: {} },
  { key: 'zone', label: 'โซน', type: 'ZONE', w: 500, h: 360, style: {} },
  { key: 'room', label: 'ห้องส่วนตัว', type: 'ROOM', w: 300, h: 300, style: {} },
  { key: 'bar', label: 'เคาน์เตอร์', type: 'BAR', w: 220, h: 60, style: {} },
  { key: 'kitchen', label: 'เตาครัว', type: 'KITCHEN', w: 200, h: 70, style: {} },
  { key: 'toilet', label: 'ห้องน้ำ', type: 'TOILET', w: 130, h: 150, style: {} },
  { key: 'plant', label: 'ต้นไม้', type: 'PLANT', w: 50, h: 50, style: {} },
]

export function emptyPlanDoc() {
  return {
    floors: [{ key: 'f1', name: 'ชั้น 1', sortOrder: 0, widthCm: 1600, heightCm: 1000 }],
    layers: SYSTEM_LAYERS.map((layer, index) => ({ ...layer, kind: 'SYSTEM', sortOrder: index, visible: true, locked: false })),
    elements: [],
  }
}

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
export const nameKey = (label) => String(label ?? '').trim().toLocaleLowerCase('th')
const RAD = Math.PI / 180

export function corners(element, pad = 0) {
  const c = Math.cos(element.rotation * RAD)
  const s = Math.sin(element.rotation * RAD)
  const a = element.w / 2 + pad
  const b = element.h / 2 + pad
  return [[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, y]) => [element.x + x * c - y * s, element.y + x * s + y * c])
}

export function toLocal(element, x, y) {
  const c = Math.cos(element.rotation * RAD)
  const s = Math.sin(element.rotation * RAD)
  return [(x - element.x) * c + (y - element.y) * s, -(x - element.x) * s + (y - element.y) * c]
}

export function contains(element, x, y) {
  const [a, b] = toLocal(element, x, y)
  return Math.abs(a) <= element.w / 2 && Math.abs(b) <= element.h / 2
}

/** Separating-axis test of two rotated rectangles; `slack` centimetres of contact are allowed. */
export function overlaps(a, b, slack = 2) {
  const first = corners(a, -slack)
  const second = corners(b, -slack)
  return ![a.rotation, a.rotation + 90, b.rotation, b.rotation + 90].some((angle) => {
    const ax = Math.cos(angle * RAD)
    const ay = Math.sin(angle * RAD)
    const project = (points) => points.map(([x, y]) => x * ax + y * ay)
    const p = project(first)
    const q = project(second)
    return Math.max(...p) <= Math.min(...q) || Math.max(...q) <= Math.min(...p)
  })
}

export const isDrawnInside = (area, element) =>
  area.key !== element.key && area.floorKey === element.floorKey && contains(area, element.x, element.y)

/** A table sits in a zone or a room, a room in a zone: the kinds listed before its own. */
export const parentKinds = (type) => UNIQUE_RESOURCE_KINDS.slice(0, Math.max(0, UNIQUE_RESOURCE_KINDS.indexOf(type)))

/** The smallest area the element is drawn in. Only a suggestion: a person confirms it. */
export function suggestParent(doc, element) {
  const kinds = parentKinds(element.type)
  return doc.elements
    .filter((area) => kinds.includes(area.type) && isDrawnInside(area, element))
    .sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? null
}

/** Where a door or window lands when a wall is within 60 cm, else null. */
export function snapToWall(doc, element, floorKey) {
  let best = null
  for (const wall of doc.elements) {
    if (wall.type !== 'WALL' || wall.floorKey !== floorKey) continue
    const [along, across] = toLocal(wall, element.x, element.y)
    if (Math.abs(across) >= 60 || Math.abs(along) > wall.w / 2 || (best && Math.abs(across) >= best.distance)) continue
    const room = Math.max(0, wall.w / 2 - element.w / 2)
    best = { distance: Math.abs(across), wall, along: clamp(Math.round(along / 10) * 10, -room, room) }
  }
  if (!best) return null
  const angle = best.wall.rotation * RAD
  return {
    x: Math.round(best.wall.x + best.along * Math.cos(angle)),
    y: Math.round(best.wall.y + best.along * Math.sin(angle)),
    rotation: ((best.wall.rotation % 180) + 180) % 180,
  }
}

const issue = (code, message, element) => ({ code, message, ...(element ? { key: element.key, label: element.label } : {}) })

/**
 * Publish checks. `published` is the plan staff see now; `busyResourceIds` are
 * those with a seated party or a current or future allocation.
 * @returns `{ errors, warnings }` — errors refuse publish.
 */
export function checkPlan(doc, { published, busyResourceIds = new Set() } = {}) {
  const errors = []
  const warnings = []
  const tables = doc.elements.filter((element) => element.type === 'TABLE')
  const names = new Set()
  for (const element of doc.elements.filter((item) => BOOKABLE_ELEMENT_TYPES.includes(item.type))) {
    const name = nameKey(element.label)
    if (!name) errors.push(issue('NAME_REQUIRED', `${TYPES[element.type].th}ที่ยังไม่มีชื่อ`, element))
    else if (element.type === 'TABLE') {
      if (names.has(name)) errors.push(issue('DUPLICATE_NAME', `ชื่อโต๊ะ ${element.label.trim()} ซ้ำกัน`, element))
      names.add(name)
    }
  }
  tables.forEach((table, index) => {
    for (const other of tables.slice(index + 1)) {
      if (table.floorKey === other.floorKey && overlaps(table, other)) {
        warnings.push(issue('TABLE_OVERLAP', `โต๊ะ ${table.label} ทับ ${other.label}`, table))
      }
    }
    if (doc.elements.some((aisle) => aisle.type === 'AISLE' && aisle.floorKey === table.floorKey && overlaps(aisle, table, 6))) {
      warnings.push(issue('AISLE_BLOCKED', `โต๊ะ ${table.label} ขวางทางเดิน`, table))
    }
  })
  for (const aisle of doc.elements.filter((element) => element.type === 'AISLE')) {
    const width = Math.min(aisle.w, aisle.h)
    if (width < AISLE_WARNING_CM) warnings.push(issue('AISLE_NARROW', `ทางเดินกว้าง ${width} ซม. แคบกว่าค่าเตือน ${AISLE_WARNING_CM} ซม.`, aisle))
  }
  const kept = new Set(doc.elements.map((element) => element.resourceId).filter(Boolean))
  for (const element of published?.elements ?? []) {
    if (element.resourceId && !kept.has(element.resourceId) && busyResourceIds.has(element.resourceId)) {
      errors.push(issue('REMOVED_IN_USE', `${element.label} ถูกลบ แต่ยังมีลูกค้าหรือการจอง`, element))
    }
  }
  return { errors, warnings }
}
