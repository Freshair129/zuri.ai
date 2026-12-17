---
id: ZAI:DEPLOY-DEMO-DATA-SEED
version: "0.3.1"
created_at: "2026-12-03,CLAUDE"
last_update: "2026-12-17,CLAUDE"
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
| Staff (`DEMO-STAFF-001..004`) | 4 | fictional `@example.invalid` people with a MEMBER grant; **no credential, nobody can sign in as them** |
| Projects / Workstreams / Work items | 3 / 3 / 18 | launch, operations and B2B-sales examples; every item has a due date and an assignee, a spread of states and one overdue item |
| Project status vs progress | | `PRJ-001` ACTIVE at 40% (2 of 5 milestones done), `PRJ-002` ACTIVE, `PRJ-003` ACTIVE (its pipeline already reports about half) |
| Milestones | 8 | give the launch project a non-zero readiness and fill the Overview "Milestones done" tile |
| Teams | 2 | attached to projects (the Projects page "Teams" counter); with five distinct assignees the "People" counter is no longer 0 |
| Customers | 5 | fictional names, `@example.invalid` addresses, consent left `PENDING` |
| Catalogue | 2 categories, 3 masters, 4 SKUs | two goods lines and one service |
| Stock ledger | 6 movements | opening receipts with a unit cost, then sales: BEAN-250 on hand 55 (safety 20), DRIP-10 50 (safety 30), BEAN-500 **8 (safety 10, genuinely low)** |
| Strategy | 1 roadmap (2 horizons), 2 goals, 2 Key Results with check-ins, 1 WIG lead measure, 4 weekly commitments | the WIG is linked to `PRJ-001`; commitments belong to the week of the run (last week and this week) |
| KPI scorecard | 3 KPIs, 7 observations | one OK, one WARN, one BAD against their thresholds |

No tax id, real phone number, LINE id, company name or real e-mail is written.

### What it deliberately does not create

- **Customer conversations and messages.** The CRM page reads `Conversation` and `Message` rows, and the only
  writers are the LINE ingest and reply paths (`ingestLineMessage`, `recordLineReply`, `sendStaffReply`).
  They mint a LINE channel identity from a LINE user id (so they cannot attach a thread to an existing demo
  Customer) and the reply paths push through a LINE transport. There is no safe service path outside LINE, and
  writing the tables directly would bypass the idempotency, session and preview rules. The CRM metrics therefore
  stay at zero until a real or sandbox LINE conversation arrives.
- **Selling prices.** Prices live in commerce pricing rule sets, which need an owner approval step with an
  effective date. The loader records unit costs on stock receipts instead, which is what inventory valuation reads.
- **HR employment records** and the other domains that report no health signal; the Overview health line counts
  only domains that have a signal.

## Re-running against an older seed (top-up)

Every entity is found by its stable identity (a `DEMO-…` code, the e-mail of a staff Person, a KPI name, a
commitment's week and title, a stock movement's reference) and only **absent rows are created**. Rows that
already exist are never modified, so a database seeded by the first release (3 projects, 11 work items, no
staff) gains the new rows and a second run is a no-op. KPI observations and Key Result check-ins are only
recorded for a KPI or Key Result that has none, so a re-run never stacks a second series. Weekly commitments are
keyed to a week: a re-run in a later week adds that week's commitments.

Because existing rows are left alone, a database seeded by the first release keeps two inconsistencies:
`PRJ-003` stays PLANNED and the 11 original work items stay unassigned. Pass the opt-in **`--reconcile`** flag to
fix exactly those two things, through the project and work services (so they are audited):

- a demo project that **still carries its first-release status** is moved to the current one (and its start date);
- a demo work item with an **empty** assignee is given one.

A status or assignee that someone has since changed is never overwritten. `--reconcile` works in a dry run
(`wouldReconcile`) and with `--apply`; a second run reports zeros.

## Safety rules

- **Dry run by default.** Without `--apply` nothing is written; the report shows what *would* be created.
- **PostgreSQL only.** A SQLite `DATABASE_URL` is refused. A Supabase/pooler host is refused outright.
- **Names the target before writing.** The target (`host:port/database`, never credentials) is printed first, and `--apply` also requires `--confirm-target <that exact value>`.
- **Idempotent.** Each entity is found by a stable identity first; a second run creates nothing (see "Re-running against an older seed").
- **Never touches rows it did not create.** A `DEMO-` code on an unlabelled row, or an owner e-mail that belongs to a non-demo account, stops the run with an error rather than overwriting.
- **Prints counts and ids only**, never row contents. The owner password is read from the environment, never from an argument, and is never printed.

## Usage

Run from `apps/server` after `npm ci`, with `DATABASE_URL` pointing at the demo database.
The password is passed only by environment variable.

```powershell
$env:ZURI_DEMO_OWNER_PASSWORD = '<choose a password>'
npm run demo:seed -- --owner-email demo.owner@example.com
```

Read the printed target and the `wouldCreate` counts. On a database that an
older version already seeded, also add `--reconcile` to see `wouldReconcile`.
To write:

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

## Provisioning a demo tenant for an existing account

A self-served signup confers no authority (FR-120, SEC-008), so a new account lands in the waiting
room and an account that owns no tenant cannot create a Business. For a customer demo, an **operator**
can give one already-signed-up account a labelled demo tenant it owns, without changing signup:

```powershell
cd apps/server
npm run demo:provision -- --email customer@example.com                       # dry run
npm run demo:provision -- --email customer@example.com --apply --confirm-target <target as printed>
```

What it does (through the same services a founder uses: `createOnboardingWorkspace` first, which creates
the Workspace group (Portfolio) the account owns, then `createBusinessInGroup` with that Portfolio's id, so the
tenant is placed only in a group the account owns): one Portfolio, Tenant, Business `DEMO-PROV-<person code>`,
one **empty** starter Space (Workspace) and a tenant-wide OWNER Membership for that account, all named with
`(ข้อมูลตัวอย่าง)`, plus the standard Business template snapshot and default agent configuration every new
Business receives. It writes one audit event `DEMO_TENANT_PROVISIONED`.

**What it does not create:** no projects, workstreams or work items, and no staff, customers, products, stock,
KPIs, goals or other sample rows. The account lands in an empty Business. Both the dry run and the applied run
print this in English (the `DRY RUN` / `APPLIED` summary after the JSON lines).

**Next UI step:** sign in as that account, open `/projects` and create the first project with the wizard. Use a
Latin (A-Z, 0-9) token in the project and workstream names on a build that predates the wizard-codes change
(a Thai-only name then gets a generic code); current builds give such names a unique code automatically. For
sample data run `demo:seed` separately.

Rules:

- **Local only.** `DATABASE_URL` (and `DIRECT_URL` if set) must be a SQLite `file:` or a PostgreSQL URL whose host is
  `localhost`, `127.0.0.1` or `::1`. Supabase, any other host (including a Docker-network name), any
  database name containing `prod`, and `NODE_ENV=production` are refused before the database is opened. For
  the bundled Compose Postgres, publish a loopback port or use a local SQLite database; do not point this
  at a production stack or its volumes.
- **Dry run by default**; `--apply` also needs `--confirm-target` equal to the printed target.
- **Existing account only.** An unknown e-mail, a disabled account or an ambiguous e-mail is refused; it never
  creates a Person, sets a password or edits a profile. An account that has not completed its profile is refused
  (`DEMO_PROVISION_PROFILE_INCOMPLETE`): ask them to finish it first.
- **Idempotent.** A second run finds the Business by its code and reports `already-provisioned`. A `DEMO-PROV-`
  code held by a non-demo Business, or by a Business the account does not own, is refused, never overwritten.
- Output is a code, the target and ids only; never a password or e-mail. Errors are printed as a code.

Evidence: [tests/integration/demo-provision.test.js](../../apps/server/tests/integration/demo-provision.test.js)
(dry run writes nothing, apply makes the account an owner, re-run is a no-op, a bystander gains nothing, refusals)
and [tests/unit/demo-provision-cli.test.js](../../apps/server/tests/unit/demo-provision-cli.test.js) (target guard).
Not run against any Docker or hosted stack by the change that added it.

## Removing it

There is no automatic undo. The data is isolated in its own Tenant, so the
supported way to discard it is to reset the demo database (for a disposable
Compose database, recreate its volume) rather than delete rows by hand.

## Evidence

[tests/postgres/demo-seed.test.js](../../apps/server/tests/postgres/demo-seed.test.js)
runs the loader on an embedded PostgreSQL: dry run writes nothing, the
first-release shape is applied, the current loader then tops it up (the original
rows are compared unchanged), a second apply is a no-op, `--reconcile` fixes
only the two documented things and never overwrites a changed value, an
unrelated owner e-mail is refused, and a second tenant cannot see or read the
demo rows. Ledger-derived stock levels, project progress, the WIG progress and
the KPI series are asserted against the data. The fresh-install path (current
profile on an empty database) shares the same code and was run once separately. [tests/unit/demo-seed-cli.test.js](../../apps/server/tests/unit/demo-seed-cli.test.js)
covers the target guard and argument handling.

Version 0.3.1: documents exactly what `demo:provision` creates and does not create (an empty Business and Space, no
project or sample rows), the next UI step, and that its printed output now says so.
Version 0.3.0: adds the local-only `demo:provision` command for giving an existing account a demo tenant.
Version 0.2.0: adds staff, assignees and due dates, milestones, teams, a stock ledger with unit costs,
strategy/KPI/WIG data, consistent project statuses, top-up semantics and the opt-in `--reconcile` flag; records
why conversation threads are not seeded.
Version 0.1.0: first issue.
