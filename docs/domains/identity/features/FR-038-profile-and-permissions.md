---
domain: identity
feature: FR-038
module: identity
source: v2-native
---

# FR-038 — My Profile and Users & Permissions

| Field | Value |
|---|---|
| **Version** | 1.0.0 |
| **Status** | Implemented |
| **Date** | 2026-08-13 |
| **Relates to** | HANDOFF-SHELL-V2-CODEX §5 step 8, FR-031, SEC-003 |

`/profile` reads the current resolved principal, preserves a local TH/EN display
preference, reports linked LINE identities, and identifies the authenticated
session represented by the signed HttpOnly cookie issued at login.

`/platform/users` is guarded by `resolveViewer()` and returns 403 to non-OWNER
viewers. An owner may set `OWNER`/`MEMBER` and domain checkbox grants on existing
Memberships. `domainKeysJson` is a Membership allow-list: an empty list denies
domain visibility to a MEMBER; an OWNER or platform DEV always receives all
current domains by role. The resolver, rather than UI checkbox state, computes
the effective grant. Every edit writes an AuditEvent.

## Attaching a Person to a Business (2026-09-02)

`POST /api/platform/users/memberships` closes the one hole the roster left open.
Every other Membership-creating path binds only the person performing it —
FR-074(c) makes a Business's creator its OWNER — so a colleague who already had
an account had no route to a first Business-level grant from any surface
(D3-identity-onboarding-forms-12). The owner of a Business now attaches an
**existing** Person to it, matched exactly on `Person.code` or `Person.email`,
as an ACTIVE `MEMBER` with a chosen subset of domain keys.

Three deliberate limits, each of which could have been relaxed and should not be:

1. **It never creates a Person.** Signup (FR-120) and onboarding (FR-066) own
   identity creation; an owner-facing form that quietly minted accounts would be
   a second, unaudited way into the installation. An identifier matching nothing
   is refused.
2. **Role is fixed at `MEMBER`.** Promotion is the existing PATCH, so "was given
   access" and "was made an owner" stay two distinguishable rows in the audit
   stream.
3. **Exact match only, and authority before existence.** A Business the caller
   does not own answers identically to one that does not exist (404-shaped,
   SEC-001); a duplicate answers 409. The lookup is not a prefix or contains
   search, because a fuzzy people-search on an administrative surface is a
   directory-enumeration tool in an invite form's clothing.

The new column is an additive schema change. Like FR-037, the project has no
Prisma migration baseline, so an additive SQL artifact accompanies the existing
`db:push` local workflow and the generated Postgres schema is kept equivalent.

## Revision 2026-12-17 — the Person must already be related to the Tenant

The 2026-09-02 section was written for one organisation in which every account
was a colleague. With public signup (FR-120) the installation holds unrelated
Tenants, so "an existing Person" is no longer enough: the lookup behind
`POST /api/platform/users/memberships` now matches only a Person who already
has a relationship with the Business's Tenant —

- an ACTIVE `WorkspaceMembership` in that Tenant's Portfolio (they accepted an
  FR-067 invitation into the Workspace, or own it), or
- an ACTIVE, unexpired `Membership` anywhere in the same Tenant.

A registered Person with neither is answered exactly as an identifier that
matches nobody (`404 PERSON_NOT_FOUND`, same body), from the same query, so the
form neither attaches a stranger without their consent nor confirms that an
account exists. A Person already on this Business's roster in any status still
answers `409`; the roster already shows that row to the caller. Limits 1–3
above are unchanged, and so is the order: authority over the Business is
decided before any Person is looked up.

The working flow is therefore: the owner mints a Workspace invitation, the
colleague signs up and accepts it, and the owner attaches them by email or code.
Recorded in [the change request](../../../change-requests/identity/tenant-relationship-boundary-20261217.md).

## Revision 2026-12-23 — rows that give no access

The roster still lists every Membership, but states which ones give no access:
`PENDING`, `SUSPENDED`, `REVOKED`, and `ACTIVE` past `expiresAt` (reported as
`EXPIRED`). It offers no edit for them, and `PATCH /api/platform/users` answers
`409 MEMBERSHIP_NOT_ACTIVE`, because a role written on a suspended or pending row
would take effect on reinstatement. Ownership is checked first, so a stranger
learns nothing about the row. Tests:
`apps/server/tests/integration/fr038-inactive-membership-access.test.js`.
