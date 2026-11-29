---
status: implementation-plan
version: "0.2.0"
source_of_truth: false
---

# Customer.code per-Tenant migration — owner dry-run and apply checklist

**Authority.** [ADR-122](../decisions/ADR-122-HUMAN-CODE-UNIQUENESS-SCOPE.md) (D-D8, a delegated
product-owner decision by Astra, gpt-6-astra, under owner instruction 2026-11-08, relayed by the
lead Claude session; it is not human approval). This checklist is a plan for the **owner**.
Applying the migration is a separate, owner-instructed operator step (ADR-057). The change that
added this file did not apply anything to any real database.

**The migration.**
[`20261125120000_customer_code_tenant_scope.sql`](../../apps/server/supabase/migrations/20261125120000_customer_code_tenant_scope.sql)
holds two statements and no `UPDATE`, `DELETE` or `INSERT`:

```sql
DROP INDEX "Customer_code_key";
CREATE UNIQUE INDEX "Customer_tenantId_code_key" ON "Customer"("tenantId", "code");
```

Run every step in sections 1–3 on a **scratch database restored from a real backup**, never on
production. Do not paste connection strings or secrets into chat.

## What a synthetic dry run already showed (2026-11-25)

A disposable PostgreSQL 16 container, all 136 earlier migrations applied in order, then 200,000
synthetic `Customer` rows across three Tenants (table 60 MB). Supabase-only objects had to be
stubbed (roles `anon`, `authenticated`, `service_role`; schema `vault`; `storage.buckets`); none of
them touch `Customer`.

| Check | Result |
|---|---|
| Before: only `Customer_code_key` exists; NULL `tenantId` 0; duplicate `(tenantId, code)` 0 | pass |
| Apply the migration | 0.43 s |
| After: old index gone, new index present | pass |
| Row count and md5 of `id‖code‖tenantId` before and after | identical (200000, `c9c94b09…`) |
| Same Tenant, repeated code | rejected by `Customer_tenantId_code_key` |
| Different Tenant, same code | accepted |
| Reverse (`DROP` new, `CREATE` old) with no cross-Tenant duplicate | works |
| Reverse after a cross-Tenant duplicate exists | fails: `could not create unique index … duplicated` |

## What a real-PostgreSQL test now shows (2026-11-29)

[`tests/postgres/customer-code-tenant-scope-migration.test.js`](../../apps/server/tests/postgres/customer-code-tenant-scope-migration.test.js)
runs in `npm run test:postgres` on the embedded disposable PostgreSQL 17 that the other Postgres
suites use (own cluster per run, no database URL read from the environment, nothing real touched).
The schema is the current generated Postgres Prisma schema; the test **reconstructs** the pre-D8
state by dropping the composite index and creating `Customer_code_key` on `code` alone. It does not
replay the 136 earlier migrations. The migration file is executed as written, in one simple query.
Run on 2026-11-29: 5 tests passed.

| Check | Result |
|---|---|
| Before: only `Customer_code_key` (unique on `code`); same code in two Tenants | rejected, `23505` on `Customer_code_key` |
| After: old index gone, `Customer_tenantId_code_key` unique on (`tenantId`, `code`); 200 rows over 3 Tenants | count and md5 of `id‖code‖tenantId` identical |
| Same Tenant, same code | rejected, `23505` on `Customer_tenantId_code_key` |
| Different Tenant, same code | accepted |
| Rollback (recreate `Customer_code_key`) with no cross-Tenant duplicate | works |
| Rollback after a cross-Tenant duplicate, inside a transaction | fails `23505`; after `ROLLBACK` the composite index is still there and the old one is not |
| **Deploy-to-apply gap**, section 3: the real `ingestLineMessage` (new code) through a real `PrismaClient`, old global index, two Tenants with the same display name | the first Tenant's customer is created; the second Tenant's ingest fails with Prisma `P2002`, `meta.target = ['code']`, after the service's own retries (three attempts); no `Customer` row is left for the second Tenant and the first is unaffected |
| Same gap, then apply the migration and send the second Tenant's message again | succeeds with the same generated code |
| Control: new index from the start, same two Tenants | both succeed with the same code |

So the section 3 warning is **confirmed**: it is no longer only a reading of the code. The failing
index is the old global `Customer_code_key`, and the customer is lost for that delivery (LINE may
redeliver, which would succeed only after the migration).

**This does not prove.** Timing on production data, real `tenantId` NULLs, the real table size, or
anything about Supabase itself. The test's pre-migration schema is reconstructed, not replayed from
the migration history; the Postgres version is the embedded 17, not the production one. It covers
only the LINE ingest path for the gap, not every `Customer` creator, and it does not exercise
concurrent writers while the index builds. The application test suite was not run against that database; CI
(`fresh-postgres` and all test shards on PR #861) covers it. Those are what sections 1–2 below are for.

## 0. Before starting

- [ ] A backup exists that restores into a scratch database. Record its name and time.
- [ ] Earlier migrations are applied, in particular `20261120000000` (SmartGift data drop, see the
  [runbook](SMARTGIFT-BUSINESS-DROP-RUNBOOK-20261120.md)); this file sorts after it.
- [ ] The person who applies it is the owner (ADR-057).

## 1. Pre-checks (read-only, on scratch, then again on production)

The checks below are also scripted, read-only (`BEGIN READ ONLY` … `ROLLBACK`), so one command
runs them all and a typo cannot change data:
[`d8-customer-code-precheck.sql`](../../apps/server/scripts/sql/d8-customer-code-precheck.sql) (this
section) and
[`d8-customer-code-postcheck.sql`](../../apps/server/scripts/sql/d8-customer-code-postcheck.sql)
(section 5). Run with `psql "<connection>" -v ON_ERROR_STOP=1 -f <file>`. They were tested on a
disposable PostgreSQL 16 with a synthetic `Customer` table, not on the real schema or data. The
post-check does not insert a test row; the live LINE check in section 5 stays manual.

- [ ] Only the old index exists:

  ```sql
  SELECT indexname FROM pg_indexes
  WHERE tablename = 'Customer'
    AND indexname IN ('Customer_code_key', 'Customer_tenantId_code_key');
  ```

  Expected: one row, `Customer_code_key`. Any other result: stop; the `DROP INDEX` would fail.
- [ ] No NULL `tenantId` (a NULL would escape the composite constraint):

  ```sql
  SELECT count(*) FROM "Customer" WHERE "tenantId" IS NULL;
  ```

  Expected: 0.
- [ ] No duplicate pair (impossible while the global constraint holds, so a hit means the schema
  is not what ADR-122 assumed):

  ```sql
  SELECT "tenantId", "code", count(*) FROM "Customer"
  GROUP BY 1, 2 HAVING count(*) > 1;
  ```

  Expected: no rows.
- [ ] Row count and size, for the lock estimate:
  `SELECT count(*), pg_size_pretty(pg_total_relation_size('"Customer"')) FROM "Customer";`
- [ ] Snapshot for comparison:
  `SELECT count(*), md5(string_agg(id || code || "tenantId", ',' ORDER BY id)) FROM "Customer";`

## 2. Apply and verify on scratch

- [ ] Apply only this file; time it (`\timing`).
- [ ] No error. `Customer_code_key` is gone and `Customer_tenantId_code_key` exists.
- [ ] The snapshot from section 1 is identical: no code was rewritten.
- [ ] In a transaction you roll back: a repeated code in the same Tenant is rejected; the same code
  in another Tenant is accepted.
- [ ] Optionally run `tests/integration/line-ingest-tenant-isolation.test.js` and
  `tests/unit/application-schema-migration.test.js` from the merged branch against the scratch
  database.

## 3. Deploy order (a recommendation, not in ADR-122; the owner decides)

- [ ] Deploy the application image that contains PR #861 **first**, then apply the migration.
  The new code probes with the composite key and works on both indexes. The old code's
  `findUnique({ where: { code } })` against the new index can read another Tenant's customer.
- [ ] Confirm the running image contains #861 (check its commit).
- [ ] **Keep the gap between deploy and apply short: do both in one window.** Between the two steps
  the new code probes per Tenant (`tenantId_code`) while the database still enforces the global
  `Customer_code_key`. If two Tenants then try to create a customer with the same generated code,
  the second `create` fails with `P2002` and that customer is not created. This was reproduced on
  real PostgreSQL through the real `ingestLineMessage` (see the 2026-11-29 table above). Treat the
  window as unsafe for new customers, deploy during a quiet period, and apply the migration right
  after the deploy is healthy. Watch for `P2002` on `Customer`
  during the gap, as in section 5.

## 4. Production, before applying

- [ ] Repeat the section 1 checks on production, read-only.
- [ ] Choose a quiet window for writes to `Customer`. A plain `CREATE UNIQUE INDEX` blocks writes to
  the table while it builds; use the scratch timing and size to estimate. The migration does not use
  `CONCURRENTLY`, and Supabase wraps migrations in a transaction, where that is not allowed.
- [ ] Agree the rollback rule first: recreating `Customer_code_key` works **only while no two
  Tenants share a code**. After that it cannot be undone without changing data.

## 5. Production, after applying

- [ ] The new index exists and the old one is gone.
- [ ] The snapshot (count and md5) matches the pre-check.
- [ ] Create one customer through LINE in a test Tenant; it must succeed.
- [ ] Watch logs for `P2002` on `Customer` during the first hour.

## Version history

| Version | Date | Author | Change |
|---|---|---|---|
| 0.1.0 | 2026-11-25 | Claude Sonnet 5.5 | Initial owner checklist and synthetic dry-run evidence for the ADR-122 migration. |
| 0.1.1 | 2026-11-25 | Claude Sonnet 5.5 | Link read-only pre-check and post-check SQL scripts. |
| 0.1.2 | 2026-11-26 | Claude Sonnet 5.5 | Section 3: warn that the deploy-then-apply gap can fail customer creation with `P2002`; apply in one window. From the 2026-11-26 gap analysis (G3). |
| 0.2.0 | 2026-11-29 | Claude Sonnet 5.5 | Add real-PostgreSQL test evidence (G4); the section 3 `P2002` gap is now reproduced, not inferred; list what is still not proven. |
