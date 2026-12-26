# Database Migration Notes — SQLite → PostgreSQL

| Field | Value |
|-------|-------|
| **Version** | 1.0.12 |
| **Status** | Approved |
| **Author** | Claude (build agent) |
| **Created** | 2026-08-11 |
| **Last Updated** | 2026-09-23 |

The MVP schema was designed to move to Postgres without semantic changes.

FR-043 adds nullable `Project.businessId` alongside the existing `workspaceId`.
The additive backfill copies `Workspace.businessId`; null is retained only for
explicit portfolio/tenant shared Projects. The generated Postgres schema carries
the same relation and index, so export/import preserves both UUID references.

## What already migrates cleanly

- All enums are persisted as `String` + validated by Zod — swap to native Postgres
  enums later (optional) or keep text + CHECK constraints.
- UUID PKs are application-generated (`crypto.randomUUID` via Prisma `uuid()`)
  — no SQLite-specific identity.
- JSON columns are `String` in SQLite; change to `Json` type in Postgres and drop
  the stringify/parse layer incrementally (`safeParse` helpers isolate this).
- No SQLite-specific SQL is used anywhere (pure Prisma client API).

## Migration procedure (recommended)

1. Change `datasource db` provider to `postgresql`, set `DATABASE_URL`.
2. Optionally upgrade `String` JSON fields to `Json` and adjust the (small) JSON
   helper layer.
3. `prisma migrate dev` to generate the initial Postgres migration.
4. Move data by **domain-level export/import**, not file copy:
   - `GET /api/backup/export` on the SQLite instance → snapshot JSON,
   - `POST /api/backup/import {confirm:true}` on the Postgres instance
   (snapshot format is provider-agnostic).
5. Re-run the full test suite; integration tests are provider-independent.

## Migration discipline — production columns come from `supabase/migrations/` only

Three files describe the schema and they are not interchangeable:

| File | What it is | How it reaches a database |
|---|---|---|
| `prisma/schema.prisma` | the canonical model; SQLite for dev and test | `prisma db push` — the file IS the migration locally, so a field with no migration file is normal here |
| `prisma/schema.postgres.prisma` | GENERATED from the canonical model (`npm run db:pg:schema`); what production is supposed to match | never applied directly |
| `supabase/migrations/*.sql` | the production lineage | applied by an operator on the owner's instruction (ADR-057), dry run first |

So a column that exists in the schema but in no Supabase migration is a column
production does not have, and every Prisma query that selects it — including
`GET /api/backup/export`, which selects every column of every snapshot model —
fails there while every local test passes. That happened with
`RawExternalRecord.artifactId` from 2026-08-29 to 2026-09-05
(`.brain/rca/2026-09-06-a-schema-column-with-no-migration.md`).

**The rule:** a change that adds a model or a column to `prisma/schema.prisma`
ships, in the same change, an idempotent migration under `supabase/migrations/`
(`CREATE TABLE IF NOT EXISTS` / `ALTER TABLE … ADD COLUMN IF NOT EXISTS`, header
comments with `@req`/`@spec`, and the "NOT APPLIED" note naming the operator
step) and a `prisma/migrations/` twin for local history. Applying is a separate,
owner-instructed step and is never claimed by the change that writes the file.

**The guard:** preflight `schema-migration-drift` (Check 18,
`scripts/schema-migration-drift.mjs`) parses the columns every model declares in
`prisma/schema.postgres.prisma` and every `CREATE TABLE` / `ALTER TABLE … ADD
COLUMN` across `supabase/migrations/*.sql` — comment-stripped, string literals
blanked, `IF NOT EXISTS` and quoting tolerated, DDL inside `DO $ … $` blocks
included — and raises a CRITICAL for any declared column no migration creates.
It is a static diff and touches no database, so CI runs it on every pull
request.

**What the guard cannot see, and the check that replaces it.** Check 18 compares
columns. It says nothing about the *security block* a new table needs — row
security enabled and forced, the `zuri_app_runtime_all` policy, and `REVOKE ALL
… FROM public, anon, authenticated, service_role` — and no static check can, because
several migrations create that policy inside a `DO` loop over `pg_class` rather
than per table. Scanning the SQL text for `CREATE POLICY` reports 75 of 84 tables
as missing one; on the database, 83 of 84 have one. A file-based guard here would
be almost entirely false positives and would be muted, which is the failure this
document already warns about one section up.

So the check is operational, not static. **After applying any migration that
creates a table, and before reporting the apply as done, ask the database:**

```sql
select c.relname,
       c.relrowsecurity                                              as rls,
       c.relforcerowsecurity                                         as forced,
       (select count(*) from pg_policies p where p.tablename = c.relname) as policies,
       (select count(*) from information_schema.role_table_grants g
         where g.table_name = c.relname and g.grantee = 'service_role')  as service_role_privs
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relname = '<NewTable>';
```

Expected: `rls=t forced=t policies>=1 service_role_privs=0`.

**A version is an identity, not a label — and git will not defend it.**
`supabase_migrations.schema_migrations` is keyed on the 14-digit version. Two
migration files may carry the same one with different names, and git merges both
without a conflict, because nothing about them overlaps textually. Afterwards,
whichever ran first owns the receipt and every version-keyed tool — `supabase db
push` included — reads the other as already applied and skips it in silence.
Check 18 cannot see it either: it asks whether *some* file creates a column, and
one does.

This happened twice on 2026-09-06. `20260906120000` was claimed by
`record_pre_lineage_tables_and_columns` and `server_line_jobs`, caught in review
and renumbered before merge. `20260906180000` was claimed by
`line_conversation_job_rls_policy` and `line_oa_rich_menu_job`, and was **not**
caught: both merged, the first was applied and receipted, the second's DDL was
applied with no receipt it could own, and the lineage stopped describing the
database it governs. Both pairs came from branches cut before the other's file
existed, which is the ordinary way two people choose the same timestamp.

`tests/unit/migration-version-uniqueness.test.js` now fails on a duplicate
prefix in either migration directory. Unlike the security-block check above,
this one is exact and static — it compares file names and nothing else — so it
belongs in CI rather than in a runbook. **`policies=0` with
`rls=t` is the dangerous shape** — it denies every row to every role that is not
the table owner and does not hold BYPASSRLS, so it is invisible while the runtime
connects as `postgres` and fails closed the moment it does not. `LineConversationJob`
landed exactly that way on 2026-09-06 and was repaired by
`20260906180000_line_conversation_job_rls_policy.sql`; the same apply also showed
`service_role_privs=7`, because Supabase default privileges re-grant on every new
table and only a per-table `REVOKE` in the creating migration takes it back. It deliberately anchors on the generated Postgres schema and not on
`prisma/schema.prisma`: a check on the dev schema would fire on every ordinary
`db push` change and be muted within a week. Presence only — types, defaults
and indexes are out of its scope.

**The baseline:** `docs/.schema-migration-baseline.json` listed the drift that
existed on 2026-09-06 when the check landed — 33 columns across `PersonCredential`,
`PasswordResetToken`, `PlanImportReceipt` and eight `Workstream` execution-contract
columns, all of which the deploy-role session verified production already had,
created outside the lineage. They were repaid to zero the same day by a
**recording** migration (`20260906120000_record_pre_lineage_tables_and_columns.sql`:
every statement `IF NOT EXISTS` or guarded, a no-op on production). The file
stays and may only shrink; preflight reports an entry that gains a migration so
it can be removed. A baseline entry is repaid by a migration file, never by
checking that production happens to have the column — the guard reads files,
not databases, and that is what makes it runnable in CI.

**`ALTER DEFAULT PRIVILEGES` only reaches the grantor that runs it, and this
schema has two.** The sentence above — "Supabase default privileges re-grant on
every new table" — has a mechanism, and knowing it changes what a hardening
migration can honestly claim. `pg_default_acl` is keyed on
*(grantor role, schema, object type)*, and the entry consulted when an object is
created is the one belonging to **whichever role creates it**. In `public` there
are two grantors, measured on production 2026-09-07:

| grantor | table | sequence | function |
|---|---|---|---|
| `postgres` | `postgres`, `zuri_app_runtime` | `postgres`, `zuri_app_runtime` | `postgres` |
| `supabase_admin` | + `anon`, `authenticated`, `service_role` | + `anon`, `authenticated`, `service_role` | + `anon`, `authenticated`, `service_role` |

Migrations here run as `postgres` (`DIRECT_URL`; `select current_user` confirms
it), so `20260906235000_revoke_service_role_on_public.sql` and
`20260907130000_revoke_execute_on_public_functions.sql` cleaned the `postgres`
row and could not touch the `supabase_admin` row — `ALTER DEFAULT PRIVILEGES`
silently addresses only the executing role's own entry, and `FOR ROLE
supabase_admin` needs membership of that role, which `postgres` does not have on
hosted Supabase. Both migrations did exactly what they say for the grantor they
own. Neither made `public` unconditionally safe for a future object, and
`20260907130000`'s header — which records `pg_default_acl type 'f' (postgres)` —
is accurate about what it measured while reading, to a hurried eye, like total
closure.

What follows, and what does not. Objects created by app migrations are created
by `postgres`, so the ordinary path lands clean and **no live exposure exists**:
on 2026-09-07 `role_table_grants` returned zero rows for all three API roles and
`public` held no functions. The `supabase_admin` row bites only for an object
created *by* `supabase_admin` — some platform and extension operations — and it
is stock Supabase state present in every project, so treat it as the platform's
default rather than a defect this repo introduced or can repair. `service_role`
is the one to watch if it ever does bite: `rolbypassrls = true`, so RLS is not a
second line of defence behind it (`anon` and `authenticated` are `false`).

So a migration may claim it closed the default grant **it grants**, never that
`public` is closed. When one lands, read both rows:

```sql
select pg_get_userbyid(defaclrole) as grantor,
       case defaclobjtype when 'r' then 'table' when 'S' then 'sequence'
            when 'f' then 'function' when 'T' then 'type' end as objtype,
       defaclacl::text as acl
from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace
where n.nspname = 'public' order by grantor, objtype;
```

The `postgres` row is the project's to keep clean and the thing a migration is
answerable for. The `supabase_admin` row is the platform's; record it, do not
report it as closed, and do not write a migration that pretends to close it.

## Production lineage reconciliation — ADR-104

When the repository contains a migration whose exact effect is already present
but `supabase_migrations.schema_migrations` does not contain its version, do not
run the whole pending backlog. Historical files may contain unguarded renames,
drops or backfills that are safe only once. The operator must first prove the
effect from the live catalog, then record the version with the controlled
operator tool. A migration SQL file must never insert its own ledger row.

When an effect is absent, apply the reviewed `supabase/migrations/*.sql` file in
the allowlisted order, record its receipt, and verify the resulting table,
RLS/policy and grant state. The owner-approved procedure for the current PM/OKR
reconciliation is in
[`docs/runbooks/production-migration-reconciliation.md`](runbooks/production-migration-reconciliation.md)
and is governed by ADR-104. It uses the direct Supabase connection, a redacted
preflight/snapshot, a rolled-back dry run and an explicit `--apply` gate. Docker
Compose image replacement is a separate release decision; the container never
mutates this external database on startup.

### Recorded production apply — 2026-09-23

The owner-approved operator run completed after PR #533 merged at commit
`119f98639fa7efa03d0157fe0b7c6eccf044026c`:

| Evidence | Result |
|---|---|
| Target | Supabase `qcnmhyglarzcpudjorzc`, PostgreSQL 17, `public` |
| Apply | `APPLIED`, 11/11 allowlisted steps; 7 historical effects recorded and 4 additive migration files plus hardening applied/recorded |
| Ledger | 107 total rows after apply; all 11 expected version/name pairs present |
| Snapshot | Redacted logical snapshot SHA-256 `39619a2064b9ba7f5beb8222201747fae622cc85dbb27aca8026cf37a3de2d9f` |
| Post-apply security | 7 target tables present; forced RLS and one runtime policy each; 8 runtime grants each; 0 `service_role`/Data API grants |
| Data effect | New target-table row counts all 0; `BusinessGoal.perspective` and `BusinessGoal.isWig` present |
| Runtime | `/api/health` returned `status=ok`, `db=ok`, latency 103 ms |
| Docker image | Not replaced by this database step; release source reconciliation remains a separate gate |

This receipt proves the database migration lane only. It is not an application
deployment or a claim that the currently running Docker image contains the
merged PM/OKR/approval code.

## Supabase cutover — concrete steps (FR-030, ADR-007 P4)

The lab stays SQLite (`prisma/schema.prisma`); production is generated, not hand-edited:

1. `npm run db:pg:sql` — regenerates `prisma/schema.postgres.prisma` and emits
   `prisma/postgres/0001_init.sql`. The generated Postgres schema uses a separate
   `@zuri/prisma-postgres` client; the default `@prisma/client` remains
   SQLite for the lab/test provider.
2. In `.env` (see `.env.example`): set `DATABASE_URL` to the Supabase **pooler** URL and
   `DIRECT_URL` to the **direct** connection (migrations use direct, runtime the pooler).
3. Apply the DDL against Supabase: `prisma db execute --file prisma/postgres/0001_init.sql
   --schema prisma/schema.postgres.prisma` (or `prisma migrate deploy`).
4. Data move, **UUID-preserving** (printed docs / LINE bindings / ExternalRef keep
   resolving — the hard rule): `npm run db:pg:export` on the SQLite box → `snapshot.json`;
   then, with `DATABASE_URL` pointed at Supabase, `npm run db:pg:import` (refuses a
   non-empty target). `importSnapshot` recreates each row with its original id.
5. Production installs run `scripts/generate-prisma-clients.mjs`; `src/lib/db.js`
   selects the Postgres client when a server-provided URL is
   `postgres:`/`postgresql:` and keeps SQLite when the URL is `file:` in local
   development. Production fails closed when no server-provided Postgres URL
   exists; it never falls back to a credential embedded in source. Next.js
   production-build analysis may run without the runtime URL, but deployed
   requests fail closed until the server environment is configured. Re-run the
   suite against the selected provider; integration tests remain
   provider-independent.

### Application identity and review queue deployment (FR-076 / FR-078)

The private customer projection and the application RBAC store are separate
boundaries. The following tracked Supabase migrations provision the application
schema and project only the verified customer scope into it:

- `20260818084011_application_schema.sql` — Prisma/Postgres application schema,
  RLS enabled on public application tables and no `anon`/`authenticated` table
  grants;
- `20260818084047_application_smartgift_identity.sql` — Wannapa Workspace,
  `TNT-ETOHGROUP`, all four Businesses, `PER-BOSS` tenant employment and one
  `CUSTOMER_DATA_REVIEWER` binding for `BUS-SMARTGIFT`.
- `20260818090201_customer_review_runtime_login.sql` — a dedicated,
  unprivileged `zuri_customer_review_login` that may `SET LOCAL ROLE
  zuri_app_runtime` and has no direct private-schema grants.

The review adapter must receive an explicit server-only
`ZURI_CUSTOMER_REVIEW_DATABASE_URL` using the dedicated login, pointing at the
private `zuri_core` database connection. Provision its password with
`scripts/provision-customer-review-runtime-login.mjs` using deployment-only
`ZURI_ADMIN_DB_URL` and `ZURI_CUSTOMER_REVIEW_DB_PASSWORD` environment values;
the admin URL is never the review runtime URL. It must never be inferred from a
browser URL or a Data API client.

### Phase 1 runtime connection metadata (FR-079 / ADR-031)

Production Phase 1 connection metadata belongs to the private `zuri_core` schema,
not the exposed Data API. Apply
`supabase/migrations/20260818040000_phase1_line_runtime_connections.sql` only
after the production tenant/bootstrap migration. It creates provider,
Business-scoped connection and opaque credential-reference tables, forced RLS,
read-only `zuri_line_smartgift_ro` access, and the database-enforced single
`ACTIVE PRIMARY` `PHASE1_LINE_LLM` index. It does not create or migrate raw
provider credentials; those remain in the owner-selected external secret manager.

`prisma/postgres/0002_phase1_line_primary_connection.sql` is the corresponding
generic Prisma/Postgres lab invariant for the canonical SQLite schema. It is not
a substitute for the private Supabase migration or its role/RLS grants.

### Phase 1 Supabase Vault resolver (FR-080 / ADR-032)

Apply
`supabase/migrations/20260818050000_phase1_line_supabase_vault_resolver.sql`
after the connection metadata migration. It creates the `zuri_line_runtime`
NOLOGIN role, allows the dedicated login to set it locally, and exposes only the
`zuri_core.resolve_phase1_line_secret` `SECURITY DEFINER` function. The function
rechecks active primary connection scope and reads
`vault.decrypted_secrets.decrypted_secret`; no app/Data API/read-only role gets a
direct Vault view grant. The application stores only
`supabase-vault:<uuid>` in `IntegrationCredential.secret_ref`.

The migration has an apply-time guard requiring the migration executor (which
becomes the function owner) to resolve and `SELECT` the Vault decrypted view. A
live proof must record `pg_get_userbyid(p.proowner)` for the resolver and confirm
`has_table_privilege(function_owner, 'vault.decrypted_secrets', 'select')`, plus
the expected execute/revoke boundary. If this precondition fails, the migration
stops before creating a non-functional resolver.

The Supabase CLI was not available in this workspace, so the migration is a
reviewed repository artifact and static contract tests cover it. Applying it to
a live project, creating the Vault secret, recording its opaque UUID in the
metadata UI and proving the dedicated role are still production gates.

## DB boundary — Zuri DB ≠ MSP DB (do not merge)

MSP persists in **its own store** (the `D:\msp` repo, reached over stdio), configured by
`MSP_DB_URL` / `MSP_DB_PATH` — never `DATABASE_URL`. `src/lib/db-boundary.js`
(`assertDbBoundary`) refuses a shared store at startup. MVP may share one Postgres
*instance* but must use a separate database/schema/role, because MSP and Zuri have
different lifecycles: an MSP migration failure must never drag CRM/audit/invoice down.
DuckDB remains a local cache/analytics/eval tier — not the transactional store.

## Applied — knowledge candidate Business gate (TASK-ZAI-099, 2026-09-15)

`20260914150550_knowledge_candidates_business_toggle.sql` was applied to
production on 2026-09-15 under ADR-057, according to the operator evidence
captured in ROADMAP revision 2.95.0b. The pre-apply inventory was read-only
from the web container's own environment; the target migration version and
`Business.knowledgeCandidatesEnabled` column were absent, the required roles
were present, and the transaction dry run was rolled back after verification.
The committed apply recorded ledger version `20260914150550`; the post-apply
check found four Business rows with `knowledgeCandidatesEnabled = false`.

The additive column was applied before deploying `main` `087f3025`, which was
built as `zuri-ai-web:release-087f3025` and started with
`docker compose up -d --remove-orphans`. The recorded checks showed the web
container healthy, `/api/health` and `/login` returning 200, the LINE worker
returning 200/IDLE, both compose overlays present, and
`ZURI_LINE_SERVER_ENABLED=true`. This worker did not access production or
rerun those checks.

Activation for the former SmartGift Business is historical (ADR-119 removed that
Business from Zuri). No activation is claimed here: the flag was false for all four Businesses in the
recorded post-apply inventory. Enabling it must use
`business-knowledge-candidates-service.js` (or the audited PATCH route), with
the target Business's expected version, `requestedBy`, and reason, and must
produce the `KNOWLEDGE_CANDIDATES_ENABLED_CHANGED` AuditEvent. The
`apps/server/scripts/enable-smartgift-knowledge-candidates.mjs` helper is
dry-run by default; its `--apply` path was not run in this worker because no
current owner instruction was supplied and production mutation is outside this
worker's scope.

## Applied — conversation sessions, LINE job session, and the backfill (TASK-ZAI-108, 2026-09-16)

Two migrations from FR-243/ADR-094 — `20260916090000_crm_conversation_sessions.sql`
(the `ConversationSession` table, `Message.sessionId`, `ConversationEvent.sessionId`,
`LineOaAccount.sessionIdleTimeoutMinutes`) and `20260916120000_line_job_session.sql`
(`LineConversationJob.sessionId`) — were applied to production on 2026-09-16 under
ADR-057, operator session Claude Sonnet 5. Read-only inventory first (ledger tail,
target versions absent, the four new columns absent, both roles present), then both
files run together inside one transaction and rolled back with the same
verification queries run mid-transaction (columns, the five FKs, RLS forced, grants
scoped to `zuri_app_runtime`/`zuri_web_login`), then re-run and committed with the
two ledger rows. A fresh connection confirmed both ledger rows, the table present
with 0 rows, and 236 `Message` rows still unsessioned (expected — the backfill runs
next).

The backfill (`apps/server/src/modules/crm/conversation-session-backfill.js`) has no
route to the production image — the runtime container carries no `vite-node`,
`vitest`, `tests/` directory or `vitest.config.js`, so the documented
`backfill-conversation-sessions.mjs` invocation cannot run there. Its pure grouping
logic (`planSittings`, `sittingIndexAt`, and the idle-timeout/session-code helpers
from `conversation-session-service.js`) was ported verbatim into a raw-SQL `pg`
script and run the same way as the migration: dry run first (report only, rolled
back), then applied inside one transaction. Result on the real production data — 6
conversations, 236 messages: 38 sessions created, all 236 messages assigned, all 49
reply-linked `LineConversationJob` rows assigned, 2 of 3 unsessioned
`ConversationEvent` rows assigned and the third left alone because it is a `FOLLOW`
event that occurred 40 seconds before that conversation's first message — outside
every session's window under the same rule the live application would apply.
`Message` rows with no session after apply: 0.

`main` (`0f5a47fc`, including PR #422) was then built as
`zuri-ai-web:release-0f5a47fc` and deployed via `docker compose up -d
--remove-orphans` from `apps/server` — migration before deploy, on purpose, because
the new image's Prisma client reads the new columns. The redeploy kept the ADR-061
overlay: `com.docker.compose.project.config_files` names both `docker-compose.yml`
and `docker-compose.line-server.yml`, `ZURI_LINE_SERVER_ENABLED=true`, `/api/health`
and `/login` both 200, and `zuri-ai-line-worker-1` logs a clean
`{"event":"line.worker.tick","status":200,"outcome":"IDLE"}`.

## Pending — POS screen lock (FR-301, ADR-127)

`apps/server/supabase/migrations/20261225120000_pos_screen_lock.sql` adds the
`Session` counter columns and the `StaffPosPin` and `CounterLockSetting` tables.
It has not been applied to any database by the change that wrote it.

**Apply it before deploying that code.** Sign-in and every session read select
the new columns, so a code deploy first breaks all sign-in. The same deployment
needs `ZURI_PIN_PEPPER` (at least 32 characters) in the Server environment before
the lock can be enabled.

## Cautions

- `AuditEvent` stream should be append-only in Postgres too (no updates/deletes;
  consider a DB-level rule).
- SQLite dates round-trip as ISO strings in snapshots; Prisma coerces on create —
  verified by the round-trip test.
- Do NOT copy `dev.db` into anything production — per INTEGRATION-MAP, migration
  is export → schema migration → import/reconciliation.
