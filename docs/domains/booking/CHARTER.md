---
domain_id: DOM-BOOKING
domain: booking
modules:
  - booking
owns_models:
  - BookableResource
  - ResourceAllocation
  - ResourceBlock
  - ServiceHours
  - Reservation
  - QueueTicket
technical_owner: TD-BOOKING
status: declared
version: "0.5.0"
created_at: "2026-12-26"
updated_at: "2026-12-26"
---

# Booking domain charter

The models, their migration (written, **not applied to any real database**), the
FR-309 services and routes, the FR-310 walk-in queue and its screens exist in
code. Table seating, the floor plan and the restaurant preset as a whole are not
part of this lane. The lane is declared by
[ADR-130](../../decisions/ADR-130-RESTAURANT-BUNDLE-AS-CORE-MODULES-AND-HIERARCHICAL-BOOKABLE-RESOURCES.md).

## Mission

Answer what can be booked, how much of it is free in a given time interval, who
holds it, and who is waiting. It serves any Business type that takes bookings or
a walk-in queue; it contains no kitchen or food behaviour.

## Records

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

## Published contracts

Errors are `Error` with `status` and a code in `message`. Every `options` is
`{ viewer, db?, now? }`; inputs are Zod-checked and times are ISO strings with an
offset (holder functions take `Date`). Service hours are Asia/Bangkok minutes.

**Module gate** (`business/application/business-module-access.js`)
- `assertModuleAccess(db, viewer, businessId, { module | [modules], permission })`
  → `{ id, tenantId, capabilitiesJson }`; 404 without scope or permission, 409
  `MODULE_DISABLED`.
- `loadBranch(db, business, branchId)` → `{ tenantId, businessId, branchId }`; 422
  `BRANCH_NOT_FOUND`.
- Permissions are in `identity/rbac.js` (`booking.read`,
  `booking.reservation.write`, `booking.resource.write`, `restaurant.read`,
  `restaurant.floor.write`, `restaurant.session.write`). No role grants them yet,
  so only a Business OWNER passes.
- A lane that ships a module sets its `built: true` in
  `lib/business-capabilities.js`; until then it cannot be turned on.
  `applyBusinessPreset(businessId, { version, preset: 'restaurant' }, options)`
  needs all three built. Single switches use `updateBusinessCapability`.

**Resources** (`application/resource-service.js`)
- `createBookableResource({ businessId, branchId, code, name, kind, parentResourceId?, quantity?, seatsPerUnit?, maxExtraSeats? }, options)`
- `updateBookableResource(id, { version, code?, name?, parentResourceId?, quantity?, seatsPerUnit?, maxExtraSeats?, status? }, options)`
- `listBookableResources({ businessId, branchId }, options)`
- `createResourceBlock({ resourceId, quantity?, reason, startAt, endAt? }, options)`
  → block plus `affectedReservationIds`
- `endResourceBlock(blockId, { version }, options)`
- `replaceServiceHours({ businessId, branchId, rows }, options)`,
  `listServiceHours({ businessId, branchId }, options)`

`version` is also the booking write lock, so it moves on every booking of the
resource or of anything below it: reload before editing and expect 409
`RESOURCE_CHANGED`.

**Reservations** (`application/reservation-service.js`)
- `createReservation({ businessId, branchId, contactName, contactPhone?, partySize, startAt, endAt, status?, source?, note?, customerId?, items: [{ resourceId, quantity? }] }, options)`
  → reservation with `allocations`, `seats`, `warnings`
- `updateReservation(id, { version, …details, startAt?, endAt?, items? }, options)`
- `setReservationStatus(id, { version, status }, options)` → 409 `RESERVATION_NOT_DUE`
  (no-show before the start) or `RESERVATION_ENDED` (seating after the end)
- `getReservation(id, options)`,
  `listReservations({ businessId, branchId, from, to }, options)`
- `getAvailability({ businessId, branchId, startAt, endAt }, options)` →
  `resources[]` with `available`, `offeredSeats`, `reason`

Not idempotent yet: a double submit makes two reservations when both fit; the
staff screen holds a submit lock.

`listResourceBlocks({ businessId, branchId }, options)` returns the blocks still
in force. `listBranches({ businessId }, options)` (`application/branch-options.js`)
returns the active Branches a booking screen can use.

**Walk-in queue** (`application/queue-service.js`, module `walkInQueue`)
- `issueQueueTicket({ businessId, branchId, partySize, callingName, phone? }, options)`
  → ticket with `ahead` and `publicToken` (returned once; only its hash is stored)
- `listQueueTickets({ businessId, branchId }, options)` — today's tickets plus
  tickets still open from earlier days
- `setQueueTicketStatus(id, { version, status }, options)` — 409 `TICKET_CHANGED`
  or `TICKET_TRANSITION_REFUSED`; a caller may pass its own transaction as `db`,
  which is how table seating can mark a ticket `SEATED`
- `getQueueBoard(scope)` → `{ current, recent, updatedAt }`, numbers only; the
  caller authorizes the scope
- `getTicketPlace(token)` → the customer's own number, status and count ahead

Numbers restart each Bangkok calendar day, per Branch.

**Queue displays** belong to identity
(`modules/identity/display-device-service.js`): an eight-digit code valid ten
minutes and once, then a random token; only hashes are stored; pairing attempts
and bad tokens are rate limited; revoking stops the screen on its next request.

**Holder moves**, for restaurant seating and the queue
(`application/allocation-service.js`). They do **not** check the viewer: call
`assertModuleAccess` first, then compose them with your own writes inside
`inBookingTransaction(db, async (tx) => …)`. `holderType` is `RESERVATION` or
`TABLE_SESSION`; `scope` is `{ tenantId, businessId, branchId }`.
- `allocate(tx, { scope, holderType, holderId, items, startAt, endAt })`
- `transferHolder(tx, { scope, from, to })` — seating moves, never duplicates
- `extendHolder(tx, { scope, holderType, holderId, endAt })` → never refused for a
  clash; returns `affectedReservationIds` and flags them
- `releaseHolder(tx, { scope, holderType, holderId })`

**Floor plan and seating reads and writes** (`application/floor-contract.js`),
for restaurant. No viewer check, same rule as holder moves; writers take `tx`.
- `listBranchResources(db, scope)`, `listLiveClaims(db, scope, from)` →
  current and future allocations and blocks (publish refuses to remove a
  resource that has one), `listHolderAllocations(db, scope, holderType, ids)`,
  `listSeatable(db, scope, { from, to, serviceDay })`
- `writeResource(tx, { scope, id?, fields, actorId })` — publish registers the
  table, room and zone resources; restaurant validates the tree shape
- `markReservationSeated`, `completeSeatedReservation`; a queue ticket is
  marked seated through `setQueueTicketStatus`

**API routes** (thin handlers over the functions above):
`/api/booking/branches`, `/api/booking/resources[/{id}]`,
`/api/booking/resources/{id}/blocks`, `/api/booking/blocks`,
`/api/booking/blocks/{id}/end`, `/api/booking/service-hours`,
`/api/booking/availability`, `/api/booking/reservations[/{id}]`,
`/api/booking/reservations/{id}/status`, `/api/booking/queue-tickets[/{id}]`,
`/api/booking/displays`, `/api/booking/displays/{id}/revoke`,
`/api/businesses/{id}/preset`. Without a session, by token only:
`/api/display/pair`, `/api/display/queue`, `/api/display/ticket`.

**Screens:** `/booking`, `/booking/reservations`, `/booking/queue`,
`/booking/setup`, `/booking/displays`; public `/queue-display` and
`/queue-ticket`.

## Invariants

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
| 0.3.0 | 2026-12-26 | declared | Foundation: models, unapplied migration, FR-309 services and published contracts | uncommitted | Claude Sonnet 5.6 |
| 0.4.0 | 2026-12-26 | declared | FR-309 routes and screens; FR-310 queue, displays and customer ticket page | uncommitted | Claude Sonnet 5.6 |
| 0.5.0 | 2026-12-26 | declared | Floor contract for the restaurant floor plan and seating | uncommitted | Claude Sonnet 5.6 |
