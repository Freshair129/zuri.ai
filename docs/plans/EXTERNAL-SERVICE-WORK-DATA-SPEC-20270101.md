---
id: ZAI:PLAN-EXTERNAL-SERVICE-WORK-DATA
version: "0.1.0"
doc_type: specification
status: candidate
source_of_truth: false
domain: integration
prior_art:
  - docs/plans/EXTERNAL-SERVICE-INTEGRATION-PLAN-20261231.md
  - docs/decisions/ADR-133-EXTERNAL-SERVICE-INTEGRATION-BOUNDARY.md
  - docs/plans/ESI-03-PUBLIC-API-DATABASE-ISOLATION-DESIGN-20270101.md
checked_at: "2027-01-01"
checked_base_revision: "e8a00190b"
---

# External service work data — read and keyed write with a service credential

A candidate specification for owner review. It changes no code, allocates no
ids and registers no requirement. `WD-*` keys are proposal-local. Paths are
relative to `apps/server/`.

## 1. Need

An outside service keeps its work records in zuri-ai and reads them back to
display them. With a Tenant service credential (`Authorization: Bearer apik_…`,
FR-317) it must list and read Projects, WorkItems, Repositories and external
references, and create and update WorkItems by its own key.

## 2. What exists

| Topic | Today |
|---|---|
| `/api/projects`, `/api/work`, `/api/repositories` | Session viewer only |
| `/api/resolve` | Also takes an Enterprise API key; returns ids, code and external refs, not the record's fields |
| `/api/import/commit` | Takes an Enterprise API key (Tenant-wide, no scopes, FR-106). A scoped service credential is refused (`pipeline-transaction.js`, `resolvePipelineImportViewer`) |
| Update through import | Yes: a WorkItem is matched by external ref, else by `code`, and updated. The envelope carries the Project and Workstream too, and their fields are rewritten each time; `metadata` is replaced whole; there is no version check |
| Replaying an import | A `1.0`/`1.1` envelope identical to an earlier one is answered as a replay and writes nothing. Observed on a test database: send status A, then B, then A again, and the item stays B |
| Subtypes | `AGENT_SESSION` and `PULL_REQUEST` do not exist. Each execution mode lists its item subtypes (`src/lib/validation/enums.js`, `EXECUTION_MODE_CONTRACTS`); import refuses others |
| External refs | `ExternalRef` is unique on `(system, value)` across all Tenants |

## 3. Approach for writes

| | How | Gains | Costs |
|---|---|---|---|
| **A, recommended** | A keyed write route on `/api/v1` | Scoped credential, one record per call, real idempotency and version check, database isolation applies | New code and a Tenant-scoped key mapping |
| B | Use `/api/import/commit` as it is | Available now | Needs a Tenant-wide unscoped key; rewrites Project fields; the replay behaviour above drops legitimate changes |

For a first trial with no code, B works only with `schemaVersion` `1.2` and a
new `trace.idempotencyKey` for every change. It is not recommended.

## 4. Credential

Two new scopes, added to `service-credential-policy.js`:

| Scope | Grants |
|---|---|
| `work:read` | The read routes below, inside the bound Businesses |
| `work:write` | The keyed WorkItem write. Does not imply `work:read` |

The credential is bound to its Tenant and to listed Businesses, has an expiry,
and may be rotated, as for every service credential. No existing key gains
these scopes. A record outside the binding answers `404`, the same as a record
that does not exist. A Project or Repository with no Business is not visible.

## 5. Read contract

All under `/api/v1`, off unless the public API is switched on, with the ESI-02
error envelope and cursor pagination (`limit` default 50, maximum 200).

| Route | Filters | Fields |
|---|---|---|
| `GET /projects`, `GET /projects/{id}` | `businessId`, `status`, `updatedSince` | `id, code, name, businessId, type, status, priority, targetAt, updatedAt` |
| `GET /work-items`, `GET /work-items/{id}` | `projectId`, `subtype`, `status`, `updatedSince` | `id, code, projectId, workstreamId, subtype, title, status, metadata, version, updatedAt, deletedAt, externalRefs` |
| `GET /repositories`, `GET /repositories/{id}` | `projectId` | `id, code, businessId, provider, fullName, url, defaultBranch, status, updatedAt` |
| `GET /external-refs?system=&value=` | both required | `system, value, entityType, entityId` |

- `metadata` is the stored `metadataJson` as an object.
- With `updatedSince`, results are ordered by `(updatedAt, id)` and include
  soft-deleted items with `deletedAt` set, so a consumer can catch up.
  Hard deletes are not reported; the event feed (FR-320) is the later answer.
- `assigneeRef` is not returned: it identifies a person.

## 6. Keyed write

`PUT /api/v1/work-items/by-key/{key}`

```json
{ "projectCode": "…", "workstreamCode": "…", "subtype": "AGENT_SESSION",
  "title": "…", "status": "IN_PROGRESS", "metadata": {}, "occurredAt": "…" }
```

- The key is unique per Tenant and client. It is a mapping, never a primary key.
- Creates (`201`) or updates (`200`). The same body again changes nothing and
  answers `200`.
- An update sends `If-Match: <version>`; a stale version answers `409`.
- Only `AGENT_SESSION` and `PULL_REQUEST` can be written. The Project and
  Workstream must already exist and are never changed.
- `metadata` replaces the stored object and is limited to 32 KiB.
- The audit event names the credential id.

## 7. The two new subtypes

They must be added to an execution mode; `SOFTWARE_SPRINT` is proposed. Its
progress strategy weighs items, so these records **would move project
progress** unless they are excluded from the calculation. This specification
proposes excluding them: a session or a pull request is evidence of work, not
planned work.

## 8. Isolation

Every table read needs a column grant, row policies and a cross-Tenant denial
test, as in the ESI-03 design. `WorkItem` has no `businessId`; its policy has to
follow Workstream to Project, which also needs grants on those tables.

## 9. Proposed requirements and slices

Text for registration once agreed (no ids yet):

- A service credential with `work:read` can list and read Projects, WorkItems,
  Repositories and external references of its bound Businesses through the
  versioned public API, and nothing else.
- A service credential with `work:write` can create and update WorkItems of the
  agreed record subtypes by its own key, idempotently and with a version check,
  without changing any Project or Workstream.

| # | Slice | Depends on | Size |
|---|---|---|---|
| WD-1 | Scopes, read routes, contract and tests | ESI-01, ESI-02 | M |
| WD-2 | Grants and policies for the read tables | ESI-03 | M |
| WD-3 | Subtypes, progress exclusion | — | S |
| WD-4 | Tenant-scoped key mapping and the keyed write | ESI-05, WD-1, WD-3 | M |

Reads are usable after WD-1 and WD-2. No route is switched on for a real Tenant
before its isolation exists.

## 10. Open decisions

| Key | Question | Recommendation |
|---|---|---|
| E1 | Keyed write (A) or import (B) | A |
| E2 | Do session and pull-request records count toward progress | No |
| E3 | Return the whole `metadata` object, or a published subset | Whole object; it is the consumer's own data for its subtypes. Review what other features store there before exposing other subtypes |
| E4 | Does this move ahead of stock, customer and billing slices | Owner's call |
