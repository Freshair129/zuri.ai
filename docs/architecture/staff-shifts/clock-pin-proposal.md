---
id: ZAI:STAFF-SHIFTS-CLOCK-PIN-PROPOSAL-20261226
title: Clock PIN and venue tablet proposal for identity review
version: "1.0.0"
status: approved
approved_on: "2026-12-26"
source_of_truth: false
created_at: "2026-12-26"
last_update: "2026-12-27"
author: Claude Sonnet 5.6
doc_type: architecture
attributes:
  doc_type: architecture
  domain: shifts
relations:
  - type: relates_to
    target: ZAI:ADR-132
  - type: relates_to
    target: ZAI:ADR-127
---

# Clock PIN and venue tablet: proposal for identity review

**Approved** by the owner in chat on 2026-12-26, as proposed
([change request](../../change-requests/booking/clock-pin-approval-20261226.md)).
This is a chat approval of the design, not a human review of any code. It answers
the three
questions [ADR-132](../../decisions/ADR-132-SHIFTS-DOMAIN-AND-CLOCK-ONLY-STAFF-PIN.md)
leaves open before [FR-316](../../requirements/FR-316.md) can be built.

## 1. What authenticates the venue tablet

**Recommended: an enrolled clock device, not a Session.** An OWNER signs in on the
tablet with a password or passkey and enrolls it for one Branch. The server keeps
a hash of a random device token; the tablet holds the token in an HttpOnly,
SameSite=Strict cookie limited to the clock routes; the OWNER signs out. The token
allows two things only: list the names that have a shift now or soon in that
Branch, and record one punch with that person's PIN. It reads no schedule,
lateness, sales or contact data. The OWNER sees enrolled tablets with last use and
revokes any of them; disabling the module revokes all.

| Alternative | Why not |
|---|---|
| The locked POS counter Session of ADR-127 | Ties clocking to a cashier's sign-in and to a till; a kitchen may have none. |
| A shared staff login on the tablet | A shared secret, with whatever that account can read. |
| PIN only, open URL | Anyone on the internet could guess PINs and punch from home. |

A device token proves the tablet, not that the tablet is in the venue. A tablet
taken home still works until revoked; the unusual-punch list is the check.

## 2. Who sets the PIN of a person with no login

**Recommended: the person chooses it themselves with a one-time activation code.**
An OWNER (password or passkey Session) issues a code for one person. It is shown
once, stored hashed, expires after 15 minutes, works once and only on an enrolled
tablet of that Business. The person enters it and types a new PIN twice. Nobody
else learns the PIN. A reset is a new code.

Two rules are required to keep this from widening access:

- A code is issued only for a person with **no login**. A person with a login sets
  their own PIN with their password, or an OWNER sets it, exactly as ADR-127 says.
- A PIN created by activation is marked **clock-only and can never unlock POS**.
  If the person later becomes a cashier, a new PIN is set under ADR-127.

Manager-issued codes wait for the shift-manager role review.

## 3. How ADR-127 PIN deletion applies to non-cashiers

| ADR-127 rule | For a clock PIN of a non-cashier |
|---|---|
| Password reset deletes the person's PINs | Applies when there is a login. Without one, the reset is a new activation code. |
| A PIN set by someone else is deleted when the holder becomes OWNER | Applies to PINs set or activated through another person's code. |
| PINs a person set for others are deleted when that person stops being OWNER | Applies to the issuer of a code. This can block clocking for several people, so the OWNER screen must list who needs a new code. |
| Conditions re-checked at use and listing | Applies, with the authority check being an ACTIVE Employment instead of a cashier permission. |

Added for non-cashiers: the PIN is unusable, and deleted, when the Employment is
no longer ACTIVE or the person is erased. It stays out of backup export, like
`StaffPosPin`.

## 4. Rate limiting

The tablet is unattended, so ADR-127's limits are the floor.

- Per person: the existing shared budget, 5 failures then blocked. An OWNER can
  clear it from the shift screen (needed: a block at the clock also blocks POS).
- Per person per day: 20 failures, not reset by a successful entry. ADR-127 has
  no daily cap; a clock tablet should.
- Per device: 10 consecutive failures pause the tablet for 15 minutes; 30 in a day
  revoke it.
- Activation code: at least 8 digits, 5 wrong entries burn it, and the tablet
  limits above also count them.
- Per source address: the existing API rate limit on the clock routes.
- Every wrong entry is audited with the person and the device, never the PIN.

## 5. Punch safety

Already in place for manager entry and to be reused: a request key so a repeated
press records once, a per-person write lock so two devices cannot both clock in,
server time, and append-only rows. A tablet punch needs a new method value and no
reason.

## 6. Decisions asked of the owner

1. Enrolled clock device as in section 1.
2. Self-chosen PIN by activation code, never valid for POS, as in section 2.
3. The daily and per-device limits in section 4.
4. Whether a PIN may also be activated through LINE later (D2 says tablet first).

**Answers (2026-12-26):** 1 to 3 approved as proposed. 4: LINE activation is
later; the tablet comes first.

## 7. Choices made while building the backend (not shown to the owner)

- A wrong activation code cannot be attributed to one code, so it counts against
  every live code of the tablet's Business; each is burnt at five. Someone at the
  tablet can therefore burn other people's codes, and the OWNER issues new ones.
- No code for an OWNER, or for a cashier without a login (a clock-only PIN would
  replace the PIN that opens the POS).
- An actively employed non-cashier **with** a login sets their PIN the ADR-127
  way, in a Business with shifts on; that PIN is clock-only. Without this they
  could never clock.
- "Now or soon": a published shift of the Branch that starts within 60 minutes
  (or the venue's early clock-in, if longer) and has not ended, or one the person
  is still clocked in on, up to 24 hours after its end. No clock-in after the end.
- A day is the Asia/Bangkok calendar day. The daily count includes clock entries
  only; POS behaviour is unchanged.
- The clock-only PIN is also deleted while the Employment is `ON_LEAVE`.
- A tablet stays enrolled if its enrolling OWNER later loses ownership; any OWNER
  can revoke it. Enrolment does not sign the OWNER out by itself: the screen does.
- The name list shows no punch state. The screen offers every punch type and the
  server refuses a wrong order after the PIN.
- `identity` does not read `Employment` (ADR-078 D1). `shifts` tells it who is
  active. Employment still grants no sign-in, scope or permission; it only allows
  a clock-only PIN.
- A PIN punch has no reason; the tablet id is kept in its audit event.

`ZURI_PIN_PEPPER` must be provisioned where this runs; applying migrations and
provisioning are separate operator steps.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 0.1.0 | 2026-12-26 | draft | First proposal for identity review | uncommitted | Claude Sonnet 5.6 |
| 1.0.0 | 2026-12-27 | approved | Owner chat approval of 2026-12-26 recorded; backend build choices added | uncommitted | Claude Sonnet 5.6 |
