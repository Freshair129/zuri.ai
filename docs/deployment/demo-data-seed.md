---
id: ZAI:DEPLOY-DEMO-DATA-SEED
version: "0.1.0"
created_at: "2026-12-03,CLAUDE"
last_update: "2026-12-03,CLAUDE"
status: current
superseded_by: null
attributes:
  domain: platform-control
  doc_type: deployment-guide
  scope: "Operator procedure for loading one clearly-labelled fictional demo business into a PostgreSQL database"
relations:
  - type: relates_to
    target: ZAI:ADR-058
---

# Demo data loader (demo-only)

`apps/server/scripts/demo-seed.mjs` creates **one fictional Thai business** so a
freshly installed console looks alive for a demonstration. It is demo tooling,
not a migration and not part of normal operation. Do not run it against a
customer's real tenant or a production database.

It implements [FR-016](../requirements/FR-016.md)'s "sample data" intent for
PostgreSQL; `npm run db:seed` (`prisma/seed.js`) remains the SQLite-only
developer seed and is unchanged.

## What it creates

Everything carries the label `(ข้อมูลตัวอย่าง)` ("sample data") in its name.

| Entity | Count | Notes |
|---|---|---|
| Owner account (Person + credential) | 1 | email/password come from you; display name is labelled |
| Portfolio, Tenant, Business `DEMO-TH-001`, Workspace | 1 each | OWNER membership for the owner |
| Projects / Workstreams / Work items | 3 / 3 / 11 | launch, operations and B2B-sales examples; mixed statuses, dates relative to the run |
| Customers | 5 | fictional names, `@example.invalid` addresses, consent left `PENDING` |
| Catalogue | 2 categories, 3 masters, 4 SKUs | two goods lines and one service; no stock quantities |

No tax id, real phone number, LINE id, company name or real e-mail is written.

## How it writes

It goes through the same application services the product uses
(`createAccount`, `completeProfile`, `createOnboardingWorkspace`,
`createBusinessInGroup`, `createProject`, `createWorkstream`, `createItem`,
and the inventory catalogue services), so every entity records its audit event.
The one exception is the **Customer** rows: no creation service exists outside
LINE ingest, so they are written directly (Person + Customer + an audit event,
one transaction) and record no consent.

## Safety rules

- **Dry run by default.** Without `--apply` nothing is written; the report shows what *would* be created.
- **PostgreSQL only.** A SQLite `DATABASE_URL` is refused. A Supabase/pooler host is refused outright.
- **Names the target before writing.** The target (`host:port/database`, never credentials) is printed first, and `--apply` also requires `--confirm-target <that exact value>`.
- **Idempotent.** Each entity is found by a stable `DEMO-…` code first; a second run creates nothing.
- **Never touches rows it did not create.** A `DEMO-` code on an unlabelled row, or an owner e-mail that belongs to a non-demo account, stops the run with an error rather than overwriting.
- **Prints counts and ids only**, never row contents. The owner password is read from the environment, never from an argument, and is never printed.

## Usage

Run from `apps/server` after `npm ci`, with `DATABASE_URL` pointing at the demo database.
The password is passed only by environment variable.

```powershell
$env:ZURI_DEMO_OWNER_PASSWORD = '<choose a password>'
npm run demo:seed -- --owner-email demo.owner@example.com
```

Read the printed target and the `wouldCreate` counts. To write:

```powershell
npm run demo:seed -- --owner-email demo.owner@example.com --apply --confirm-target <host:port/database as printed>
```

With the bundled Compose Postgres (profile `local-db`, no published port), the
`db-migrate` image carries the sources and dev dependencies, so run it on the
Compose network instead:

```powershell
docker compose run --rm --no-deps -e ZURI_DEMO_OWNER_PASSWORD db-migrate npx vite-node --config vitest.config.js scripts/demo-seed.mjs -- --owner-email demo.owner@example.com
```

Add `--apply --confirm-target <host:port/database>` to write. The Compose
invocation was **not exercised** when this note was written; verify the dry run
first.

Sign in with the owner e-mail and password you supplied. Because the Business
was created through the self-service path, the owner sees it like any
founder-created Business.

## Removing it

There is no automatic undo. The data is isolated in its own Tenant, so the
supported way to discard it is to reset the demo database (for a disposable
Compose database, recreate its volume) rather than delete rows by hand.

## Evidence

[tests/postgres/demo-seed.test.js](../../apps/server/tests/postgres/demo-seed.test.js)
runs the loader on an embedded PostgreSQL: dry run writes nothing, apply
creates the expected entities and audit events, a second apply is a no-op, an
unrelated owner e-mail is refused, and a second tenant cannot see or read the
demo rows. [tests/unit/demo-seed-cli.test.js](../../apps/server/tests/unit/demo-seed-cli.test.js)
covers the target guard and argument handling.

Version 0.1.0: first issue.
