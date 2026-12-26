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
  scope: "Shift schedule, live shift board, time punches; clock-only PIN amendment to ADR-127 withdrawn"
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

**Status:** Accepted on 2026-12-26, amended on 2026-12-27 (the title predates the
amendment). The schedule, live
board and manager punch entry are on `main`; their migration is written and not
applied. **The PIN time clock is withdrawn and will not be built.**

## Amendment 2026-12-27: no PIN time clock

The owner said in chat
([change request](../change-requests/booking/drop-pin-clock-20261227.md), English
translation): "Time attendance is mostly already connected to fingerprint scanner
systems; we do not want the PIN system."

- **D1** is now schedule, live shift board and manager entry on behalf, with no PIN.
- **D3** falls with the PIN: there is no personal PIN or venue clock device. D3 had
  excluded face and finger scanning **by us**; the owner now points to scanner
  systems that venues already run. How one would be integrated is **open and
  undesigned**, no scanner model is chosen, and importing punches is neither
  approved nor promised.
- **D2** (clock in on the venue's tablet first, LINE later) described PIN
  self-entry and no longer applies. No replacement way for staff to clock in is
  decided. This reading follows from the decision; the owner did not name D2.
- The **clock-only PIN amendment to ADR-127** is withdrawn. The POS screen lock and
  its per-person PIN are unchanged.
- Manager entry of punches, already built, is unchanged.

## Authority

The owner approved the recommended answers to D1 to D9 of the
[proposal](../architecture/staff-shifts/proposal.md) in chat on 2026-12-26
([change request](../change-requests/booking/restaurant-floor-editor-and-shifts-20261226.md)).
The record model, the PIN design detail and the legal notes were not shown to the
owner.

## Approved decisions

| # | Decision |
|---|---|
| D1 | Phase 1 is schedule, live shift board and manager entry on behalf. ~~PIN.~~ (amended 2026-12-27) |
| D2 | ~~Clock in on the venue's tablet first; LINE later.~~ Withdrawn 2026-12-27 with the PIN clock. |
| D3 | A manager list of unusual punches. ~~Personal PIN, venue device.~~ We build no face or finger scan; integrating a venue's existing fingerprint scanner system is open and undesigned (amended 2026-12-27). |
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

## Amendment to ADR-127: clock-only PIN (withdrawn 2026-12-27)

The 1.0.0 text added a second, clock-only use of the staff PIN for any actively
employed person. It is withdrawn and was never implemented. ADR-127 governs POS
unlock exactly as before. The open identity-review questions (venue tablet
authentication, PINs for people without a login, PIN deletion for non-cashiers)
lapse with it.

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
| Biometric clocking built by us | Sensitive personal data under PDPA (D3). |

## Consequences

- There is no staff self-clock-in: punches are entered by a manager until a
  further decision.
- A fingerprint scanner integration would need its own requirement, design and
  PDPA review.
- Staff must be told what is recorded, why and for how long before use; the legal
  basis and the labour-law values are unverified and need legal advice.

## Verification

Documentation: `npm run govern`. Phase 1 acceptance: statuses at minute 0, 4, 5
and across midnight; two managers cannot create overlapping shifts; staff cannot
read drafts or others' lateness; a queue display cannot read shift data.
Requirements: [FR-315](../requirements/FR-315.md),
[FR-316](../requirements/FR-316.md) (manager entry only).

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.0.0 | 2026-12-26 | accepted | Shifts domain, D1-D9, clock-only PIN | uncommitted | Claude Sonnet 5.6 |
| 1.1.0 | 2026-12-27 | accepted | PIN time clock and clock-only PIN withdrawn by the owner; scanner integration open | uncommitted | Claude Sonnet 5.6 |
