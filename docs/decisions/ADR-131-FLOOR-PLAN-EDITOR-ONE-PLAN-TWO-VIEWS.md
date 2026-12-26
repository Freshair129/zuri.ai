---
id: ZAI:ADR-131
title: The floor plan editor is one plan with two views, POS view first, with published versions
version: "1.0.0"
status: accepted
created_at: "2026-12-26"
last_update: "2026-12-26"
author: Claude Sonnet 5.6
superseded_by: null
approval_scope: one-product-two-views-pos-first-3d-later-view-only-documentation-only-no-code-no-schema-no-migration
approved_on: "2026-12-26"
approved_by: "Owner chat answer of 2026-12-26, relayed by the lead session; see the change request. Data model and rules below were not shown to the owner"
attributes:
  doc_type: architecture-decision
  domain: restaurant
  scope: "Floor plan editor: floors, layers, element types, geometry, draft and published versions, two views"
relations:
  - type: relates_to
    target: ZAI:ADR-130
---

# ADR-131 — Floor plan editor: one plan, two views

**Status:** Accepted on 2026-12-26. **Nothing in this ADR is implemented.** No
code, schema, migration or route exists for it.

## Authority

The owner approved, in chat on 2026-12-26
([change request](../change-requests/booking/restaurant-floor-editor-and-shifts-20261226.md)),
**one product with two views over one plan, the POS view first, and the 3D view
later as view-only**. Everything else here comes from the
[design note](../architecture/floor-plan-editor/design-note.md) and was composed
by agents; the owner may change it.

This ADR answers what [ADR-130](ADR-130-RESTAURANT-BUNDLE-AS-CORE-MODULES-AND-HIERARCHICAL-BOOKABLE-RESOURCES.md)
left open ("floor plan editor: design pending").

## Context

Two prototypes were built over the same plan model: a top-down POS plan with edit
and publish ([pos.html](../architecture/floor-plan-editor/pos.html)) and a
layered model view ([showcase.html](../architecture/floor-plan-editor/showcase.html)).

## Decisions

1. **One plan.** A Branch has one floor plan. Both views read it; no second copy
   of the layout is stored.
2. **POS view first.** It serves floor staff and is also the editor. The model
   (3D) view comes later, is **view-only**, and is never the staff's main screen.
3. **Published versions.** Editing changes a `DRAFT` version. Publishing swaps the
   whole plan in one transaction; the previous version becomes `ARCHIVED` and can
   be copied into a new draft. Staff and status views read only the published
   version.
4. **Plan data is not live data.** Table status, reservations and staff names are
   overlays computed on read and are never stored in a plan version. Staff names
   are left out of the response sent to a public display, not merely hidden.

## Data model additions

Owned by `restaurant`. Names are draft; `FloorElement` takes the place of the
`FloorPlanItem` planned in the charter before this ADR. Every row also carries
`tenantId`, `businessId`, a UUID key and audit.

```text
FloorPlan         branchId, name, publishedVersionId
FloorPlanVersion  planId, number, status=DRAFT|PUBLISHED|ARCHIVED,
                  publishedAt, publishedBy, version (edit conflict guard)
Floor             versionId, stableKey, name, order, widthCm, heightCm
FloorLayer        versionId, stableKey, kind=SYSTEM|CUSTOM, name, order,
                  visible, locked
FloorElement      versionId, stableKey, floorKey, layerKey, type,
                  x, y, w, h, rotation, heightCm, style, resourceId?
```

- **Element types:** `WALL`, `PILLAR`, `DOOR`, `WINDOW`, `STAIRS`, `AISLE`,
  `TABLE`, `BAR`, `KITCHEN`, `TOILET`, `PLANT`, `ZONE`, `ROOM`. Values are
  registered in the enum source of truth with the first code change.
- **Geometry:** centimetres, position at the element's centre, rotation in
  degrees. Pixels are never stored. `heightCm` is for the later model view.
- **Identity:** `stableKey` survives from version to version. Bookings refer to
  `resourceId` (a `booking` `BookableResource`), never to a position, so moving a
  table keeps its reservations.
- **Hierarchy:** zone, room and table parents live in `booking`. The editor may
  propose a parent from the drawing, and a person confirms it; a drag alone never
  changes what a booking holds.

## Publish rules

Refused: removing a table, room or zone that has a seated party or a current or
future allocation, and duplicate table names. Warnings only: overlapping tables
and a blocked walkway. The 90 cm walkway value is a configurable warning default,
not a legal or safety requirement.

## Phase boundary

First delivery: tables, walls, doors, windows, aisles, zones, rooms, several
floors, system layers, draft, publish and restore from an earlier version. Later:
the model view, custom layers, element heights, time playback. Not planned: curved
walls, CAD import, realistic materials, simultaneous editing by several people.
The design note suggests at most 150 elements per floor until measured on a real
venue device.

## Alternatives considered

| Alternative | Why not |
|---|---|
| 3D model as the main screen | Walls and tables hide each other, and it rendered slowly on a throttled CPU in the prototype. |
| Two separate plan stores | They drift apart. |
| Edit the live plan without versions | Staff would see a half-moved room during service. |
| Store pixels | Plan would depend on one screen size. |

## Consequences

- `booking` needs a read contract for "this resource has current or future
  allocations" before publish can be built.
- Editing alternatives that need no dragging and keyboard access are acceptance
  criteria; panning still needs dragging or the keyboard.
- Prototype timings are from headless Chromium, not a venue device; touch was
  only simulated.

## Verification

Documentation only: `npm run govern`. Requirements:
[FR-313](../requirements/FR-313.md), [FR-314](../requirements/FR-314.md), both
planned.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.0.0 | 2026-12-26 | accepted | One plan, two views, versions and data model | uncommitted | Claude Sonnet 5.6 |
