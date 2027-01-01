---
id: ZAI:PLAN-ESI-03-PUBLIC-API-DATABASE-ISOLATION
version: "0.1.0"
doc_type: design
status: candidate
source_of_truth: false
domain: integration
prior_art:
  - docs/plans/EXTERNAL-SERVICE-INTEGRATION-PLAN-20261231.md
  - docs/decisions/ADR-133-EXTERNAL-SERVICE-INTEGRATION-BOUNDARY.md
  - docs/decisions/ADR-018-SUPABASE-PRODUCTION-TENANT-ISOLATION.md
  - docs/decisions/ADR-114-ZURI-AI-PRODUCTION-TARGETS.md
checked_at: "2027-01-01"
checked_base_revision: "1b6763e50"
---

# ESI-03 — database isolation for the public API

A candidate design for owner review. It changes no code, schema or deployment
and applies nothing. It implements decision 4 of
[ADR-133](../decisions/ADR-133-EXTERNAL-SERVICE-INTEGRATION-BOUNDARY.md) for the
one data read ESI-02 exposes, `GET /api/v1/businesses`, and sets the pattern for
later routes. Paths are relative to `apps/server/` unless they start with
`docs/`.

## 1. Goal and non-goals

Goal: the database, not only application code, limits what a request on
`/api/v1` can read.

Not in this slice: tightening the web application's own policies, write access,
per-Tenant limits (ESI-04), or any change to production.

## 2. What exists

- The web runtime roles are named in every policy, for example
  `zuri_app_runtime_all ... using (true)`
  (`supabase/migrations/20260822204604_canonical_iam_runtime_role_cutover.sql:117`).
  No policy in `supabase/migrations/` was found without a role list, so a new
  role that is not a member of those roles sees no row until given a policy.
- The public read is `src/modules/business/application/business-public-read.js`.
  It reads `Business` only: `id`, `code`, `name`, filtered by `tenantId`,
  `status` and the bound ids. It already accepts the database client as a
  parameter.
- The credential is resolved before any Tenant is known
  (`src/modules/identity/api-access-auth.js`, `resolveServiceCredential`).
- Transaction-local Tenant settings are already used by the project feature
  repository (`bindPostgresScope`).
- The self-hosted compose file builds the schema with `prisma db push`
  (`docker-compose.yml:306`), which creates no role and no policy.
- A Compact self-hosted install is built from the Prisma DDL plus
  `COMPACT_SECURITY_SQL`, not from `supabase/migrations/`
  (`scripts/compact-baseline.mjs`). It revokes database access from `PUBLIC`,
  forces row security on every table and asserts an exact policy count
  (`scripts/lib/compact/security.mjs`, `scripts/lib/compact/database.mjs`).
- PostgreSQL tests run on a disposable embedded cluster
  (`vitest.postgres.config.js`).

## 3. Approaches

| | How | Gains | Costs |
|---|---|---|---|
| **A, chosen** | `/api/v1` data reads use a second database login | Least privilege holds even when a handler forgets its filter; no path from that connection to the web role | A second secret and connection string for the operator |
| B | One login; `SET LOCAL ROLE` inside each transaction | No new secret | One forgotten or reset statement runs with the web role's full access; contradicts ADR-133 decision 4 |

The owner chose A on 2027-01-01, asking for the standard, security-first option.

## 4. Design

### 4.1 Database objects

One SQL migration, written so that it also runs on a self-hosted database where
the web roles do not exist:

- Role `zuri_public_api_login`: `LOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER
  NOCREATEDB NOCREATEROLE NOREPLICATION`, member of no role, **no password in the
  migration**. It refuses to continue if a role of that name already exists with
  more than this, including any membership or grant. A second apply is a no-op.
- Role settings: a connection limit, plus `default_transaction_read_only = on`
  and a short `statement_timeout` as safety nets. The session can change the
  last two, so they are not controls.
- Grants: `CONNECT` on the current database, `USAGE` on schema `public`, and
  column-level `SELECT (id, "tenantId", code, name, status)` on `Business`. No
  other table, sequence or function is granted to it. What it inherits through
  `PUBLIC` is listed in 4.3.
- Row security enabled on `Business`, with two `SELECT` policies for this role,
  one permissive and one `AS RESTRICTIVE`, with the same predicate. Permissive
  policies add up, so the restrictive one keeps a later or out-of-band policy
  without a role list from widening this role.

```sql
using (
  "status" = 'ACTIVE'
  and "tenantId" = nullif(current_setting('zuri.api_tenant_id', true), '')
  and "id" = any (string_to_array(nullif(current_setting('zuri.api_business_ids', true), ''), ','))
)
```

An unset setting gives `NULL`, so no row matches.

The migration does not `FORCE` row security. `FORCE` changes behaviour only for
the table owner, which is not this role, and on a self-hosted install whose
owner is not a superuser it would hide every Business from the web application.
ADR-133 says "forced policies"; its wording should become "row security the
role cannot bypass" when it is accepted.

### 4.2 Application

- `ZURI_PUBLIC_API_DATABASE_URL`: the connection string of the new login.
- `src/modules/integration/public-api/db.js` owns a second Prisma client and one
  helper, `withPublicScope(viewer, fn)`: open a transaction, set both settings
  with `set_config(..., true)`, run `fn(tx)`. The settings end with the
  transaction, so they are safe with either pooler mode.
- The URL goes through `resolvePostgresUrl` like the web URL, so pooler
  parameters are the same. It carries a `connection_limit` low enough that two
  app instances during a deploy stay under the role's limit; 03b states both
  numbers.
- `listBoundBusinesses` loses its `db = prisma` default: a handler that forgets
  `tx` must fail, not read with the web role. The businesses route passes `tx`.
- **Fail closed.** On PostgreSQL, a missing URL, an unreachable database or a
  failed self-check answers 500, logs a distinct code for each cause, and runs
  no query on the web client. SQLite (development and tests) has no row security
  and keeps the single client.
- **Self-check**, cached only on success, before the first read:
  - `current_user` is the expected role; it is not superuser, cannot bypass row
    security, owns nothing and is a member of no role;
  - in non-system schemas, counting column grants, views and foreign tables, it
    can read only `Business`, only the five columns, and can write nothing;
  - row security is on for `Business` and the policies that apply to the role
    are exactly the expected ones;
  - the database is the same one the web connection uses.
- Credential lookup, Tenant status, last-used time and rate limiting stay on the
  web connection. They run before the Tenant is known and return no business
  data.

### 4.3 What this protects against, and what it does not

| Failure | Protected |
|---|---|
| A handler forgets its Tenant or Business filter | Yes, by the policy |
| A handler reads another table or writes | Yes, no privilege |
| A handler reaches code that uses the web client | **Not by the database.** Handlers pass `tx`; data-read functions have no default client; a guard test walks the imports of `src/app/api/v1/` and the public reads; a route test proves the query ran as the new role |
| Arbitrary SQL execution inside the public connection | **Partly.** See below. Public code uses no raw SQL except the `set_config` call |
| The credential resolver itself is wrong | No. That stays application code, covered by FR-317 tests |

An attacker with arbitrary SQL on this connection cannot read other tables or
columns, but can:

- set the Tenant settings and read another Tenant's active `Business` ids, codes
  and names;
- turn off the read-only and timeout settings;
- use what `PUBLIC` grants: temporary tables (except on Compact), functions not
  revoked from `PUBLIC` (`pg_trgm`), large objects, and the system catalogs,
  which show table names, function bodies and policy text;
- take advisory locks, including the fixed keys the web application uses, and so
  stall some of its writers.

Removing the `PUBLIC` grants would mean re-granting them to every existing
database user, which is riskier than this slice justifies. They are accepted
residual risk.

### 4.4 Tests

A new `tests/postgres/public-api-isolation.test.js` with its own embedded
cluster (as `tests/helpers/pm-role-target.js` does), so roles and row security
do not leak into other suites. Two Tenants, the real migration applied, in three
shapes: web roles and policies present; no web roles with a non-superuser table
owner; `CONNECT` and schema `USAGE` revoked from `PUBLIC`.

1. With Tenant A set, a read with no `where` and `select: {id, code, name}`
   returns only A's bound, active Businesses.
2. With no setting, no row is returned.
3. A Tenant setting for A with a Business id of B returns nothing.
4. Refused: another table, a read with no `select`, a relation `include`, any
   write.
5. The exact route query, with cursor and `take`, succeeds, and
   `GET /api/v1/businesses` runs it as `zuri_public_api_login`.
6. An extra permissive policy `TO public` does not widen the result.
7. The self-check fails for the web login, an extra grant and a missing policy.
8. Settings do not survive a commit or a rollback; concurrent requests for two
   Tenants stay separate with a pool of one and of several.
9. A missing or unreachable URL answers 500 with no web-client query.
10. A second apply succeeds; a pre-existing role with extra rights is refused.
11. The web role can still read and write `Business` as before.

## 5. Rollout and rollback

Each step on a production target is the operator's and needs its own authority.

1. Read-only catalog check: the role name is free; policies and row security
   state of `Business`; functions and views in any schema that the new role
   would reach through `PUBLIC`, `SECURITY DEFINER` ones especially; on
   self-hosted, which roles besides the owner can read `Business`, because
   enabling row security would hide rows from them.
2. Apply the migration.
3. Set the password outside Git and chat, then set
   `ZURI_PUBLIC_API_DATABASE_URL`. Through a Supabase pooler the user name takes
   the project suffix.
4. Deploy, keep `ZURI_PUBLIC_API_ENABLED` off, run the self-check, then enable.

Rollback: turn the flag off; `ALTER ROLE zuri_public_api_login NOLOGIN`, then
end its open sessions with `pg_terminate_backend`; change the password if the
secret may have leaked. The web application is unaffected. If, on a self-hosted
install, this migration is what enabled row security on `Business` and another
reader lost rows, also `ALTER TABLE "Business" DISABLE ROW LEVEL SECURITY`. Not
on Supabase, where it was already enabled.

## 6. Pull requests

| # | Content | Size |
|---|---|---|
| 03a | Migration, its hash in the fresh-install contracts, PostgreSQL denial tests | M |
| 03b | Second client, `withPublicScope`, self-check, fail-closed wiring, guards | M |
| 03c | Apply step for plain self-hosted compose, ordered after `db-migrate`; operator notes, `.env.example` | S |
| 03d | Compact installs: role, grants and policies in the Compact security SQL, its policy count and fresh-install test, and the upgrade path for existing installs | M |

Registering the migration hash creates nothing on Compact. Until 03d, the public
API is not supported there: no role exists, so it fails closed.

Every later route that reads a new table adds the grant, the policies and a
denial test in the same change. A write route also has to lift
`default_transaction_read_only` deliberately.

## 7. Open points

- **D1** (which production target first) is not needed to build 03a to 03c; it is
  needed before rollout, and it decides whether 03d is needed early.
- Production role and policy state has not been checked. Step 1 of section 5
  must happen before the migration is applied anywhere real.
