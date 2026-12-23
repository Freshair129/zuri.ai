---
domain: project-manager
feature: FR-036
module: project-manager
source: v2-native
---

# FR-036 — Project Team manager

| Field | Value |
|---|---|
| **Version** | 1.0.0 |
| **Status** | Implemented |
| **Date** | 2026-08-13 |
| **Relates to** | HANDOFF-SHELL-V2-CODEX §5 step 6, BR-001, SEC-003 |

Team is a project-context view over the existing `Membership` model. It exposes
memberships for the project workspace’s business plus tenant-wide memberships,
and counts active project WorkItems by `assigneeRef = personId`.

There is no `ProjectMember` schema in this slice. Consequently, a business Team
may mutate only memberships attached to that exact business. Tenant-wide
memberships, including every Group-workspace team, are read-only here so a
project action cannot silently revoke an entitlement with wider scope. Every
permitted mutation records an immutable audit event.

## Revision 2026-12-17 — adding a member requires a relationship with the Tenant

Adding a Person to a business Team creates a Membership, so it follows the same
rule as FR-038's attach form: the Person must already hold an ACTIVE Workspace
membership in the Tenant's Portfolio or an ACTIVE Membership in the same Tenant
(or already be on this Business's roster). A Person id with no such relationship
answers exactly as an unknown id. Recorded in
[the change request](../../../change-requests/identity/tenant-relationship-boundary-20261217.md).

## Revision 2026-12-23 — members without access are labelled

A Membership that gives no access stays on the Team tab, because it can still
hold assigned work. The server states `accessState` on each row and the tab
labels it. The Project's PIC list offers only `ACTIVE` members, except that the
current PIC stays selectable so saving another field does not clear it.
