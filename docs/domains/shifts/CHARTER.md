---
domain_id: DOM-SHIFTS
domain: shifts
modules:
  - shifts
owns_models: []
technical_owner: TD-SHIFTS
status: declared
version: "0.1.0"
created_at: "2026-12-26"
updated_at: "2026-12-26"
---

# Shifts domain charter

**Planned, not implemented.** No module, model, route or UI exists. The lane is
declared by [ADR-132](../../decisions/ADR-132-SHIFTS-DOMAIN-AND-CLOCK-ONLY-STAFF-PIN.md);
`owns_models` stays empty until a migration adds them.

## Mission

Answer who is planned to work, who is actually here, who is next, and how much
time was worked. It serves any Business type and sits under the team and people
menu.

## Planned records

Phase 1: `ShiftPolicy`, `StaffWorkProfile`, `WorkPosition`, `ShiftTemplate`,
`Shift`, `TimePunch`. Later: `ShiftPlacement`, `ShiftRequest`, `LeaveRequest`.

## Not owned

| Concept | Owner | How shifts uses it |
|---|---|---|
| `Employment` | project-manager (`people` module) | reads through a contract |
| `Person`, PIN, roles, Sessions, devices | identity | PIN check for a punch only |
| Cash-drawer round, sales, money | commerce | none; kept separate |
| Zones, rooms, tables | booking, restaurant | refers by id in a later phase |
| Pay, tips | none; out of scope | not built |
| Project capacity (`workforce` candidate) | project-manager | may later read available hours |

## Invariants (planned)

- Live status is computed from the schedule, punches and server time.
- Actual times are never overwritten; a correction is a new punch with a reason.
- One person has no overlapping shifts in a Business.
- A shift, a position or a clock PIN grants no system access.
- Draft shifts and others' lateness are not visible to staff; public displays read
  no shift data.

## Requirements

[FR-315](../../requirements/FR-315.md) (schedule and live board) and
[FR-316](../../requirements/FR-316.md) (time clock and clock PIN). Both planned.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 0.1.0 | 2026-12-26 | declared | Lane declared by ADR-132; nothing implemented | uncommitted | Claude Sonnet 5.6 |
