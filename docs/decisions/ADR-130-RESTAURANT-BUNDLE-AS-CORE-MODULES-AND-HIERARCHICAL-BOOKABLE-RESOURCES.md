---
id: ZAI:ADR-130
title: A restaurant is one core plus per-Business modules, with hierarchical bookable resources
version: "1.2.0"
status: accepted
created_at: "2026-12-26"
last_update: "2026-12-26"
author: Claude Sonnet 5.6
superseded_by: null
approval_scope: direction-and-phase-0-documentation-only-no-code-no-schema-no-migration-screens-pending-owner-approval
approved_on: "2026-12-26"
approved_by: "Owner message in the Claude Code session chat on 2026-12-26 (direction); data model decided by Opus under the owner's delegation, not a human approval"
attributes:
  doc_type: architecture-decision
  domain: booking
  scope: "Packaging of a restaurant product on the shared core, the new booking and restaurant domains, and the bookable-resource model including its hierarchy"
relations:
  - type: relates_to
    target: ZAI:ADR-025
  - type: relates_to
    target: ZAI:ADR-069
  - type: relates_to
    target: ZAI:ADR-074
  - type: relates_to
    target: ZAI:FR-154
  - type: relates_to
    target: ZAI:FR-156
  - type: relates_to
    target: ZAI:FR-169
  - type: relates_to
    target: ZAI:FR-177
  - type: relates_to
    target: ZAI:FR-193
---

# ADR-130 — Restaurant bundle: one core, per-Business modules, hierarchical bookable resources

**Status:** Accepted direction on 2026-12-26. **Nothing in this ADR is implemented.**
No code, schema, migration or route exists for it.

## Authority

- **Owner (chat, 2026-12-26), verbatim:** "อันนี้ก็คือรวมถึงระบบห้องด้วยใช่ไหมบางร้านมีห้องอาหารให้จองมีห้องส่วนตัวหรือแม้กระทั่งโซนของร้านและกรณีที่เป็นแพ็กเกจเป็นขายบันเดิลเช่นมีการรวมห้องรวมโต๊ะเก้าอี้แล้วก็เซอร์วิสอื่นๆแล้วก็อาหารพวกนี้ก็สามารถไปปลูกสูตรเอาทีหลังทำ BOM เอาได้ถ้าไม่ต้องเพิ่มอะไรตรงนี้เพื่อให้ตรงนั้นได้ก็เริ่มเสร็จสุดได้เลยบันทึกเขียน ARD ด้วยนะ"
  It asks for bookable rooms, private rooms and whole zones; packages of room,
  tables, chairs, services and food, with the food/BOM part added later; and, if
  nothing blocks that, to proceed, with an ADR ("ARD" read as ADR). It approves
  the direction.
- **Data model (quantities and pools):** decided by Opus on 2026-12-26 under the
  owner's delegation. It is an agent decision, not a human approval, and the owner
  may change it.
- **Hierarchy, concurrency and record wording:** composed by the authoring agent
  from the direction above. Not separately shown to the owner.

## Context

The proposal [RESTAURANT-BUNDLE-PROPOSAL-20261226](../plans/RESTAURANT-BUNDLE-PROPOSAL-20261226.md)
(a candidate, not a source of truth) records the repository review and the market
survey. In short: per-Business switches exist (`Business.capabilitiesJson`,
FR-169, today only `physicalStock` and no API enforcement), but there is no model
for a table, room, reservation, queue or time-based availability; the ledger and
the asset register cannot answer "how many are free between 19:00 and 21:00".

## Decision

### 1. Packaging

One platform and one core (sales, payment, stock, customers, LINE, permissions).
Restaurant behaviour ships as **per-Business modules** that are off by default,
plus a **business-type preset** that turns a set of them on in one audited
transaction and can be changed later. A "plugin" means a module we build and
switch on, never third-party code. APIs check module, permission and Business
scope; hiding a menu is not a control. A module that is not built cannot be
enabled. Phase 1 modules: `reservations`, `walkInQueue`, `tableService`. Later:
`kitchenDisplay`, `selfOrdering`, `deliveryChannels`, `recipeConsumption`. Module
keys are draft names until the first code change registers them.

### 2. Two new domains

- **`booking`** (reusable by salons, clinics and others): bookable resources,
  their hierarchy, time-based availability, allocations, blocks, service hours,
  reservations and the walk-in queue. It stores no order and no money.
- **`restaurant`**: floor plan, seating session, kitchen station and kitchen
  ticket. It refers to resources in `booking` and orders in `commerce`.

`commerce` keeps menu prices, orders and payments; `inventory` keeps materials,
recipes and the stock ledger and holds no table or chair used in the venue;
`asset-management` keeps per-unit identity, condition and repair and is read only
through a contract; `identity` keeps roles, PINs and display devices. Boundaries
are in the [booking](../domains/booking/CHARTER.md) and
[restaurant](../domains/restaurant/CHARTER.md) charters. The `operations` slot
stays reserved.

### 3. Bookable resources

`BookableResource` carries `code`, `name`, `kind`
(`ZONE | ROOM | TABLE | EXTRA_SEAT | EXTRA_TABLE`), `parentResourceId?`,
`quantity`, `seatsPerUnit`, `maxExtraSeats` and `version`. It replaces the
proposal's free-text `zone` field: a zone is a resource.

**Two shapes, one table.**

| Shape | Kinds | `quantity` | Parent / children |
|---|---|---|---|
| Unique node | `ZONE`, `ROOM`, `TABLE` | always 1 | may form a tree: zone → room → table, or zone → table; same Business and Branch, no cycle |
| Pool | `EXTRA_SEAT`, `EXTRA_TABLE` | any count | **none**: no parent, no children, Branch-wide |

A pool is never a child, so booking a zone or a room never takes chairs from it
silently; a package or a reservation asks for extra chairs explicitly. A table's
own chairs are part of its `seatsPerUnit`. A node's offered seats are the sum of
its descendant tables' `seatsPerUnit`, or its own when it has no tables. The
extra-chair ceiling is the lower of the pool's free units and the summed
`maxExtraSeats` of the held tables.

**Availability is computed, never stored.** Intervals are half-open
`[start, end)`, so a booking ending at 21:00 does not collide with one starting at
21:00.

- **Pool:** minimum over the interval of `quantity − blocked − allocated`.
- **Unique node N:** free only when no other holder has an overlapping allocation
  on N, on any **ancestor** of N, or on any **descendant** of N. So booking a zone
  or private room takes everything under it, booking one table takes the whole
  parent out of sale for that interval, and **siblings stay free**.
- **Blocks** (`ResourceBlock`: damage, repair, closure) apply to the node and its
  descendants. A block on a descendant (one broken table in a room) does **not**
  forbid booking the parent: it lowers the offered seats and warns staff.
  Existing reservations hit by a block are flagged and never cancelled
  automatically.

**Holders.** One `Reservation` (or later one `TableSession`) holds **many**
allocations that succeed or fail together. One holder never holds both a node and
its descendant (the ancestor already covers it). On seating, allocations move to
the session; none are duplicated.

**Re-parenting** a node is refused while it or its descendants have current or
future allocations.

### 4. Concurrency

One transaction per reservation change:

1. Collect every requested resource **and all of its ancestors**; de-duplicate.
2. Write-lock those rows with an unconditional `version` increment, in one global
   order: **depth ascending (roots first), then `id` ascending**.
3. Re-read the parent chain (retry if it changed), then run the overlap and pool
   sums, then insert all allocations or reject all.

Why ancestors only: booking a descendant always bumps the requested ancestor too,
so a parent booking and a child booking meet on the parent row without the parent
having to lock its whole subtree. Two sibling tables also share the zone row, so
they serialise for a moment and both succeed. This is why the increment is
unconditional: a stale-version predicate (the pattern in
`asset-lifecycle-service.js`, where the loser fails) would refuse valid sibling
bookings. It relies on PostgreSQL row locks under Read Committed. **This design is
untested**; the two-devices tests in the proposal are phase 1 acceptance.

### 5. Worked example

Branch: zone `Z1` (terrace) with tables `T1`, `T2`; zone `Z2` (upstairs) with
private room `R1` holding tables `P1` (8 seats) and `P2` (6 seats). Extra-chair
pool `C`: quantity 10, 2 blocked as broken.

| Step | Request (interval) | Rows locked, in order | Result |
|---|---|---|---|
| 1 | `P1` 18:00–20:00 | Z2, R1, P1 | accepted |
| 2 | `R1` 19:00–21:00 | Z2, R1 | **refused**: descendant `P1` is held |
| 3 | `P2` 19:00–21:00 | Z2, R1, P2 | accepted: sibling of `P1` |
| 4 | `Z2` 20:00–22:00 | Z2 | **refused**: descendant `P2` is held until 21:00 |
| 5 | `R1` 21:00–23:00 + 4 chairs | (C, Z2 — both depth 0, by id), R1 | accepted: `P2` ends 21:00; `C` 8 usable, 4 free left |
| 6 | `P2` 21:30–22:30 | Z2, R1, P2 | **refused**: ancestor `R1` is held |
| 7 | `T1` 21:30–22:30 | Z1, T1 | accepted: other tree |

At the same instant, one device booking `R1` and another booking `P2` for
overlapping times both lock `Z2` then `R1` first; the second waits, re-reads and
is refused.

### 6. Packages are deferred and nothing else is needed for them now

Phase 1 needs only that one `Reservation` holds many allocations (and each
allocation a quantity). Later, additively:

- the package is a sellable `SERVICE` `Product` (price and sale in `commerce`);
- its **resource** part is `ServiceResourceRequirement` (already listed as later),
  expanded into allocations on the reservation;
- its **food and service** part is a package item list;
- **ingredient consumption** uses `ProductRecipe` per food item.

`ProductRecipe` must not describe rooms, tables or chairs: its lines are consumed
from stock (FR-177 kitting issues them), while a chair is returned.

**What exists today.** `ProductBundle` + `ProductBundleItem` (FR-154,
`/api/inventory/bundles`) is a named list of products and quantities with an
optional `totalPrice` and an "available sets" figure from on-hand stock. It is not
itself a `Product`, sales order lines carry no bundle reference, and it has no
resource or time part. `ProductRecipe` (FR-156) is a bill of materials of one
output product; `KittingWorkOrder` (FR-177) consumes it to produce finished stock
(FR-176 is customization, not kitting). Neither is a package sale. `ProductBundle`
is a candidate for the package item list, to be decided when packages are built;
kitting is not reusable for a sale-time package.

### 7. Staff on duty per zone (phase 1)

Added on the owner's later message the same day, relayed by the lead session:
"แสดงพนักงานที่อยู่ประจำโซนด้วยได้ไหม ปกติเค้าทำกันไหม". The owner asked for it;
the design below is the lead's and the authoring agent's, not separately approved.

`FloorStaffAssignment` (owned by `restaurant`) is one assignment for one shift:
`branchId`, `serviceDay`, `startAt`/`endAt` (half-open, may cross midnight),
`resourceId` (a `ZONE`, `ROOM` or `TABLE`, never a pool), `personId`. It is not a
field on the zone.

- One resource may have several staff and one person several resources. The same
  person on the same resource may not have overlapping intervals.
- **Inheritance:** at a given instant a resource shows its own assignments; if it
  has none at that instant it shows those of the nearest ancestor that has some.
- It **never** changes availability, booking or anyone's permissions.
- Only a Person with an `ACTIVE` `Employment` (FR-193) in the Business, whose
  `Employment.branchId` is empty or this Branch, can be assigned. No login or
  Membership is needed. An assignment of someone later on leave or ended is not
  shown as on duty.
- `Person` stays with `identity` and `Employment` with the `project-manager` lane
  (`people` module). `restaurant` reads them through a narrow contract returning
  only `personId` and `displayName` of assignable staff: the People directory
  itself requires the `people` domain grant, which floor staff need not have.
- The staff-facing floor plan shows display names. The queue display and every
  customer-facing page show none.
- Who may assign (Business OWNER at least; a manager or host role later) is part
  of the pending identity role review.
- Out of scope: attendance, shift scheduling and tips.

## Alternatives considered

| Alternative | Why not |
|---|---|
| Separate restaurant application | Duplicates sales, payment, stock, customers and permissions; many Thai venues mix food, retail and booking. |
| Third-party plugin marketplace | Runs outside code against the Business's data; no need identified. |
| Fixed mode per business type (modules cannot be mixed) | A venue that serves food and sells gifts could not have both. |
| Tables and chairs as stock | Stock says 10 chairs all night although all are in use at 19:00; `StockReservation` has no usage interval. |
| Tables and rooms as `SERVICE` products only | Service products have no quantity, so capacity is unknown. |
| Asset register only | One row per unit, no time-based customer allocation. |
| Zone as a text field (proposal 0.2.0) | Cannot be booked and cannot block its tables. |
| Many-to-many resource composition instead of a tree | Allows a table in two rooms; no need identified, and the lock order gets harder. |
| Materialised per-slot availability rows | Needs a slot size and a second copy of truth that drifts. |
| Lock only the requested resources | Parent and child bookings would not meet on any row and could both succeed. |
| A fixed staff field on the zone | Changes every shift, allows one person only and loses history. |
| Staff as bookable resources | Assignment must not change availability; staff schedules are a later, separate need. |
| Assignment owned by `booking` or by the People lane | It never affects availability, and the HR record should not learn floor resources. |
| Serializable isolation or a Branch-wide lock | Works, but serialises or retries every booking in the Branch; revisit if the ancestor locks prove wrong. |

## Consequences

- Two new domains with charters and no `src/modules/` folder until phase 1 code.
- Phase 1 includes the hierarchy from the first migration, so zones and rooms need
  no later data conversion.
- Booking one table removes its room and zone from sale for that interval. A venue
  that wants a zone to be only a label books tables and never the zone.
- A combination of tables that cross rooms is a multi-allocation reservation, not
  a new resource.
- Tenants on SQLite (dev/test) serialise writers, so the race tests must run on
  PostgreSQL to mean anything.
- New roles (host, server, kitchen), PIN allowlists and `DisplayDevice` need a
  reviewed identity change before code.
- Screens: the owner approved the
  [phase 1 mockup](../architecture/restaurant-bundle/phase1-mockup-20261226.html)
  in chat on 2026-12-26
  ([change request](../change-requests/booking/restaurant-floor-editor-and-shifts-20261226.md)).
- The floor plan editor is decided in
  [ADR-131](ADR-131-FLOOR-PLAN-EDITOR-ONE-PLAN-TWO-VIEWS.md); it was not part of
  this ADR.
- Attendance and shift scheduling, out of scope for section 7, are decided in
  [ADR-132](ADR-132-SHIFTS-DOMAIN-AND-CLOCK-ONLY-STAFF-PIN.md).
- **Open, not decided here:** deposit (recommended default: off; staff verify
  money) and extra-seat or room pricing (recommended default: free in phase 1;
  charged later as a `SERVICE` product).

## Verification

Phase 0 is documentation only: `npm run govern`. Phase 1 acceptance adds the race
and interval tests listed in the proposal section 10, including parent-versus-child
and sibling races.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.0.0 | 2026-12-26 | accepted | Direction, domains, hierarchical resource model, packages deferred | uncommitted | Claude Sonnet 5.6 |
| 1.1.0 | 2026-12-26 | accepted | Section 7: per-shift staff assignment on zones, rooms and tables | uncommitted | Claude Sonnet 5.6 |
| 1.2.0 | 2026-12-26 | accepted | Records mockup approval; points to ADR-131 and ADR-132 | uncommitted | Claude Sonnet 5.6 |
