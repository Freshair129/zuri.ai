---
id: ZAI:TENANT-RELATIONSHIP-BOUNDARY-20261217
doc_type: change-request
title: Tenant relationship boundary for membership grants, owner resets and Tenant placement
status: approved
version: "0.1.0"
approved_on: "2026-12-17"
relations: [{"type":"references","target":"ZAI:FR-038"},{"type":"references","target":"ZAI:FR-104"},{"type":"references","target":"ZAI:FR-074"},{"type":"references","target":"ZAI:FR-036"},{"type":"references","target":"ZAI:FR-120"},{"type":"references","target":"ZAI:SEC-001"},{"type":"references","target":"ZAI:BR-016"}]
---

# Tenant relationship boundary for membership grants, owner resets and Tenant placement

## Approval

On 2026-12-17 the lead session assigned a security correction to three
identity and scope seams that were written when one trusted organisation shared
the installation, and that public signup (FR-120) turns into boundaries between
unrelated Tenants. This note records that assignment as the approval for the
behaviour below. It is an agent decision under the lead session's
owner-delegated authority and is NOT human owner approval; the owner may amend
or withdraw it on review. It issues no new requirement id, changes no id's
subject, and does not authorize a schema change, a migration, a data backfill,
a production operation or a deployment.

## Approved behaviour

**Granting a Membership (FR-038, FR-036).** A Membership is created for a Person
other than the caller only when that Person already has a relationship with the
Business's Tenant: an ACTIVE WorkspaceMembership in the Tenant's Portfolio, or
an ACTIVE unexpired Membership in the same Tenant. A registered Person with no
such relationship is answered exactly as an identifier that matches nobody. The
existing owner-authority check and its position ahead of the Person lookup are
unchanged. This applies to `POST /api/platform/users/memberships` and to adding
a member from the project team screen.

**Minting a password reset (FR-104).** Installation-operator behaviour is
unchanged. A non-operator owner mints a reset only for a Person who holds an
ACTIVE Membership on a Business the caller owns, holds no platform grant, holds
no live Membership or role binding in any other Tenant, holds no OWNER authority
outside what the caller owns, and holds no ACTIVE Workspace membership in any
other Portfolio. Refusals keep the existing `403` shape and message.

**Placing a new Tenant (FR-074 clause c).** Self-service provisioning still
creates a new Tenant, Business and Workspace for any authenticated principal and
binds the creator as OWNER. What changes is where the Tenant is placed. A
non-operator places it only in a Portfolio where they hold an ACTIVE OWNER
WorkspaceMembership; a Portfolio they do not own answers `404` exactly as one
that does not exist. When none is named, the caller's own Portfolio is used if
they own exactly one; owning several answers `400 PORTFOLIO_REQUIRED` and
owning none answers `400 WORKSPACE_REQUIRED`. The previous fall-back to the
installation's first Portfolio by code is removed for non-operators. On an
installation with no Portfolio at all, the first one is still created inside
the provisioning transaction, and its founder is recorded as its OWNER
WorkspaceMembership so later provisioning finds it. Installation-operator
behaviour is unchanged.

Ownership rather than any Workspace membership is required for placement because
a Tenant's owner holds Workspace-admin authority over the Portfolio that
contains it, and Portfolio-shared reads follow Tenant placement; an invited
MEMBER or ADMIN placing a Tenant would acquire both. This matches ADR-027 D4/D5,
where creating a Business is the Workspace owner's path.

## Existing data this narrows

- An owner whose Tenant was created without an OWNER WorkspaceMembership on its
  Portfolio (seeded, bootstrapped, or created through the removed fall-back)
  cannot add a further Business until they create a Workspace or an operator
  records their ownership of the existing one.
- Tenants already placed in another founder's Portfolio by the removed fall-back
  stay where they are. Their owners keep the Workspace-admin authority and
  Portfolio-shared reads that placement confers until an operator reviews them.
- A member who also has standing elsewhere is reset by the installation
  operator, not by a Business owner.

No data is rewritten by this change. Reviewing existing placements is a separate
operator task.

## Delivery boundary

Local tests and governance do not establish production deployment or
activation. The canonical requirement records for FR-038, FR-104, FR-074 and
FR-036 are not edited; the feature notes for FR-038, FR-104 and FR-036 carry
dated revision sections that point here.
