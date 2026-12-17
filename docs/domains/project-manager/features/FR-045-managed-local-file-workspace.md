---
domain: project-manager
feature: FR-045
module: project-manager
source: v2-native
version: "0.4.0b"
created_at: "2026-08-14T00:39:27+07:00,ATHER"
last_update: "2026-12-17T05:20:00+07:00,CLAUDE"
status: "beta"
---

# FR-045 — Managed local file workspace

**Risk:** HIGH
**Decision:** ADR-016
**Change envelope:** ZV2-CR-001
**Extends:** FR-037 by replacing its metadata-only limitation after compatibility gates

## Problem

Project Files currently records references but cannot manage actual local content.
A pure folder hierarchy cannot express the Business/Product/Project/Workstream graph
without duplicating or misplacing entities. Users need real folders for daily work,
while Zuri needs authoritative relations, isolation, audit and aggregate File Manager
views.

## Delivery status

Owner approved the FR-045 scope on 2026-08-14. W0-W9 are complete. Delivery now
includes additive SQLite/Postgres metadata, contained filesystem IO, Business and
Project File Manager surfaces, migration compatibility, reconcile/relink, disposable
cache, local-only reveal and portable backup/remount. The external 39-file mock is
retained unchanged as reference; no destructive cutover was needed.

## User stories

| ID | Story |
|---|---|
| US-045-01 | As a Business user, I see Business-owned and child Project files in one Business File Manager without duplicated content. |
| US-045-02 | As a Project worker, I see actual files in a predictable Project folder and can access them through Project Files. |
| US-045-03 | As an authorized owner/member, I add a Business- or Project-owned file and Zuri records identity, relative path, hash/version and audit. |
| US-045-04 | As a user who moved/deleted a file outside Zuri, I see `MISSING` and an explicit relink flow rather than a silent wrong match. |
| US-045-05 | As an operator, I can delete and rebuild `.zuri/cache` without losing files or domain relations. |
| US-045-06 | As a local-first user, I can remount the same workspace at another absolute root while stable IDs and relative paths remain valid. |
| US-045-07 | As a hosted user, I cannot trigger server OS file reveal; as an authorized local user, I can use the explicitly enabled local capability. |
| US-045-08 | As an existing FR-037 user, my ProjectFile references migrate without lost rows, ids, links or audit history. |

## Functional contract

### Ownership and linking

- Every FileAsset is tenant- and Business-authorized.
- Primary ownership is Business or Project; WorkItem and future relation views use
  validated FileLink records.
- Business aggregation includes the selected Business and its owned Projects only.
- A file is never copied merely because it appears in multiple UI views.

### Storage kinds

`LOCAL_FILE`, `MANAGED_BLOB` and `EXTERNAL_URL` are explicit. A local file requires
a mount plus normalized relative path. An external URL never grants filesystem IO.

### State contract

| State | UI/API behavior |
|---|---|
| `ACTIVE` | metadata and content are available |
| `MISSING` | metadata remains; content operation explains missing path and offers authorized relink |
| `QUARANTINED` | content is withheld pending validation/reconcile |
| cache `STALE` | canonical SQLite query is used or cache is rebuilt; stale data is not presented as current |
| local bridge unavailable | every server-side local file operation is refused with 403 and a capability explanation (see "Server filesystem boundary"); metadata listing, managed blobs and external URLs are unaffected |

## Implemented data design (SDD-023)

```text
LocalWorkspaceMount
  id, tenantId, businessId, deviceKey, rootPath, status, lastScanAt

FileAsset
  id, code, tenantId, businessId, projectId?, workItemId?
  storageKind, relativePath?, externalUrl?, blobRef?
  name, mime, size, sha256?, status, version, timestamps

FileLink
  id, fileId, entityType, entityId, relationType, timestamps
```

Polymorphic FileLink targets require service-level existence, tenant and Business
validation. New entity types are not accepted by free-form input.

## Implemented API surface

| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/api/files` | authorized asset query/managed ingest by Business or Project scope |
| GET | `/api/business/files?businessId=` | aggregate Business + owned Project projection |
| GET/POST | `/api/projects/{id}/files` | compatibility and Project asset surface |
| GET | `/api/files/{id}/content` | authorized content stream/download |
| POST | `/api/files/{id}/relink` | confirm a missing asset's new contained relative path |
| POST | `/api/files/{id}/reveal` | local capability only; denied in hosted mode |
| POST | `/api/files/reconcile` | dry-run/confirm missing/untracked reconciliation |
| POST | `/api/files/cache/rebuild` | rebuild disposable derived projections |

All endpoints use the resolved viewer boundary. Local content and reveal additionally
require an active Business/device mount, the enabled local bridge and an
operator-approved mount root; reveal also requires a same-origin loopback runtime.

## Server filesystem boundary

A mount root is supplied by a Business owner, and on an installation with public
signup a Business owner does not operate the machine. Mounted-root containment
alone would then bound a file to a folder the caller picked. Two installation
settings, read from the server environment, close that
([change request](../../../change-requests/project-manager/local-file-operator-approved-roots-20261217.md)):

| Variable | Meaning |
|---|---|
| `ZURI_LOCAL_FILE_BRIDGE` | `1` enables server-side local file access. Any other value, or unset, refuses it. |
| `ZURI_LOCAL_FILE_MOUNT_ROOTS` | Absolute roots a mount may live in, separated by `;` — for example `D:\zuri-files;E:\shared\zuri` or `/srv/zuri-files;/mnt/team/zuri`. `:` is not a separator because it is part of a Windows drive root; a root whose name contains `;` cannot be listed. |

- **Bridge off (default).** Registering or changing a mount, creating a
  `LOCAL_FILE` asset, relink, content read, reconcile, cache rebuild, reveal and
  the local content of binary backup export/restore are refused with 403
  `Local file bridge is disabled`. Listing mounts and file metadata still works.
  `MANAGED_BLOB` and `EXTERNAL_URL` behave exactly as before.
- **Bridge on.** A mount root is accepted only when its normalised form equals or
  is inside an approved root, compared segment by segment in the root's own path
  flavour: Windows drive and UNC roots ignore case and separator style, POSIX
  roots are case-sensitive, and a Windows root never matches a POSIX one. `/data`
  does not approve `/database`; `..` is resolved before the comparison. An unset
  or empty list refuses every root, and a filesystem root (`/`, `C:\`) is
  accepted only if that root itself is listed. Refusal is 403
  `Local file mount root is not approved for this installation`.
- **Re-checked on every use.** The stored root of the mount is tested again on
  each create, relink, read, reconcile, cache rebuild, reveal, export and restore,
  and inside the filesystem port, so a mount row that predates the allowlist or
  was edited in the database grants nothing. Where the filesystem is about to be
  touched the test also runs on resolved real paths: a symlink or junction inside
  an approved root cannot lead a mount out of it.
- **Operator guidance.** List dedicated data folders. Never list `/`, a drive
  root, the application directory or any folder holding configuration or secrets:
  an approved root is readable and writable by every Business owner who registers
  a mount inside it, and one Business can register a mount that overlaps another's.
  Boot-time configuration validation names `ZURI_LOCAL_FILE_MOUNT_ROOTS` when the
  bridge is on without a usable list or an entry is not an absolute root.

Failures never return a host path: known refusals keep their 4xx, filesystem
errors are replaced by `Local file not found` (404) or a generic failure, and the
content route answers anything unexpected with the shared generic 500.

## Acceptance criteria

- [x] AC-045-01 SQLite is the only authority for file identity, links, versions, status and audit.
- [x] AC-045-02 Business File Manager returns no asset outside viewer-visible Business IDs and does not duplicate content.
- [x] AC-045-03 Project Files returns only the opened Project's assets and preserves the legacy FR-037 response during compatibility.
- [x] AC-045-04 Managed ingest uses stage → validate/hash → record/audit → atomic promote, with deterministic recovery after failure.
- [x] AC-045-05 Paths reject absolute input, traversal and symlink/junction/reparse escape outside the mounted root.
- [x] AC-045-06 External move/delete becomes `MISSING`; relink is explicit and never guesses among candidates.
- [x] AC-045-07 Removing `.zuri/cache` and rebuilding yields a canonical DTO equal to a direct SQLite query.
- [x] AC-045-08 Remounting at another absolute root preserves asset IDs, links and relative paths.
- [x] AC-045-09 Hosted mode cannot invoke OS process/file reveal; local mode requires explicit capability and authorization.
- [x] AC-045-10 Backup preview reports mount/content gaps; binary export is explicit; restore never silently overwrites.
- [x] AC-045-11 Every existing ProjectFile migrates or appears in an explicit rejected/conflict report; no silent drop.
- [x] AC-045-12 Postgres metadata schema preserves SQLite semantics; device-local root remains outside shared relational identity.

## Test design

| Level | Required proof |
|---|---|
| Unit | path normalization/containment; reparse escape; storage-kind validation; ownership/link rules; cache revision; missing/relink decision |
| Integration | atomic ingest rollback; Business/Project isolation; ProjectFile migration parity; cache rebuild equivalence; reconcile; backup/remount |
| Contract | old Project Files fixtures; new endpoint Zod request/response; SQLite-direct vs cached DTO equivalence |
| Security | traversal, absolute path, cross-Business, unauthorized reveal, hosted reveal, malicious link target |
| E2E | Business aggregation, Project Files, add/open/download capability states, missing/relink, narrow/keyboard states |
| Release | full Vitest, Playwright slice, build, Postgres schema generation, docs graph/check/preflight |

## Exit gate

All AC-045 checks must pass; ZV2-CR-001 migration and rollback evidence must be
reviewed; no unknown files may be deleted; generated traceability must link FR-045,
NFR-009, BR-010, SEC-007 and SDD-023 to implementation and tests. Until then the
feature remains candidate and FR-037 stays operational.

## Out of scope

- cloud sync and collaborative conflict resolution;
- full-content version history;
- automatic Product/Workstream folder mirroring;
- unapproved native desktop packaging;
- deletion of any external mock or user content in this documentation change.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 0.1.0b | 2026-08-14 | candidate | Initial stories, TDD, AC, security and compatibility boundary | — | ATHER |
| 0.2.0b | 2026-08-14 | beta | Added verified W0-W3 delivery status without promoting full AC | — | ATHER |
| 0.3.0b | 2026-08-14 | beta | Completed W4-W9, all AC, compatibility, backup/remount and retained-reference decision | fb5906a | ATHER |
| 0.4.0b | 2026-12-17 | beta | Server filesystem boundary: local file operations require the bridge and an operator-approved mount root, re-checked on every use; path-free errors | — | CLAUDE |
