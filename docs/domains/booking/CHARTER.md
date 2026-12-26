---
domain_id: DOM-BOOKING
domain: booking
modules:
  - booking
owns_models: []
technical_owner: TD-BOOKING
status: declared
version: "0.1.0"
created_at: "2026-12-26"
updated_at: "2026-12-26"
---

# Booking domain charter

**Planned, not implemented.** No module, model, route or UI exists. The lane is
declared by [ADR-130](../../decisions/ADR-130-RESTAURANT-BUNDLE-AS-CORE-MODULES-AND-HIERARCHICAL-BOOKABLE-RESOURCES.md);
`owns_models` stays empty until a migration adds them.

## Mission

Answer what can be booked, how much of it is free in a given time interval, who
holds it, and who is waiting. It serves any Business type that takes bookings or
a walk-in queue; it contains no kitchen or food behaviour.

## Planned records

`BookableResource` (hierarchy and pools), `ResourceAllocation`, `ResourceBlock`,
`ServiceHours`, `Reservation`, `QueueTicket`. Later: `ResourceAssetLink`,
`ServiceResourceRequirement`.

Every row carries `tenantId`, `businessId` and `branchId` where it applies, a UUID
key, `version` and an audit event. The server derives scope from the trusted
viewer.

## Not owned

| Concept | Owner | How booking uses it |
|---|---|---|
| Orders, prices, deposits, payments | commerce | a reservation may link a `SalesOrder` |
| Floor plan, seating, kitchen | restaurant | restaurant moves allocations through a booking contract |
| Stock, recipes, product bundles | inventory | none in phase 1 |
| Asset identity, condition, repair | asset-management | read through a contract only |
| Customer and consent | crm | optional reference; a walk-in needs no `Customer` |
| Roles, PINs, display devices | identity | checks and device tokens |
| Business and Branch master | business hierarchy | read |

## Invariants (planned)

- Availability is computed from allocations and blocks, never stored as a count.
- Intervals are half-open `[start, end)`.
- An allocation on a node blocks its ancestors and descendants; siblings stay free.
- Pools have no parent and no children; unique nodes have `quantity` 1.
- Writes lock requested resources and their ancestors, roots first then `id`.
- A block never cancels a reservation; it flags it.
- A queue display shows no name and no phone number.

## Requirements

[FR-308](../../requirements/FR-308.md) (module switches),
[FR-309](../../requirements/FR-309.md) (resources and reservations),
[FR-310](../../requirements/FR-310.md) (queue and display). All planned.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 0.1.0 | 2026-12-26 | declared | Lane declared by ADR-130; nothing implemented | uncommitted | Claude Sonnet 5.6 |
