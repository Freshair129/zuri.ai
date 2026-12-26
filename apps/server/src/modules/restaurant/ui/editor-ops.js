// @req FR-313 — the editor's changes to the plan document: place, move, rotate,
//   resize, duplicate, delete, floors and layers. Pure functions of the document.
// @spec ADR-131
// @tested tests/unit/restaurant-editor-ops.test.js
import { AREA_ELEMENT_TYPES, BOOKABLE_ELEMENT_TYPES, clamp, ELEMENT_TYPES, snapToWall, nameKey } from '../domain/floor-plan'

export const newKey = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

function nextName(doc, type) {
  const used = new Set(doc.elements.map((row) => nameKey(row.label)))
  if (type === 'TABLE') { let n = 1; while (used.has(`t${n}`)) n += 1; return `T${n}` }
  if (!AREA_ELEMENT_TYPES.includes(type)) return ''
  let n = 1
  const prefix = type === 'ZONE' ? 'โซน' : 'ห้อง'
  while (used.has(nameKey(`${prefix} ${n}`))) n += 1
  return `${prefix} ${n}`
}

const floorOf = (doc, key) => doc.floors.find((row) => row.key === key)

export function placeElement(doc, preset, floorKey, point, key = newKey()) {
  const floor = floorOf(doc, floorKey)
  const element = {
    key, floorKey, layerKey: ELEMENT_TYPES[preset.type].layer, type: preset.type, label: nextName(doc, preset.type),
    x: clamp(Math.round(point.x / 10) * 10, 0, floor.widthCm), y: clamp(Math.round(point.y / 10) * 10, 0, floor.heightCm),
    w: preset.w, h: preset.h, rotation: 0, style: { ...preset.style }, resourceId: null,
  }
  Object.assign(element, ELEMENT_TYPES[preset.type].onWall ? snapToWall(doc, element, floorKey) : null)
  const layers = doc.layers.map((row) => (row.key === element.layerKey ? { ...row, visible: true, locked: false } : row))
  return { ...doc, layers, elements: [...doc.elements, element] }
}

export const patchElement = (doc, key, patch) =>
  ({ ...doc, elements: doc.elements.map((row) => (row.key === key ? { ...row, ...patch } : row)) })

export const removeElement = (doc, key) => ({
  ...doc,
  // A child of a removed zone or room loses its confirmed parent.
  elements: doc.elements.filter((row) => row.key !== key)
    .map((row) => (row.style?.parentKey === key ? { ...row, style: { ...row.style, parentKey: null } } : row)),
})

export function duplicateElement(doc, key, copyKey = newKey()) {
  const source = doc.elements.find((row) => row.key === key)
  if (!source) return doc
  const floor = floorOf(doc, source.floorKey)
  const copy = {
    ...source, key: copyKey, resourceId: null, label: BOOKABLE_ELEMENT_TYPES.includes(source.type) ? nextName(doc, source.type) : source.label,
    x: clamp(source.x + 60, 0, floor.widthCm), y: clamp(source.y + 60, 0, floor.heightCm), style: { ...source.style },
  }
  return { ...doc, elements: [...doc.elements, copy] }
}

export function addFloor(doc, key = newKey()) {
  const sortOrder = Math.max(0, ...doc.floors.map((row) => row.sortOrder)) + 1
  const floor = { key, name: `ชั้น ${doc.floors.length + 1}`, sortOrder, widthCm: 1600, heightCm: 1000 }
  const walls = [[800, 8, 1600, 0], [800, 992, 1600, 0], [8, 500, 1000, 90], [1592, 500, 1000, 90]].map(([x, y, w, rotation], i) => ({
    key: `${key}w${i}`, floorKey: key, layerKey: 'structure', type: 'WALL', label: '', x, y, w, h: 15, rotation, style: {}, resourceId: null,
  }))
  return { ...doc, floors: [...doc.floors, floor], elements: [...doc.elements, ...walls] }
}

export const patchFloor = (doc, key, patch) => ({ ...doc, floors: doc.floors.map((row) => (row.key === key ? { ...row, ...patch } : row)) })

export const removeFloor = (doc, key) => (doc.floors.length < 2 ? doc : {
  ...doc, floors: doc.floors.filter((row) => row.key !== key), elements: doc.elements.filter((row) => row.floorKey !== key),
})

export const patchLayer = (doc, key, patch) => ({ ...doc, layers: doc.layers.map((row) => (row.key === key ? { ...row, ...patch } : row)) })
