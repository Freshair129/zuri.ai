---
domain: inventory
feature: FR-307
module: inventory
requirements:
  - FR-307
version: "0.1.0"
status: building
---

# FR-307 — Warehouse console

## Intent

A person standing at a storage location sees what is there, moves it, or starts
counting it. Decision: [ADR-129](../../../decisions/ADR-129-WAREHOUSE-SLOT-OPENS-AS-A-PLACE-FIRST-VIEW.md).
Approved drawing: [mockup](../../../architecture/warehouse-console/approved-mockup-20261225.html).

## Where it lives

| Concern | Place |
|---|---|
| Route | `apps/server/src/app/(pm)/warehouse/page.jsx` |
| Place rows, contents, unlocated remainder, move checks, Thai refusals | `apps/server/src/modules/inventory/ui/warehouse-view.js` (pure) |
| Screens | `apps/server/src/modules/inventory/components/warehouse/` |
| Slot | `apps/server/src/config/domains.js` (`warehouse`) |
| Count preselect | `apps/server/src/app/(pm)/inventory/stocktakes/page.jsx` (`?locationId=`) |

Reads: `GET /api/inventory/locations`, `/stock`, `/location-stock`. Write:
`POST /api/inventory/transfers`. No new API.

## Rules

- Unlocated units of a SKU are its Business-wide on-hand minus what its
  locations hold. They are never folded into a location (BR-026).
- Unlocated stock has no move action: a transfer needs a source location.
- A SERIAL SKU is moved by entering the serial numbers, one per unit.

## Verification

- `apps/server/tests/unit/warehouse-console.test.js` — the pure rules and the slot.
- `apps/server/tests/e2e/fr307-warehouse-console.spec.js` — phone and desktop:
  contents, a move, the count preselect.

Per the verification policy E2E runs on schedule or manual dispatch; a green
pull-request run is not a result for that spec.
