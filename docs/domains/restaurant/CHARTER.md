---
domain_id: DOM-RESTAURANT
domain: restaurant
modules:
  - restaurant
owns_models:
  - FloorPlan
  - FloorPlanVersion
  - Floor
  - FloorLayer
  - FloorElement
  - TableSession
  - FloorStaffAssignment
technical_owner: TD-RESTAURANT
status: declared
version: "0.4.0"
created_at: "2026-12-26"
updated_at: "2026-12-26"
---

# Restaurant domain charter

**Models only.** The models and their migration (written, **not applied to any
real database**) exist; no service, route or screen does. The lane is declared by
[ADR-130](../../decisions/ADR-130-RESTAURANT-BUNDLE-AS-CORE-MODULES-AND-HIERARCHICAL-BOOKABLE-RESOURCES.md).
Seating builds on the holder contract published in the
[booking charter](../booking/CHARTER.md).

## Mission

Run the venue's floor: where tables, zones and rooms sit, who is seated, and
later what the kitchen is making. Food-service behaviour only.

## Records

Phase 1: `FloorPlan`, `FloorPlanVersion`, `Floor`, `FloorLayer`, `FloorElement`
(geometry in centimetres, `stableKey` across draft and published versions),
`TableSession`, `FloorStaffAssignment`
(who is on duty for a zone, room or table in one shift). Phase 2 and later:
`TableSessionOrder`, `KitchenStation`, `KitchenTicket`, `KitchenTicketLine`.

## Not owned

| Concept | Owner | How restaurant uses it |
|---|---|---|
| Resources, availability, reservations, queue | booking | refers by id; moves allocations through a contract |
| Menu price, modifiers, orders, bills, payments | commerce | a bill is a `SalesOrder`, no second order system |
| Ingredients, recipes, stock | inventory | consumption later through `ProductRecipe` |
| Delivery credentials and webhooks | integration | receives mapped orders |
| Roles, PINs, display devices | identity | checks and device tokens |
| `Person` | identity | refers by `personId`, shows the display name |
| `Employment` | project-manager (`people` module) | reads assignable staff through a narrow contract |
| Attendance, shift scheduling | shifts (ADR-132) | no connection in phase 1 |
| Tips | none; out of scope | not built |

## Invariants (planned)

- A table's position is edited in a separate mode, never by an accidental drag.
  The editor is decided in
  [ADR-131](../../decisions/ADR-131-FLOOR-PLAN-EDITOR-ONE-PLAN-TWO-VIEWS.md):
  draft and published versions, POS view first, model view later and view-only.
- A table state is shown in words, not colour alone.
- Seating moves a reservation's allocations to the session; nothing is counted twice.
- A sent kitchen line is voided with a reason, never deleted.
- A staff assignment never changes availability or permissions; a resource
  without its own assignment shows its nearest ancestor's.
- Staff names never appear on the queue display or customer-facing pages.

## Requirements

[FR-311](../../requirements/FR-311.md) (floor plan and seating) and
[FR-312](../../requirements/FR-312.md) (staff on duty per zone). Planned. The
editor is [FR-313](../../requirements/FR-313.md) and
[FR-314](../../requirements/FR-314.md), also planned. The module switches it relies on are [FR-308](../../requirements/FR-308.md), owned
with the booking lane.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 0.1.0 | 2026-12-26 | declared | Lane declared by ADR-130; nothing implemented | uncommitted | Claude Sonnet 5.6 |
| 0.2.0 | 2026-12-26 | declared | Adds planned per-shift staff assignment (ADR-130 section 7) | uncommitted | Claude Sonnet 5.6 |
| 0.3.0 | 2026-12-26 | declared | Floor plan editor records (ADR-131); shifts boundary (ADR-132) | uncommitted | Claude Sonnet 5.6 |
| 0.4.0 | 2026-12-26 | declared | Phase 1 models and unapplied migration; no service or screen | uncommitted | Claude Sonnet 5.6 |
