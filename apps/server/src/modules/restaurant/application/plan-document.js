// @req FR-313 — the plan document a client edits: validated at the boundary and
//   mapped to and from the version's Floor, FloorLayer and FloorElement rows.
// @spec ADR-131 (centimetres, stableKey survives across versions), SDD-008
// @tested tests/integration/fr311-floor-and-seating.test.js
import { z } from 'zod'
import { FLOOR_ELEMENT_TYPES, FLOOR_LAYER_KINDS } from '@/lib/validation/enums'
import { MAX_ELEMENTS_PER_FLOOR, MAX_FLOORS } from '../domain/floor-plan'
import { failure } from './shared'

const key = z.string().min(1).max(64)
const cm = z.number().int().min(-5000).max(50000)
const size = z.number().int().min(1).max(10000)

export const zPlanDoc = z.object({
  floors: z.array(z.object({
    key, name: z.string().trim().min(1).max(60), sortOrder: z.number().int().min(0).max(100),
    widthCm: z.number().int().min(200).max(20000), heightCm: z.number().int().min(200).max(20000),
  }).strict()).min(1).max(MAX_FLOORS),
  layers: z.array(z.object({
    key, kind: z.enum(FLOOR_LAYER_KINDS), name: z.string().trim().min(1).max(60),
    sortOrder: z.number().int().min(0).max(100), visible: z.boolean(), locked: z.boolean(),
  }).strict()).min(1).max(20),
  elements: z.array(z.object({
    key, floorKey: key, layerKey: key, type: z.enum(FLOOR_ELEMENT_TYPES),
    label: z.string().trim().max(60).nullable().optional(),
    x: cm, y: cm, w: size, h: size, rotation: z.number().int().min(0).max(359),
    heightCm: z.number().int().min(1).max(1000).nullable().optional(),
    style: z.object({
      round: z.boolean().optional(),
      seats: z.number().int().min(0).max(100).optional(),
      maxExtraSeats: z.number().int().min(0).max(100).optional(),
      parentKey: key.nullable().optional(),
    }).strict().default({}),
    resourceId: z.string().min(1).nullable().optional(),
  }).strict()).max(MAX_FLOORS * MAX_ELEMENTS_PER_FLOOR),
}).strict()

function parseStyle(json) {
  try {
    const value = JSON.parse(json || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

export function parsePlanDoc(input) {
  const doc = zPlanDoc.parse(input)
  for (const list of [doc.floors, doc.layers, doc.elements]) {
    if (new Set(list.map((row) => row.key)).size !== list.length) throw failure(422, 'FLOOR_DUPLICATE_KEY')
  }
  const floors = new Set(doc.floors.map((row) => row.key))
  const layers = new Set(doc.layers.map((row) => row.key))
  if (doc.elements.some((row) => !floors.has(row.floorKey) || !layers.has(row.layerKey))) throw failure(422, 'FLOOR_UNKNOWN_KEY')
  if (doc.floors.some((floor) => doc.elements.filter((row) => row.floorKey === floor.key).length > MAX_ELEMENTS_PER_FLOOR)) {
    throw failure(422, 'FLOOR_TOO_MANY_ELEMENTS')
  }
  return doc
}

export async function readPlanDoc(db, versionId) {
  const [floors, layers, elements] = await Promise.all([
    db.floor.findMany({ where: { versionId }, orderBy: [{ sortOrder: 'asc' }, { stableKey: 'asc' }] }),
    db.floorLayer.findMany({ where: { versionId }, orderBy: [{ sortOrder: 'asc' }, { stableKey: 'asc' }] }),
    db.floorElement.findMany({ where: { versionId }, orderBy: { stableKey: 'asc' } }),
  ])
  return {
    floors: floors.map((row) => ({ key: row.stableKey, name: row.name, sortOrder: row.sortOrder, widthCm: row.widthCm, heightCm: row.heightCm })),
    layers: layers.map((row) => ({ key: row.stableKey, kind: row.kind, name: row.name, sortOrder: row.sortOrder, visible: row.visible, locked: row.locked })),
    elements: elements.map((row) => ({
      key: row.stableKey, floorKey: row.floorKey, layerKey: row.layerKey, type: row.type, label: row.label ?? '',
      x: row.x, y: row.y, w: row.w, h: row.h, rotation: row.rotation, heightCm: row.heightCm,
      style: parseStyle(row.styleJson), resourceId: row.resourceId,
    })),
  }
}

/** Replace a version's whole content. Only ever called on a DRAFT. */
export async function writePlanDoc(tx, scope, versionId, doc) {
  const base = { tenantId: scope.tenantId, businessId: scope.businessId, branchId: scope.branchId, versionId }
  await tx.floorElement.deleteMany({ where: { versionId } })
  await tx.floorLayer.deleteMany({ where: { versionId } })
  await tx.floor.deleteMany({ where: { versionId } })
  for (const { key: stableKey, ...floor } of doc.floors) await tx.floor.create({ data: { ...base, stableKey, ...floor } })
  for (const { key: stableKey, ...layer } of doc.layers) await tx.floorLayer.create({ data: { ...base, stableKey, ...layer } })
  if (!doc.elements.length) return
  await tx.floorElement.createMany({
    data: doc.elements.map(({ key: stableKey, style, label, ...element }) => ({
      ...base, stableKey, ...element, label: label || null, styleJson: JSON.stringify(style ?? {}),
    })),
  })
}
