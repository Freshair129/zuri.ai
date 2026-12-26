---
domain_id: DOM-SHIFTS
domain: shifts
modules:
  - shifts
owns_models:
  - ShiftPolicy
  - StaffWorkProfile
  - WorkPosition
  - ShiftTemplate
  - Shift
  - TimePunch
technical_owner: TD-SHIFTS
status: declared
version: "0.3.0"
created_at: "2026-12-26"
updated_at: "2026-12-27"
---

# Shifts domain charter

**Phase 1 implemented as now scoped** and merged to `main`: schedule, live board
and manager punch entry. The owner withdrew the PIN time clock on 2026-12-27
([change request](../../change-requests/booking/drop-pin-clock-20261227.md)); there
is no staff self-clock-in. Integrating an existing fingerprint scanner system is
open and undesigned, with no scanner model chosen and no punch import approved.
Migration
`20261227100000_staff_shifts.sql` is written and not applied. The module switch
`shifts` is off by default. The lane is declared by
[ADR-132](../../decisions/ADR-132-SHIFTS-DOMAIN-AND-CLOCK-ONLY-STAFF-PIN.md).

## Mission

Answer who is planned to work, who is actually here, who is next, and how much
time was worked. It serves any Business type and sits under the team and people
menu.

## Records

`ShiftPolicy` (per Branch), `StaffWorkProfile` (per person in a Business),
`WorkPosition`, `ShiftTemplate`, `Shift`, `TimePunch`. Later, not built:
`ShiftPlacement`, `ShiftRequest`, `LeaveRequest`.

## Contracts

- Routes under `/api/shifts`: schedule, publish, copy week, board, setup and
  manager punch. All need a signed-in person.
- Services in `src/modules/shifts/application/` are the only writers.
- Permission `shifts.manage` is named and granted by no role, so only an OWNER
  manages until the identity role review.

## Not owned

| Concept | Owner | How shifts uses it |
|---|---|---|
| `Employment` | project-manager (`people` module) | reads through a contract |
| `Person`, PIN, roles, Sessions, devices | identity | reads the signed-in person; no PIN use |
| Cash-drawer round, sales, money | commerce | none; kept separate |
| Zones, rooms, tables | booking, restaurant | refers by id in a later phase |
| Pay, tips | none; out of scope | not built |
| Project capacity (`workforce` candidate) | project-manager | may later read available hours |

## Invariants

- Live status is computed from the schedule, punches and server time.
- Actual times are never overwritten; a correction is a new punch with a reason.
- One person has no overlapping shifts in a Business.
- A shift or a position grants no system access.
- Draft shifts and others' lateness are not visible to staff; public displays read
  no shift data.

## Requirements

[FR-315](../../requirements/FR-315.md) (schedule and live board) and
[FR-316](../../requirements/FR-316.md) (manager punch entry; its PIN clock is
withdrawn, the title is kept as the pinned subject). Both rows read `planned` in
the registry, which records no delivery state.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 0.1.0 | 2026-12-26 | declared | Lane declared by ADR-132; nothing implemented | uncommitted | Claude Sonnet 5.6 |
| 0.2.0 | 2026-12-26 | declared | Six models, schedule, live board and manager punch entry; clock PIN not built | uncommitted | Claude Sonnet 5.6 |
| 0.3.0 | 2026-12-27 | declared | PIN time clock withdrawn by the owner; scanner integration open | uncommitted | Claude Sonnet 5.6 |
