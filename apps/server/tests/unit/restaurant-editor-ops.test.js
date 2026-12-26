import { describe, expect, it } from 'vitest'
import { emptyPlanDoc, PALETTE } from '@/modules/restaurant/domain/floor-plan'
import {
  addFloor, duplicateElement, patchElement, placeElement, removeElement, removeFloor,
} from '@/modules/restaurant/ui/editor-ops'

// @req FR-313 — the editor's changes to a plan document.
// @spec ADR-131
// @tested tests/unit/restaurant-editor-ops.test.js
const preset = (type) => PALETTE.find((row) => row.type === type)
const zone = (doc) => placeElement(doc, preset('ZONE'), 'f1', { x: 400, y: 400 }, 'z')

describe('floor plan editor operations', () => {
  it('places snapped to 10 cm inside the floor with a new name, and copies take a new name', () => {
    let doc = placeElement(emptyPlanDoc(), preset('TABLE'), 'f1', { x: 203, y: 99999 }, 'a')
    expect(doc.elements[0]).toMatchObject({ label: 'T1', x: 200, y: 1000, resourceId: null })
    doc = duplicateElement(patchElement(doc, 'a', { resourceId: 'res-1' }), 'a', 'b')
    expect(doc.elements[1]).toMatchObject({ key: 'b', label: 'T2', resourceId: null })
  })

  it('forgets the confirmed parent of a removed zone', () => {
    let doc = placeElement(zone(emptyPlanDoc()), preset('TABLE'), 'f1', { x: 400, y: 400 }, 'a')
    doc = patchElement(doc, 'a', { style: { seats: 4, parentKey: 'z' } })
    expect(removeElement(doc, 'z').elements[0].style.parentKey).toBeNull()
  })

  it('adds a floor with outer walls and never removes the last floor', () => {
    const doc = addFloor(emptyPlanDoc(), 'f2')
    expect(doc.elements.filter((row) => row.floorKey === 'f2' && row.type === 'WALL')).toHaveLength(4)
    const removed = removeFloor(doc, 'f2')
    expect(removed.floors).toHaveLength(1)
    expect(removed.elements).toEqual([])
    expect(removeFloor(removed, 'f1')).toBe(removed)
  })
})
