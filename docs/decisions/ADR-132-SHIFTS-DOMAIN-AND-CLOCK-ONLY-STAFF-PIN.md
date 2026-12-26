---
id: ZAI:ADR-132
title: Staff shifts are their own shifts domain, with a clock-only PIN that opens nothing
version: "1.1.0"
status: accepted
created_at: "2026-12-26"
last_update: "2026-12-27"
author: Claude Sonnet 5.6
superseded_by: null
approval_scope: recommended-answers-to-D1-D9-only-documentation-only-no-code-no-schema-no-migration-no-secret-provisioning
approved_on: "2026-12-26"
approved_by: "Owner chat answer of 2026-12-26, relayed by the lead session; see the change request. Design detail below was not shown to the owner"
attributes:
  doc_type: architecture-decision
  domain: shifts
  scope: "Shift schedule, live shift board, time punches, clock-only PIN amendment to ADR-127"
relations:
  - type: relates_to
    target: ZAI:ADR-127
  - type: relates_to
    target: ZAI:ADR-130
  - type: relates_to
    target: ZAI:FR-193
  - type: relates_to
    target: ZAI:FR-312
---

# ADR-132 — Shifts domain and clock-only staff PIN

**Status:** Accepted on 2026-12-26. Schedule, board and manager entry are built;
the clock PIN backend is built (see the amendment below); no clock screen exists.
No migration is applied by this repository.

## Authority

The owner approved the recommended answers to D1 to D9 of the
[proposal](../architecture/staff-shifts/proposal.md) in chat on 2026-12-26
([change request](../change-requests/booking/restaurant-floor-editor-and-shifts-20261226.md)).
The record model, the PIN design detail and the legal notes were not shown to the
owner.

## Approved decisions

| # | Decision |
|---|---|
| D1 | Phase 1 is schedule, live shift board, PIN and manager entry on behalf. |
| D2 | Clock in on the venue's tablet first; LINE later. |
| D3 | Personal PIN, venue device and a manager list of unusual punches. No face or finger scan; a photo only if a real problem appears. |
| D4 | 5 minutes grace, then lateness counts from the shift start; the venue can change it. |
| D5 | Lateness is visible to managers and the person only; colleagues see "not started". |
| D6 | A swap needs the colleague to accept and then a manager to approve. |
| D7 | Someone without a shift needs a manager to create an extra shift before clocking in. |
| D8 | Keep time records at least 2 years after that pay period is paid; legal advice to confirm the deletion date. |
| D9 | A new domain `shifts`, shown under the team and people menu. |

## Decisions

1. **A core domain, not a restaurant feature.** Any Business can use it. Its
   boundaries are in the [charter](../domains/shifts/CHARTER.md). `Employment`
   stays with the `people` module in `project-manager` and is read through a
   contract.
2. **Records (draft names).** `ShiftPolicy`, `StaffWorkProfile`, `WorkPosition`,
   `ShiftTemplate`, `Shift`, `TimePunch`; later `ShiftPlacement`, `ShiftRequest`,
   `LeaveRequest`. One `Shift` row is one person's shift (empty person: open
   shift). Times are stored in UTC and shown in the Branch time zone.
3. **Status is computed** from the schedule, the punches and server time, and is
   not stored. Actual times are never overwritten: a correction is a new punch
   with a reason and the editor. "Absent" needs a manager's confirmation and a
   missing clock-out is never guessed. A shift across midnight belongs to its
   start day. One person cannot hold overlapping shifts, across Branches too.
4. **Separate from the cash-drawer round.** The "shift" closed at the till is a
   money record of `commerce` (call it the cash round). `shifts` stores no money;
   clocking in neither opens nor closes a cash round, and closing one records no
   time punch. No table is shared.
5. **No payroll, tips or automatic scheduling.** Late minutes are shown; no pay
   deduction is calculated. Labour-law checks are warnings, not a compliance
   guarantee.
6. **Permissions.** A "shift manager" role is needed and goes through the identity
   role review. Holding a shift or a position grants no access. A manager cannot
   approve their own request or correct their own time; an OWNER does, and an
   OWNER's own correction is audited. Until `BRANCH` scope is enforced a manager
   sees every Branch of the Business, so phase 1 suits a single-Branch venue.

## Amendment to ADR-127: clock-only PIN

[ADR-127](ADR-127-POS-SCREEN-LOCK-AND-STAFF-PIN.md) lets a PIN work only against
a live locked counter, for a person who is a cashier of the Business. Kitchen and
temporary staff are not cashiers, so phase 1 adds a second, narrower use:

- Any person with an `ACTIVE` `Employment` in the Business can have the PIN and use
  it to record one time punch (in, break, out). No cashier or stock permission and
  no Membership is needed.
- A clock PIN entry **never** creates, unlocks or changes a Session, never sets a
  cookie that another route accepts, and grants no permission. It cannot call the
  sale APIs. Unlocking the POS is not clocking in.
- For a person who is also a cashier it is the same PIN, and the existing hashing,
  pepper, attempt reservation, person block and audit of wrong attempts apply,
  with one shared attempt budget.
- Everything else in ADR-127 is unchanged for POS unlock.

The shared budget means wrong entries at the clock can block someone's POS unlock;
a manager or owner must be able to clear it quickly.

**Open before code (needs identity review):** what authenticates the venue tablet
that sends a punch (it must not rely on the PIN alone); who sets and resets the
PIN of a person without a login, given that ADR-127 requires a password or passkey
Session for that and a manager-issued temporary code is only a proposal; and how
the ADR-127 rules that delete PINs apply to non-cashiers.

## Amendment 2026-12-27: the identity review answers

The owner approved the
[clock PIN proposal](../architecture/staff-shifts/clock-pin-proposal.md) in chat on
2026-12-26
([change request](../change-requests/booking/clock-pin-approval-20261226.md)). This
closes the three questions left open above.

- **The tablet** is an enrolled clock device (`ClockDevice`), not a Session. An
  OWNER on a password or passkey Session enrolls it for one Branch. The server
  keeps a hash of a random token; the tablet holds it in an HttpOnly,
  SameSite=Strict cookie limited to `/api/clock`. It lists names with a shift now
  or soon and records one punch with the person's PIN. Turning `shifts` off
  revokes every tablet.
- **A person with no login** chooses their own PIN with a one-time activation code
  (`StaffPinActivation`, 8 digits, 15 minutes, hashed). That PIN is clock-only and
  never unlocks POS. LINE activation is later.
- **Deletion** follows section 3 of the proposal.
- **Limits** follow section 4: 5 failures per person (shared with POS), 20 per
  person per day, 10 in a row pause a tablet for 15 minutes and 30 in a day revoke
  it, and a code is burnt at 5 wrong entries.

Section 7 of the proposal lists the choices made while building.

## Relation to staff on duty per zone

[FR-312](../requirements/FR-312.md) keeps per-shift zone assignment in
`restaurant`. The proposal would later keep "who is where" in `shifts`
(`ShiftPlacement`). Phase 1 of `shifts` includes no zones, so both stand;
**which one is the single source of truth is not decided** and must be settled
before they are connected.

## Alternatives considered

| Alternative | Why not |
|---|---|
| Put it in the `people` module | `project-manager` is already large (D9). |
| Name it `workforce` | A project capacity candidate already uses that name and API path. |
| Give kitchen staff POS permission so they can use the PIN | Grants selling and stock rights they do not need. |
| A separate second PIN | Two secrets to remember and reset. |
| Biometric clocking | Sensitive personal data under PDPA (D3). |

## Consequences

- Needs, before code: the identity review above, a PIN migration, and
  `ZURI_PIN_PEPPER` on each system that uses it. Applying migrations and
  provisioning the secret are separate operator steps.
- A shared PIN can still be told to a friend; the unusual-punch list helps a
  manager check and does not prevent it.
- Staff must be told what is recorded, why and for how long before use; the legal
  basis and the labour-law values are unverified and need legal advice.

## Verification

Documentation only: `npm run govern`. Phase 1 acceptance: statuses at minute 0, 4,
5 and across midnight; two devices clocking the same person in produce one punch;
two managers cannot create overlapping shifts; a clock PIN cannot call a sale API;
staff cannot read drafts or others' lateness; a queue display cannot read shift
data. Requirements: [FR-315](../requirements/FR-315.md),
[FR-316](../requirements/FR-316.md), both planned.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.0.0 | 2026-12-26 | accepted | Shifts domain, D1-D9, clock-only PIN | uncommitted | Claude Sonnet 5.6 |
| 1.1.0 | 2026-12-27 | accepted | Identity review answered: clock device, activation code, limits | uncommitted | Claude Sonnet 5.6 |
