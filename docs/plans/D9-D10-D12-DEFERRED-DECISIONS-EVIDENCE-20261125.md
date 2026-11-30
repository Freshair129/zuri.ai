---
status: implementation-plan
version: "0.1.2"
source_of_truth: false
---

# Deferred review decisions D9, D10, D12 — evidence on main (2026-11-25)

> **Status update 2026-11-26.** This note is a snapshot of 2026-11-25 and is partly superseded.
>
> - **D10 is decided and implemented.** [ADR-124](../decisions/ADR-124-SESSION-IDLE-TIMEOUT-AND-LOGOUT-ALL.md)
>   records it as an **owner (human) decision**, not a delegated one; the code merged in PR #865. The
>   D10 section below, including "no idle timeout", "overdue" and "delegated", describes the state
>   before that and is kept as history. Remaining D10 follow-ups are in the
>   [decision register](ARCHITECTURE-REVIEW-DECISION-REGISTER-20261126.md).
> - **D9 and D12 are unchanged** and still deferred.
> - The opening paragraph's "delegated product-owner decisions" wording applied to D9 and D12 only.

**Purpose.** Three architecture-review decisions were deferred (D-D9, D-D10, D-D12; delegated
product-owner decisions by Astra, gpt-6-astra, under owner instruction 2026-11-08, relayed by the lead
Claude session; not human approval). This note collects what the repository at `main` (`4f0860d4`) already
proves toward each resume condition, and what is still missing. It decides nothing and changes no code.
The decision wording below comes from the review record, not from a repository file: no D-D9, D-D10 or
D-D12 text exists under `docs/`.

Every claim cites a path. Where a point was inferred rather than read, it says so.

## D9 — forced-RLS equivalence of a self-hosted production PostgreSQL

**Deferred because** ADR-114 separates production targets and keeps target-specific controls, so
equivalence with Supabase cannot be concluded. **Resume when** there is a target-specific isolation
contract and evidence of roles, grants, policies and negative tests on an authorised host.
ADR-018 is not waived.

**What exists**

- ADR-018 is bound to the Supabase project by name (`docs/decisions/ADR-018-SUPABASE-PRODUCTION-TENANT-ISOLATION.md:10,47`). It requires forced RLS on every tenant-owned table, deny by default (`:135-136`), a `NOBYPASSRLS` runtime role (`:93-102`), and negative probes including a second tenant reading zero rows and a wrong-tenant foreign key rejected (`:218-227`).
- ADR-114 names self-hosted PostgreSQL and Supabase "separate production database targets" and says not to infer equivalence (`docs/decisions/ADR-114-ZURI-AI-PRODUCTION-TARGETS.md:40-44`). It authorises no connection to either target.
- ADR-115 D7 states the principle only: the runtime role must not be superuser or bypass RLS, and grants and policies must be qualified on the actual target (`docs/decisions/ADR-115-COMPACT-SELF-HOST-PROFILE.md:172-174`). It is scoped "no production activation" (`:16`).
- Supabase: 73 of the 137 migration files under `apps/server/supabase/migrations` contain `FORCE ROW LEVEL SECURITY` (120 statements; counted 2026-11-26). An earlier version of this note said "137 migrations carry" it, which confused the file count with the match count.
- Compact self-host: `apps/server/scripts/lib/compact/security.mjs` creates `zuri_app_runtime` (NOLOGIN, NOBYPASSRLS), enables and forces RLS on every public table and sets grants (`:8-35`).
- Tests on a disposable PostgreSQL in CI: `compact-fresh-install.test.js` (all public tables forced; cross-scope write rejected; 42501 on forbidden update) and `phase-b-runtime-role.test.js` (cross-tenant and cross-business writes as the runtime role), run by `.github/workflows/compact-postgres.yml:100-111` and `.github/workflows/governance.yml:564-569`.

**What is missing**

1. **No target-specific self-host isolation contract.** ADR-115 D7 is a principle, ADR-018 is Supabase-bound.
2. **Compact RLS is mostly permissive by construction.** Verified at `security.mjs:34`: every public table except six Phase B tables gets `zuri_app_runtime_all ... USING (true) WITH CHECK (true)`. Outside those six tables, forced RLS does not itself separate tenants; isolation there rests on application code. This needs an explicit decision, not an assumption of equivalence.
3. **No self-host equivalent of ADR-018 D8's probe list** (no per-tenant role, no composite-foreign-key wrong-tenant probe, no `anon`/`authenticated` zero-row probe).
4. **No evidence from an authorised self-hosted production host.** All compact evidence is from Windows Docker Desktop TEST targets, 2026-10-27 to 2026-11-01 (`reports/compact-selfhost-2026-10-27/`); Linux-host acceptance is recorded NOT_RUN (`task7-core-matrix.md:69`).
5. **Authority.** ADR-114 and ADR-115 withhold production access, so any host evidence needs separate authorisation.

## D10 — a permanent seven-day session with no idle timeout

**Deferred because** the seven-day absolute ceiling is confirmed but is not sufficient reason to endorse
having no idle timeout permanently. **Resume when** an idle, step-up and revocation contract exists with
multi-instance tests. The existing ceiling stays meanwhile. The review was due **2026-11-21 and is
overdue**; no record of it exists in the repository.

**What exists**

- Ceiling: `SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60` (`apps/server/src/modules/identity/auth-service.js:22`, verified), enforced in token generation and verification (`:88`, `:107-113`). Nothing extends `expiresAt`; there is no refresh and no rotation.
- Each request revalidates a database `Session` row (`session-port.js:59-112`), so validity does not live in per-instance memory.
- `lastSeenAt` is **written on every request and never read**: the only reference in `session-port.js` is the update at line 86 (verified). An idle timeout can therefore be added on an existing column.
- Step-up exists: a 900 s window (`session-assurance.js:16`), routes under `apps/server/src/app/api/auth/step-up` and `.../webauthn/step-up`.
- Revocation is database-backed: single logout (`auth-service.js:154-182`), `revokeAllSessions` (`:184-201`) called only from password-reset consumption, membership suspend/revoke/offboard (`membership-lifecycle-service.js`), and `erase-principal.js:139-147`.
- Tests: `iam-session.test.js`, `fr046-session-port.test.js`, `auth-service.test.js`, `password-reset-flow.test.js`, and the step-up tests.
- The stated policy is "Seven days from issue... No refresh, no rotation, no idle timeout" (`docs/domains/identity/SYSTEM-DIAGRAM.md:360`).

**What is missing**

1. An idle limit, and its enforcement in `session-port.js` using `lastSeenAt`. The `sessionIdleTimeoutMinutes` hits in the repository belong to LINE conversation sessions (FR-243), not authentication.
2. A throttle for the `lastSeenAt` write, which is a database write per request today.
3. A user-facing logout-all route and a session list. `revokeAllSessions` has no route; no change-password revocation was found (only password reset).
4. A decision on rotation and on which actions need step-up and whether 900 s is final.
5. **Multi-instance tests.** No test runs two handlers against one real store; the unit tests mock the database. Needed: revoke on A and the next request on B, idle expiry seen by both, concurrent `lastSeenAt` writes, fail-closed on store outage.
6. The overdue 2026-11-21 review needs an owner or Astra decision to reset the date.

## D12 — direct-SQL scripts as an exception to the service boundary

**Deferred because** the existence of direct-SQL scripts is not approval to bypass the service boundary.
Each needs scope, immutable input, dry-run, audit, replay and recovery evidence; no production apply is
approved. **Reduced by ADR-119** but not closed.

**What exists** (no SmartGift-named script survives in `apps/server/scripts`; ADR-119 itself deletes
nothing, `docs/decisions/ADR-119-REMOVE-SMARTGIFT-AND-GOVIBE-FROM-ZURI.md:16`)

| Item | Scope | Input hash | Dry-run | Audit | Replay | Recovery |
|---|---|---|---|---|---|---|
| `20261120000000_drop_smartgift_business_data.sql` | yes (one Business, aborts on mismatch) | no (only the pre-drop dump is hashed, runbook `:65`) | yes (forced rollback mode) | **no** | yes (no-op when absent) | backup plus scratch restore only |
| `backfill-repository-business.mjs` | yes (ownerless rows) | no | yes (default) | **no** | likely (inferred) | no |
| `backfill-conversation-sessions.mjs` | yes (`--tenant`) | no | yes (default) | **no** | yes | no |
| `migrate-line-oa-provider.mjs` | yes (`tenantIds`) | no | yes | partial (metadata, not `AuditEvent`) | yes | runbook cited, not read |
| `phase-b-recovery.mjs` | partial | partial | partial | no | partial | partial |

See the [assessment below](#assessment-of-phase-b-recoverymjs-2026-11-30).

### Assessment of phase-b-recovery.mjs (2026-11-30)

This is a source assessment of worktree HEAD `8a5a7f67c38608579f4330c3ff8a5c4ca96d9297` only.
It does not approve an exception, restore, production use or change D12's deferred status.

**Behavior, reads and writes.** `phase-b-recovery.mjs` provides a PostgreSQL adapter and the
clean-target restore and protected-export runners; the two command-line entry points are separate
files (`apps/server/scripts/phase-b-recovery.mjs:356-712`,
`apps/server/scripts/phase-b-clean-target-restore.mjs:1-126`,
`apps/server/scripts/phase-b-protected-export.mjs:1-147`). The pinned application inventory is
219 tables. The two target-local managed-blob transfer tables are outside that inventory
(`apps/server/scripts/phase-b-recovery.mjs:29-35,60-63`).

- **Database writes:** the composed restore hook loops over `SNAPSHOT_MODELS` (195 snapshot model
  delegates) and calls `tx.insertRows`; special row conversions are applied before insertion
  (`apps/server/scripts/phase-b-recovery-hooks.mjs:91-121`,
  `apps/server/src/modules/project-manager/application/backup-service.js:209-502,2528-2565`).
  `insertRows` issues one parameterized `INSERT` per row into an inventory table, with validated
  and quoted column identifiers (`apps/server/scripts/phase-b-recovery.mjs:502-524`). Thus the
  composed path can insert the snapshot rows for those 195 delegates; the adapter's lower-level
  `insertRows` accepts any table in its normalized 219-table inventory
  (`apps/server/scripts/phase-b-recovery.mjs:116-139,502-524`). No `UPDATE`, `DELETE` or `TRUNCATE`
  statement is issued by this restore path. It does not call the separate web `importSnapshot`
  importer, which uses `deleteMany`; the hook states it does not delete
  (`apps/server/scripts/phase-b-recovery-hooks.mjs:91-121`,
  `apps/server/src/modules/project-manager/application/backup-service.js:2634-2705`).
- **Raw execution calls:** the Prisma-shaped facade exposes `$queryRawUnsafe` and
  `$executeRawUnsafe` as pass-throughs to the transaction client
  (`apps/server/scripts/phase-b-recovery.mjs:259-272`). The composed Phase B export uses them to
  read `row_security`, set it locally off while counting the protected family tables, then restore
  the prior setting. Those are `SELECT` and session-setting statements, not row DML; the table
  identifiers come from the fixed Phase B delegate map and the prior setting is restricted to
  `on`/`off` (`apps/server/src/modules/project-manager/application/phase-b-backup.js:798-803,839-870`).
  The adapter's restore and export transactions also call `SET LOCAL row_security = off` directly
  through `client.query`; that changes transaction visibility, not table rows
  (`apps/server/scripts/phase-b-recovery.mjs:395-400,589-590,650-652`).
  The restore adapter itself uses direct client queries for transaction setup, locks, catalog and
  privilege checks, full-table counts, row reads and the `INSERT` above
  (`apps/server/scripts/phase-b-recovery.mjs:371-479,502-534`).
- **Reads:** export calls the backup service's `extractSnapshot`, which reads every configured
  snapshot delegate with unfiltered `findMany()` and reads Phase B counts; the adapter also reads
  catalog/schema and privileges, locks and counts all 219 inventory tables, and reads rows when
  validating/reconciling protected families
  (`apps/server/src/modules/project-manager/application/backup-service.js:2072-2133`,
  `apps/server/src/modules/project-manager/application/phase-b-backup.js:839-870`,
  `apps/server/scripts/phase-b-recovery.mjs:402-500`). The transfer-job facade separately counts
  unresolved target-local jobs and parameterizes its optional id exclusion
  (`apps/server/scripts/phase-b-recovery.mjs:276-300`).
- **Modes and gates:** the restore CLI accepts `--snapshot`, `--snapshot-sha256`,
  `--confirm-empty-target`, `--report` and `--help`; it requires
  `ZURI_PHASE_B_RECOVERY_DATABASE_URL`. Without the exact confirmation string it performs
  preflight and rolls back with a `READY` result; with `PHASE_B_EMPTY_TARGET` it proceeds to apply
  (`apps/server/scripts/phase-b-clean-target-restore.mjs:20-46,105-126`,
  `apps/server/scripts/phase-b-recovery.mjs:586-639`). There is no `--dry-run` or `--apply` flag.
  The export CLI takes `--output`/`--report` and the same dedicated database URL
  (`apps/server/scripts/phase-b-protected-export.mjs:22-45,67-147`). No test-only or production-
  denial environment guard appears in the full restore CLI **(inferred)**; the exact confirmation
  is an apply gate, not production authorization (`apps/server/scripts/phase-b-clean-target-restore.mjs:1-126`).

**D12 criteria.**

- **Scope — partial.** It enforces a clean target across the frozen application inventory, but
  there is no tenant/business selector or per-tenant export (`apps/server/scripts/phase-b-clean-target-restore.mjs:20-46`,
  `apps/server/src/modules/project-manager/application/backup-service.js:2072-2133`,
  `apps/server/scripts/phase-b-recovery.mjs:460-473`).
- **Immutable input hash — partial.** It hashes the retained bytes and requires the caller's
  expected lowercase SHA-256 to match before apply; no signed or separately durable provenance is
  established in this path (`apps/server/scripts/phase-b-recovery.mjs:315-344,550-574`,
  `apps/server/scripts/phase-b-clean-target-restore.mjs:20-46`).
- **Dry-run — partial.** With no confirmation, preflight rolls back and returns `READY`, but there
  is no named dry-run flag and the target database connection is still required
  (`apps/server/scripts/phase-b-recovery.mjs:550-639`,
  `apps/server/scripts/phase-b-clean-target-restore.mjs:105-126`).
- **Audit event — no.** The clean-target hook does not create a recovery `AuditEvent` or operation
  receipt. Existing `AuditEvent` rows in the snapshot are restored payload, not an event for this
  restore (`apps/server/scripts/phase-b-recovery-hooks.mjs:91-121`,
  `apps/server/src/modules/project-manager/application/backup-service.js:209-502,2634-2705`).
- **Replay/idempotency — partial.** A repeat against the populated target is refused, so it cannot
  apply the same rows twice; there is no operation key or receipt to recognize a completed run
  **(inferred)** (`apps/server/scripts/phase-b-recovery.mjs:586-639`,
  `apps/server/tests/postgres/phase-b-runtime-role.test.js:328-346`).
- **Recovery evidence — partial.** The code uses a serializable transaction, locks, pre/post counts,
  rollback and protected-family identity reconciliation. Reports are optional; there is no durable
  actor/target-bound recovery receipt, and row-by-row identity reconciliation is limited to the
  protected Phase B families (`apps/server/scripts/phase-b-recovery.mjs:371-399,485-500,611-639`,
  `apps/server/scripts/phase-b-clean-target-restore.mjs:20-46`). Disposable PostgreSQL tests do
  exercise a successful restore and round-trip for selected rows and protected families (details
  below; `apps/server/tests/postgres/phase-b-runtime-role.test.js:310-346`,
  `apps/server/tests/postgres/pipeline-handoff-races.test.js:164-187`).

**Raw SQL and interpolation.** `identifier()` accepts only `/^[A-Za-z_][A-Za-z0-9_]*$/` and quotes the
identifier; inventory normalization checks the frozen schema hash, count and public-table mapping
(`apps/server/scripts/phase-b-recovery.mjs:83-90,116-139`). Adapter table identifiers in locks,
counts, reads and `INSERT` come from that normalized inventory. `INSERT` column identifiers come
from `Object.keys(row)`; they are regex-validated and quoted, but are not checked against a per-table
column allow-list. Snapshot row values are bound as `$n` parameters
(`apps/server/scripts/phase-b-recovery.mjs:451-519`). The optional transfer-job id and unresolved
flag are also bound parameters (`apps/server/scripts/phase-b-recovery.mjs:276-300`). The adapter's
SQL templates interpolate only the `readOnly` boolean, the `Math.max(1, Math.floor(lockTimeoutMs))`
expression, normalized table identifiers, and validated column identifiers; the advisory lock
value is bound as a parameter (`apps/server/scripts/phase-b-recovery.mjs:371-375,451-519`). In
`phase-b-backup.js`, table identifiers come from the fixed Phase B map and the interpolated
row-security setting is restricted to `on` or `off`; its `SELECT` statements contain no snapshot
row data (`apps/server/src/modules/project-manager/application/phase-b-backup.js:798-803,839-870`).
The facade's `$queryRawUnsafe`/`$executeRawUnsafe` API itself does not validate caller SQL
(`apps/server/scripts/phase-b-recovery.mjs:259-272`); the observed composed call sites use the
fixed statements and identifier sources above. I found no snapshot row data value interpolated
into SQL text; snapshot-derived column identifiers are the noted validated exception **(inferred
from the complete files read)**.

**Tenant/business scope.** Neither CLI accepts `tenantId` or `businessId`, and `extractSnapshot`
reads all configured snapshot models without a tenant filter
(`apps/server/scripts/phase-b-clean-target-restore.mjs:20-46`,
`apps/server/scripts/phase-b-protected-export.mjs:22-45`,
`apps/server/src/modules/project-manager/application/backup-service.js:2072-2133`). The Phase B
family validators check their own tenant/business/project relationships, but do not scope the
whole snapshot (`apps/server/src/modules/project-manager/application/phase-b-backup.js:286-312,493-641,697-779`).
**Inference:** a whole-installation snapshot can therefore carry rows from multiple tenants into an
empty target; any existing row from any tenant in the 219-table inventory causes the clean-target
check to refuse, rather than deleting or replacing that tenant's rows
(`apps/server/scripts/phase-b-recovery.mjs:460-473,586-639`). The two target-local transfer tables
are not part of that 219-table census, so its empty-target proof alone does not establish those
tables are empty (`apps/server/scripts/phase-b-recovery.mjs:29-35,60-63,460-473`).

**D-D5 and approval boundary.** D-D5 in the Visual Office design selects option C for the Office
contract, protected export and offline verifier only; it defers Office clean-target restore and
production recovery (`docs/architecture/2026-10-22-visual-office-zuri-client-design.md:408-410,455-461`).
The generic Phase B runner exposes a clean-target insert/apply path, beyond an export/verifier-only
capability (`apps/server/scripts/phase-b-recovery.mjs:618-630`). D-D5 is Office-specific, and this
runner explicitly refuses Office-design custody in export and restore, so it is not an Office
recovery route and does not implement Office restore
(`apps/server/scripts/phase-b-recovery.mjs:574-576,641-658`; refusal tests:
`apps/server/tests/integration/phase-b-recovery.test.js:199-217`). The separate Phase B decision
describes an offline clean-target operator command but does not authorize a live or production run
(`docs/architecture/project-manager-system/26-PHASE-B-RECOVERY-AND-ERASURE-DECISION.md:121-142,688-696`).
The OR0 managed-blob recovery request remains proposed and `implementation_authorized: false`; it
also says these JSON hooks do not constitute a managed-blob transfer package
(`docs/change-requests/project-manager/compact-managed-blob-recovery-or0-20261029.md:1-9,588-605`).

**Tests and workflow evidence reviewed.** The integration test uses a fake adapter and stub
insertion for its positive confirmation case, and its CLI cases cover help and bounded refusal
(`apps/server/tests/integration/phase-b-recovery.test.js:607-644,882-887`). Actual PostgreSQL
acceptance cases also exist: the Phase B runtime-role test exports and restores into a fresh
embedded target, then checks round-trip rows, six protected families, retained audit linkage and
nonempty-target refusal (`apps/server/tests/postgres/phase-b-runtime-role.test.js:310-346`; the
helper creates and owns the embedded cluster and derives the recovery URL from it:
`apps/server/tests/helpers/pm-role-target.js:19-64`). The pipeline handoff race test also performs
a process export/restore and checks selected dependency, audit and receipt lineage
(`apps/server/tests/postgres/pipeline-handoff-races.test.js:164-187`). The managed-blob race test
checks protected export and refusal before insertion for reserved references
(`apps/server/tests/postgres/managed-blob-recovery-races.test.js:272-315`). These test definitions
are positive code evidence, but were not run during this assessment.

The compact PostgreSQL workflow path filters mention the recovery script and integration test,
but its listed commands run compact baseline, transfer integration and Marketing tests
(`.github/workflows/compact-postgres.yml:23-24,58-59,99-111`). The general governance workflow has
a PostgreSQL test step, conditional on its test-selection result
(`.github/workflows/governance.yml:563-569`). Workflow enumeration found no dedicated Phase B
workflow **(inferred)**.

**Missing evidence and non-binding recommendation.** Missing: an owner-approved operation scope
and target profile; a signed, retained input/manifest bound to actor and target; a durable audit
event or equivalent receipt; an operation key and tested replay contract; evidence that includes
all target-local tables and records the complete row reconciliation; and an explicit production
authorization boundary, plus complete row-by-row identity proof across every inserted model. The
script source and test definitions do not supply those items
(`apps/server/scripts/phase-b-recovery.mjs:550-712`,
`apps/server/scripts/phase-b-recovery-hooks.mjs:91-121`,
`apps/server/tests/integration/phase-b-recovery.test.js:607-644,882-887`,
`apps/server/tests/postgres/phase-b-runtime-role.test.js:310-346`).

My **non-binding** recommendation is **(b) record any exception with the missing evidence and a
strictly bounded scope**, if the owner chooses to retain this operator path. Do not treat that as
production approval. Whether to route it through a service, record an exception or retire it is the
owner's decision; D12 remains **DEFERRED** and no production apply is approved
(`docs/architecture/2026-10-22-visual-office-zuri-client-design.md:455-461`,
`docs/architecture/project-manager-system/26-PHASE-B-RECOVERY-AND-ERASURE-DECISION.md:688-696`).

**Not verified.** The script was not executed; no database was connected or inspected, and no
schema or migration was changed. The test and workflow definitions cited above were read but not
run; no live target, production role or recovery receipt was verified. Inspected workflow evidence:
`.github/workflows/compact-postgres.yml:23-24,58-59,99-111` and
`.github/workflows/governance.yml:563-569`.

Verified: none of the three backfill scripts mentions "audit", and the drop migration contains no
`AuditEvent` insert; its counts exist only as `RAISE NOTICE` output.

**What is missing**

1. Audit evidence for the drop migration and the two backfills (an `AuditEvent` row or an equivalent manifest).
2. An immutable input record (hash of the input set) per script.
3. Recovery evidence beyond "restore from backup", including the untested parts the runbook itself lists (production-volume run, Step 6, Steps 3, 4 and 9, runbook `:229-231`).
4. The assessment of `phase-b-recovery.mjs` now exists in this note (v0.1.2). Remaining gaps are
   tenant/target scope, durable audit and replay evidence, complete target/recovery receipts and an
   owner-approved path. None of the findings approves production apply.
5. A decision, for each script, between routing it through a service and recording an exception
   with the evidence above. The assessment is non-binding; the owner decides, and D12 remains
   deferred.

## Suggested next step (not a decision)

D10 is the only item whose date has lapsed and whose gap is smallest and self-contained: a decision
on the idle limit, then an implementation that reads the existing `lastSeenAt` plus the multi-instance
tests. D9 and D12 need an authorised host and per-script work respectively.

## Version history

| Version | Date | Author | Change |
|---|---|---|---|
| 0.1.0 | 2026-11-25 | Claude Sonnet 5.5 | Initial evidence collection for deferred D9, D10 and D12; three read-only passes, key claims re-verified against source. |
| 0.1.1 | 2026-11-26 | Claude Sonnet 5.5 | Add status update (D10 now ADR-124, owner decision, PR #865); correct the FORCE RLS count (73 files, 120 statements, not 137). From the gap analysis (G15). |
| 0.1.2 | 2026-11-30 | Claude Sonnet 5.5 + Codex gpt-6-luna | Assess phase-b-recovery.mjs against D12 (G7); D12 remains deferred. |
