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

**Phase 1 partly implemented**: schedule, live board, manager punch entry and the
backend of the venue clock tablet
([approved design](../../architecture/staff-shifts/clock-pin-proposal.md)). The
tablet screens and the unusual-punch list are not built. Migrations
`20261227100000_staff_shifts.sql` and `20261228100000_clock_pin.sql` are written;
this repository records no application of them. The module switch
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
- `/api/shifts/clock-devices`, `clock-codes` and `clock-pins` are the OWNER's
  tablet and PIN administration. `/api/clock/{names,activate,punch}` take only the
  tablet's device cookie. Their identity logic lives in `identity`
  (`clock-device-service.js`, `clock-pin-service.js`); the punch is written here
  (`clock-service.js`).
- Services in `src/modules/shifts/application/` are the only writers.
- Permission `shifts.manage` is named and granted by no role, so only an OWNER
  manages until the identity role review.

## Not owned

| Concept | Owner | How shifts uses it |
|---|---|---|
| `Employment` | project-manager (`people` module) | reads through a contract |
| `Person`, PIN, roles, Sessions, devices | identity | PIN check for a punch only |
| Cash-drawer round, sales, money | commerce | none; kept separate |
| Zones, rooms, tables | booking, restaurant | refers by id in a later phase |
| Pay, tips | none; out of scope | not built |
| Project capacity (`workforce` candidate) | project-manager | may later read available hours |

## Invariants

- Live status is computed from the schedule, punches and server time.
- Actual times are never overwritten; a correction is a new punch with a reason.
- One person has no overlapping shifts in a Business.
- A shift, a position or a clock PIN grants no system access.
- Draft shifts and others' lateness are not visible to staff; public displays read
  no shift data.

## Requirements

[FR-315](../../requirements/FR-315.md) (schedule and live board) and
[FR-316](../../requirements/FR-316.md) (time clock and clock PIN). Both stay `planned` in
the registry: FR-316 has manager entry and the tablet backend, no screen.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 0.1.0 | 2026-12-26 | declared | Lane declared by ADR-132; nothing implemented | uncommitted | Claude Sonnet 5.6 |
| 0.2.0 | 2026-12-26 | declared | Six models, schedule, live board and manager punch entry; clock PIN not built | uncommitted | Claude Sonnet 5.6 |
| 0.3.0 | 2026-12-27 | declared | Venue clock tablet backend: device, clock-only PIN, punch | uncommitted | Claude Sonnet 5.6 |
