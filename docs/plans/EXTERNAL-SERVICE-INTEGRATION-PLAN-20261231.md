---
id: ZAI:PLAN-EXTERNAL-SERVICE-INTEGRATION
version: "0.1.0"
doc_type: implementation-plan
status: candidate
source_of_truth: false
domain: integration
prior_art:
  - docs/domains/project-manager/features/FR-019-enterprise-api.md
  - docs/decisions/ADR-018-SUPABASE-PRODUCTION-TENANT-ISOLATION.md
  - docs/domains/integration/CHARTER.md
checked_at: "2026-12-31"
checked_base_revision: "e8a00190bb72a6866e127c22643b3e4c78755835"
---

# External service integration — gap assessment and ordered plan

A candidate plan for owner review. It decides nothing, allocates no ids,
registers no requirement and changes no code. `ESI-*` keys are proposal-local.
The owner approved its sequence and slice ESI-00 on 2027-01-01; that slice is
[ADR-133](../decisions/ADR-133-EXTERNAL-SERVICE-INTEGRATION-BOUNDARY.md) and
[FR-317 to FR-320](../change-requests/integration/external-service-integration-20270101.md).
Decisions D1 to D6 stay open.
It is a sequencing plan, not a task-by-task build plan: each slice gets its own
FR, design and tests after the plan and the decisions in section 6 are agreed.

## 1. Scope

An outside service, with its own server and clients, stays a
separate system and uses zuri-ai for the shared core (accounts, tenants, stock,
customers, billing) over an API and events. It must keep working while zuri-ai
is unreachable and catch up later. Bulk operational data and media stay
outside zuri-ai.

| Key | Requirement (version 1) |
|---|---|
| R1 | Per-tenant service credentials (scoped, expiring, revocable, audited), and end-user sign-in for an outside mobile app with a zuri identity |
| R2 | Outbound events or webhooks: signed, retried, safe to receive twice |
| R3 | Idempotent intake of a finished job, billable lines and parts consumed |
| R4 | Tenant isolation enforced by the database on every surface opened to outside callers |
| R5 | Rate limits and quotas per client and per tenant; per-tenant usage metering |
| R6 | A versioned public API described in OpenAPI |
| R7 | What stock and inventory exists, and what a workshop's parts stock still needs |

**Method and limits.** Static reading of `main` at `e8a00190b`. Nothing was
executed against any database or deployment, and no environment or key file was
opened. "Not found" means the searches made returned nothing; it is not proof of
absence. Paths are relative to `apps/server/` unless they start with `docs/`.
Line numbers are valid at that revision.

## 2. What exists and what is missing

### R1 — credentials and sign-in

Exists:

- A tenant API key, `ApiAccessKey` (`prisma/schema.prisma:4592`): stored as a
  hash, revocable, `lastUsedAt`; mint and revoke are audited
  (`src/modules/identity/api-access-auth.js:57-89`), resolve at `:189-202`.
- It is accepted by the import routes, `/api/resolve`, the knowledge routes and
  the API docs only. A search of the inventory, commerce, procurement and CRM
  routes found no use of it.
- Narrower machine patterns to copy: `MarketingReportBinding` (bound to one
  tenant and business, one permission) and `DisplayDevice` pairing.
- Deployment-wide bearer tokens for internal services. They are not tenant
  credentials and must not be handed to an outside service.
- People sign in with password, passkey and TOTP. The session is read from a
  cookie only (`src/modules/identity/session-port.js:96`); `readTrustedSession`
  (`:90`) is an unused seam.
- An authorization-code flow with PKCE for one configured plugin client
  (`src/modules/identity/plugin-auth-service.js`): 15-minute access token, no
  refresh token, accepted only by `/api/plugin/auth/capabilities`.

Missing: scopes, business restriction, expiry, rotation and creator on the API
key; the key as audit actor (`actorId` is null for key writes; the key id is
only in the import receipt payload);
a client registry; refresh tokens; a bearer user session on business routes.

### R2 — outbound events

Exists, to reuse as patterns: a database-backed job queue with lease and claim
(`src/modules/line-oa-studio/`, `LineConversationJob`), a worker process that
polls the web app (`scripts/server-line-worker.mjs`,
`docker-compose.yml:114`), retry and backoff helpers, HMAC verification of
inbound webhooks, and the `AuditEvent` stream
(`src/modules/project-manager/application/audit.js:52`).

Missing: an outbox, subscriptions, outbound signing, delivery, retry and
dead-letter handling, and a consumer pull feed. `AuditEvent` cannot serve as the
feed: scope columns are often null, there is no cursor or payload version, and
the payload is not a contract. `DeadLetterRecord`, `SyncCursor` and
`ExternalEntityRef` are declared models with no writer found.

### R3 — intake

Exists:

| Need | Service | Idempotent today |
|---|---|---|
| Sales order with lines | `commerce/application/sales-order-service.js` `createOrder` | Optional body key |
| Billing documents | `commerce/application/billing-invoice-service.js` `issueBillingDocument` | Yes, key required |
| Payment | `commerce/application/payment-service.js:59` `recordPayment` | No; only a duplicate bank reference is refused |
| POS sale | `commerce/application/pos-cashier-service.js` `checkoutPosSale` | No |
| Stock movement | `inventory/application/inventory-stock-service.js:465` `recordMovement` | No |
| Plan import | `project-manager/application/plan-import-service.js` | Yes, receipt per key; no commerce, stock or customer entities |

`ProjectFeatureMutationReceipt` is the best existing model for a shared receipt:
scoped by tenant, business, principal, operation, target and key, committed in
the same transaction as the write.

Missing:

- These services accept a person's session, not a machine principal.
- No shared idempotency receipt.
- No tenant-scoped external-id mapping for orders, movements, products or
  customers (`ExternalRef`, `prisma/schema.prisma:2546`, is for project entities
  and is unique globally, not per tenant).
- No customer create or update API. The only customer creation found is the
  LINE ingest (`src/modules/crm/line-ingest-service.js`).
- No service-job record, and no quotation document.

**Hazard.** Order fulfilment already issues stock
(`sales-order-service.js:260`, reason `ORDER_FULFILMENT`). An intake that sends
both a fulfilled order and a separate parts-consumption movement would issue the
same part twice. Exactly one path may issue stock.

### R4 — database isolation

- Row-level security is enabled, but the runtime-role policy on business tables
  is permissive (`using (true)`,
  `supabase/migrations/20260822204604_canonical_iam_runtime_role_cutover.sql:117`,
  repeated by later migrations). Tenant separation for CRM, stock, orders and
  purchasing therefore rests on application code
  (`src/modules/identity/viewer-authority.js`).
- Tenant-scoped policies exist for six project feature tables, using
  transaction-local settings (`project-feature-repository.js:189`). This is the
  pattern to extend.
- Existing records state that a Supabase runtime role bypassed row security when
  observed and was not reverified
  (`docs/architecture/project-manager-system/25-PHASE-B-PERSISTENCE-SECURITY-POLICY.md:950`).
- The bundled self-hosted compose file applies the schema with `prisma db push`,
  which creates no policies.
- ADR-018 requires forced, deny-by-default policies for its named Supabase
  production project, and ADR-114 makes the two production targets separate.
- Several child tables (order, purchase and receipt lines) have no `tenantId`.
- Default tests run on SQLite; no database-level cross-tenant denial test was
  found for customers, stock or orders.

### R5 — limits and metering

Exists: a per-credential and per-address rate limit stored in the database
(`src/modules/identity/api-rate-limit.js`), fail-open by design, plus separate
login and credential limits.

Missing: a per-tenant budget, quotas, usage counters, and per-tenant request
logs. `UsageEvent` is self-reported product analytics and has no `tenantId`.

### R6 — public API

Exists: a generated OpenAPI 3.0.3 document
(`src/modules/project-manager/api-docs/openapi.js:1038`) served at `/api/docs`,
with a route-inventory test. Internal services already use `/api/internal/*/v1`.

Missing: a public versioned namespace, typed contracts for many operations (they
are inventory stubs), a tenant-key security scheme, one error envelope with
stable codes, and cursor or changed-since pagination.

### R7 — stock and inventory

Exists: products with identifiers (barcode, supplier and manufacturer part
codes), unit conversions, lots, serial units, a movement ledger, locations and
transfers, reservations and available-to-promise, stocktakes, reorder point and
quantity, moving-average cost, suppliers, purchase orders, goods receipts, sales
orders, payments, billing documents and POS.

Missing for a workshop:

| Gap | Note |
|---|---|
| Vehicle and customer-vehicle records, service history | None found |
| Fitment (make, model, year, engine) | None found |
| Interchange and supersession between part numbers | Identifiers alias one product only |
| Job card with per-job reservation and consumption | Reservations link to a sales order or quote |
| Return of unused parts, customer and supplier returns, core charge | Movement kinds have no return |
| Fractional quantities | `StockMovement.quantity` is an integer (`prisma/schema.prisma:5803`); use a smaller base unit or change the type |
| Part warranty | None found |
| Selling price list | Not on the product; POS takes a typed price |
| Maximum level and per-location levels | Reorder point only |
| Serialised parts at sale | POS and order fulfilment refuse serial lines |
| Company customers (tax id, addresses, credit) | `Customer` is tied to one `Person` |

## 3. Proposed design

1. **One machine principal.** Extend the existing tenant key with business
   binding, scopes, expiry, rotation and creator. One resolver, deny by default,
   each route names the scope it needs. Every write records the key id as actor.
2. **A separate surface, `/api/v1/`.** Existing routes and their behaviour do not
   change. Public routes are thin adapters over the existing application
   services. (`/api/integration/` is already used for something else.)
3. **A separate database login for that surface**, without row-security bypass,
   granted only the tables it needs, with forced tenant policies keyed on
   transaction-local settings. The web app keeps its current connection, so
   tightening the new surface cannot break existing traffic.
4. **Shared idempotency receipt and external mapping**, both keyed by tenant and
   client, committed in the same transaction as the write.
5. **Transactional outbox with push and pull.** The domain write and the event
   row commit together; a dispatcher assigns the feed cursor and delivers signed
   webhooks (event id, timestamp, HMAC, key rotation) with backoff and
   dead-letter. The pull feed lets a consumer that was offline, or missed a
   webhook, catch up. Delivery is at least once; consumers dedupe on event id.
6. **The consumer owns offline behaviour.** It queues its own writes with an
   idempotency key and the time the work happened. zuri-ai keeps receipts long
   enough to cover the longest agreed outage.

## 4. Ordered pull requests

Size is the expected diff: **S** under about 300 lines, **M** 300 to 1,000,
**L** over 1,000. A slice marked L is split again when designed.

| # | Slice | Depends on | Needs migration | Size |
|---|---|---|---|---|
| ESI-00 | ADR for the integration boundary, canonical FEAT and FR records, decisions from section 6 | plan agreed | No | S |
| ESI-01 | API key: scopes, business binding, expiry, creator, rotation; key id as audit actor. Existing keys keep their current reach | 00 | Yes, additive | M |
| ESI-02 | `/api/v1` skeleton: resolver, error envelope, cursor pagination, separate OpenAPI document with contract test; one read-only route; off by default | 01 | No | M |
| ESI-03 | Isolation: restricted login, forced tenant policies for the tables ESI-02 exposes, PostgreSQL cross-tenant denial tests in CI. Gate for every later route | 02 | Yes, roles and policies | L |
| ESI-04 | Per-client and per-tenant limits, quota, usage counters, request log with tenant and key id | 02 | Yes, additive | M |
| ESI-05 | Shared idempotency receipt and tenant-scoped external mapping | 01 | Yes, additive | M |
| ESI-06 | Customer upsert and read | 03, 04, 05 | Policies | M |
| ESI-07 | Product and stock read (parts lookup, availability) | 03, 04 | Policies | M |
| ESI-08 | Intake: sales order with lines, including labour lines | 06, 07 | Policies | M |
| ESI-09 | Intake: parts consumption and return, one stock-issue path | 08 | Yes, return reason or kind | M |
| ESI-10 | Outbox and pull feed for the events the consumer needs | 05, 03 | Yes, additive | M |
| ESI-11 | Webhook subscriptions, signed delivery, retry, dead-letter, worker tick | 10 | Yes, additive | L |
| ESI-12 | Mobile sign-in: client registry, PKCE with refresh, bearer user session on listed `/api/v1` routes | 03, 04 | Yes, additive | L |
| ESI-13 | Billing documents and payments, read and intake | 08 | Policies | M |
| Later | Workshop features (vehicle, fitment, job card, core, warranty, price list, fractional units), each its own feature | 07, 09 | Yes | L each |

Order rationale: nothing is reachable from outside until identity (01), the
surface (02) and database isolation (03) exist. ESI-10 and ESI-12 can move
earlier if the consumer needs them first. A minimal end-to-end slice for a
consumer trial is ESI-00 to ESI-08.

Every new route needs a declared requirement (`@req`), an entry in the API route
inventory and, because it is machine-authenticated, a reasoned exemption in the
preflight viewer-resolver check (`scripts/doc-preflight.mjs`). Every new model
or column ships its Supabase migration in the same change.

## 5. Risks to the running system

| Risk | Mitigation |
|---|---|
| Tightening row policies on shared tables breaks the web app | New login and new policies targeted at it only; do not alter `zuri_app_runtime` policies in these slices |
| A permissive policy is inherited by the new login through role membership | The new role must not be a member of the existing runtime role; assert that in the denial tests |
| Production role or policy state differs from the repository | Read-only catalog check by an authorised operator before ESI-03; migration lineage gates of ADR-104 |
| Self-hosted and Supabase targets differ | Name the target per release; each needs its own policy evidence |
| Migrations are written but not applied, so code selects missing columns | Additive migrations applied by the operator before the image that needs them; feature flag off until then |
| Existing API keys gain or lose access when scopes arrive | Backfill explicit legacy scopes; test each current caller |
| Outbox writes slow or fail existing transactions | One insert in the same transaction; enable per event type; no network call inside it |
| Delivery worker shares the web process | Bounded batch and timeout per tick; separate process if load grows |
| Outbound webhook URLs used to reach internal hosts | HTTPS only, block private addresses at send time, no redirects |
| Work done offline is refused on arrival (stock would go negative) | Decision D4 |
| Public repository | Credentials, hosts and consumer-specific detail stay out of files, commits and pull requests |

## 6. Open decisions

| Key | Question | Recommendation |
|---|---|---|
| D1 | Which production target does the outside service integrate with? | Decide before ESI-03; isolation work differs per target |
| D2 | Do the mobile app's end users sign in to zuri-ai directly, or does the outside service authenticate them and call with its service key? | If they only work inside the outside service, the second: ESI-12 then moves to "later" |
| D3 | Does zuri-ai need a job record, or is a finished job a sales order with an external reference and lines? | Sales order in version 1; the job stays in the outside service |
| D4 | Consumption that happened offline and exceeds stock on hand: refuse, or record and flag? | Record and flag for that intake only; the work already happened. This changes a current invariant and needs an ADR |
| D5 | Who owns vehicle records? | The outside service in version 1, referenced by external id |
| D6 | Longest outage the consumer must survive | 30 days, which sets receipt and event retention at 90 days or more |
