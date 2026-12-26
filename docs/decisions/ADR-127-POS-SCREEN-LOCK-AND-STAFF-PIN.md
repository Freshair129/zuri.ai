---
id: ZAI:ADR-127
title: POS screen lock and staff PIN on the persisted Session
version: "1.2.0"
status: accepted
created_at: "2026-12-25"
last_update: "2026-12-27"
author: Claude Sonnet 5.6
superseded_by: null
approval_scope: owner-approved-mockup-and-product-answers-only-design-detail-from-design-review-no-production-migration-no-secret-provisioning
approved_on: "2026-12-25"
approved_by: "Owner chat answers of 2026-12-25 and approval of the lock mockup, relayed by the lead session; see the change request"
attributes:
  doc_type: architecture-decision
  domain: identity
  scope: "Shared counter device: server-enforced screen lock, per-person PIN, restricted PIN session"
relations:
  - type: relates_to
    target: ZAI:ADR-124
  - type: relates_to
    target: ZAI:FR-183
  - type: relates_to
    target: ZAI:FR-301
  - type: relates_to
    target: ZAI:SDD-115
---

# ADR-127 — POS screen lock and staff PIN

**Status:** Accepted for the behaviour the owner approved (see the
[change request](../change-requests/project-manager/pos-screen-lock-20261225.md)
and the [mockup](../architecture/pos-screen-lock/approved-mockup-20261225.html)).
The owner did not review the design detail below; it comes from a design review.

## Context

Several people share one counter device. The account signed in on it must not be
usable by whoever walks up, and each sale must name the person who saved it,
without signing out and losing the cart.

## Decisions

1. **The Session is the only authority.** `Session` carries `counterBusinessId`,
   `counterIdleSeconds`, `counterActivityAt`, `lockedAt`, `pinFailures` and
   `counterAnchorPersonId`. POS catalogue or checkout for a Business with the
   lock enabled arms the Session; no client call disarms it. The server locks
   lazily once idle time exceeds the limit plus 15 seconds. A heartbeat sent on
   real input cannot revive a locked or expired Session, and a locked request
   does not move `lastSeenAt`.
2. **A change of person is a new Session.** Unlock revokes the locked row and
   creates a Session with assurance `PIN` and a new cookie, copying the counter
   Business, anchor, remember flag and expiry. `personId` is never edited.
3. **A PIN Session is denied by default.** The session port treats it as
   unauthenticated unless a route opts in. Only POS catalogue and checkout,
   viewer, scope, order list and detail, the lock routes and logout do. Its
   viewer has no platform, superadmin or operator grant, owns nothing, sees only
   the counter Business with commerce and inventory, and keeps only the order and
   stock permissions the person already holds. Step-up refuses it. The code that
   reads `Session` itself refuses locked and PIN Sessions through one predicate;
   a test fails when a new file reads the Session or its cookie outside an
   allowlist.
4. **PIN.** One per Business and person, 4 to 6 digits, repeated and sequential
   values refused. Stored as scrypt over an HMAC of Business, person and PIN with
   the `ZURI_PIN_PEPPER` secret (at least 32 characters); a missing pepper fails
   closed. Attempts are reserved atomically. Five failures block the person until
   a password or passkey sign-in or an owner reset; ten consecutive failures on
   one device revoke the Session. A PIN works only against a live locked counter.
   Every wrong PIN is audited as `PIN_ATTEMPT_FAILED` with the target person and
   the Session, never the PIN. There is **no daily cap**: a password sign-in
   resets the budget, so guesses over many days are limited only by the audit
   trail. Turning the lock on requires the pepper.
5. **Authority to set a PIN** needs a password or passkey Session: one's own with
   the current password, or an OWNER for staff of that Business, never another
   OWNER. Setting or resetting revokes the person's PIN Sessions and writes
   `PIN_SET` naming the setter, never the PIN.
6. **Revocation follows the anchor.** Logout-all, password reset, erasure and
   access disable also revoke Sessions anchored to that person. A change of
   person at the counter does not cascade.
   A counter also needs its anchor (the person who signed in) to remain a cashier
   of that Business: unlock, and the status of a locked or PIN Session, check it
   and revoke the Session when it fails, even if the person keeps a membership
   elsewhere. Revoking, suspending, offboarding or narrowing a membership revokes
   the Sessions of that Business's counter which the person holds or anchors.
7. **A PIN does not outlive its authority.** A password reset deletes the
   person's PINs. A PIN set by someone else is deleted when its holder becomes an
   OWNER, and the PINs a person set for others are deleted when that person stops
   being an OWNER of the Business. The same conditions are checked again when a
   PIN is used or listed, so a role writer that removes nothing keeps nothing
   alive. A password reset also deletes the PINs that account set for others and
   ends their PIN Sessions.

   A superadmin grant gives no counter authority. PIN authority and the anchor
   check are judged on Memberships only: a superadmin who is not OWNER of the
   Business by Membership cannot set a staff PIN (403), and a counter signed in
   by a superadmin with no cashier Membership cannot be unlocked by PIN — once
   locked, its Session is ended and the device signs in with a password.
8. **Client.** A locked request answers 423 `SESSION_LOCKED`; a PIN Session on
   another route answers 403. The lock overlay covers the shell; only the POS
   page stays mounted under it, and every other page is unmounted. A tab
   remembers who it first saw and reloads in full when that person changes; tabs
   tell each other about a lock or unlock. The cart is mirrored to `sessionStorage` per Business, a
   sale is never resent by itself, and checkout sends `actingPersonId`, which the
   server refuses when it differs from the Session.

## Consequences

- **Apply `apps/server/supabase/migrations/20261225120000_pos_screen_lock.sql`
  before deploying this code.** Sign-in and every session read use the new
  columns, so a code deploy first breaks all sign-in. Applying it is a separate
  operator step.
- `ZURI_PIN_PEPPER` must be provisioned before a PIN can be set or used.
  Changing it invalidates every stored PIN.
- `StaffPosPin` and `CounterLockSetting` are left out of backup export; after a
  restore the OWNER enables the lock and sets PINs again.
- An OWNER who sets a staff PIN knows it, so a sale under that PIN is weaker
  evidence than one under a password.
- A 4 to 6 digit PIN is only protected by the attempt limits and the need for a
  locked counter cookie.
- The lock protects the server. The POS page stays mounted under the overlay so
  the cart survives, so what it had rendered can still be read with the browser's
  developer tools.
- With lock-after-sale the Session is locked at once, but the screen keeps showing
  that sale and its change until the next-sale button or 30 seconds, so the change
  can be handed over.
- Resetting the PIN of the person whose PIN Session is the locked counter leaves
  that device on password sign-in.

## Amendment 2026-12-26: clock-only PIN

[ADR-132](ADR-132-SHIFTS-DOMAIN-AND-CLOCK-ONLY-STAFF-PIN.md) adds a second use of
the staff PIN: recording one time punch for any actively employed person, without
a cashier permission or a locked counter. It never creates, unlocks or changes a
Session and grants nothing. Every decision above still governs POS unlock.

As built (2026-12-27): `StaffPosPin.clockOnly` marks a PIN that the counter
ignores everywhere (lock status, unlock and both PIN lists), so it can never
unlock POS. A PIN set for an actively employed non-cashier with a login, or
chosen through an activation code, is clock-only. A password reset also deletes
the activation codes the person issued or was issued. The design and its limits
are in the
[clock PIN proposal](../architecture/staff-shifts/clock-pin-proposal.md).

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.0.0 | 2026-12-25 | accepted | Screen lock and staff PIN | unrecorded | Claude Sonnet 5.6 |
| 1.1.0 | 2026-12-26 | accepted | Clock-only PIN amendment by ADR-132, planned | uncommitted | Claude Sonnet 5.6 |
| 1.2.0 | 2026-12-27 | accepted | Clock-only PIN built: never a counter PIN | uncommitted | Claude Sonnet 5.6 |
