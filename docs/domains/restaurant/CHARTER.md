---
domain_id: DOM-RESTAURANT
domain: restaurant
modules:
  - restaurant
owns_models: []
technical_owner: TD-RESTAURANT
status: declared
version: "0.1.0"
created_at: "2026-12-26"
updated_at: "2026-12-26"
---

# Restaurant domain charter

**Planned, not implemented.** No module, model, route or UI exists. The lane is
declared by [ADR-130](../../decisions/ADR-130-RESTAURANT-BUNDLE-AS-CORE-MODULES-AND-HIERARCHICAL-BOOKABLE-RESOURCES.md);
`owns_models` stays empty until a migration adds them.

## Mission

Run the venue's floor: where tables, zones and rooms sit, who is seated, and
later what the kitchen is making. Food-service behaviour only.

## Planned records

Phase 1: `FloorPlan`, `FloorPlanItem`, `TableSession`. Phase 2 and later:
`TableSessionOrder`, `KitchenStation`, `KitchenTicket`, `KitchenTicketLine`.

## Not owned

| Concept | Owner | How restaurant uses it |
|---|---|---|
| Resources, availability, reservations, queue | booking | refers by id; moves allocations through a contract |
| Menu price, modifiers, orders, bills, payments | commerce | a bill is a `SalesOrder`, no second order system |
| Ingredients, recipes, stock | inventory | consumption later through `ProductRecipe` |
| Delivery credentials and webhooks | integration | receives mapped orders |
| Roles, PINs, display devices | identity | checks and device tokens |

## Invariants (planned)

- A table's position is edited in a separate mode, never by an accidental drag.
- A table state is shown in words, not colour alone.
- Seating moves a reservation's allocations to the session; nothing is counted twice.
- A sent kitchen line is voided with a reason, never deleted.

## Requirements

[FR-311](../../requirements/FR-311.md) (floor plan and seating). Planned. The
module switches it relies on are [FR-308](../../requirements/FR-308.md), owned
with the booking lane.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 0.1.0 | 2026-12-26 | declared | Lane declared by ADR-130; nothing implemented | uncommitted | Claude Sonnet 5.6 |
