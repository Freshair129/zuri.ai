---
id: ZAI:ADR-133
title: Outside services integrate through a separate versioned surface with their own credential and database login
version: "0.1.0b"
status: candidate
created_at: "2027-01-01"
last_update: "2027-01-01"
author: Claude Sonnet 5.6
attributes:
  doc_type: architecture-decision
  domain: integration
  scope: "Boundary for outside services that use zuri-ai's shared core over an API and events"
relations:
  - type: relates_to
    target: ZAI:ADR-018
  - type: relates_to
    target: ZAI:ADR-025
  - type: relates_to
    target: ZAI:ADR-114
  - type: relates_to
    target: ZAI:FR-317
  - type: relates_to
    target: ZAI:FR-318
  - type: relates_to
    target: ZAI:FR-319
  - type: relates_to
    target: ZAI:FR-320
---

# ADR-133 — Boundary for external service integration

**Status:** Candidate. The owner approved the plan it comes from and the start of
writing it; this text has not been accepted.

## Context

An outside service with its own server and clients must use zuri-ai
for accounts, tenants, stock, customers and billing without becoming a second
general back end, and must keep working while zuri-ai is unreachable. The
[gap assessment](../plans/EXTERNAL-SERVICE-INTEGRATION-PLAN-20261231.md) records
what exists today and what is missing.

## Decision

1. **Separate systems.** The outside service keeps its own data and business
   logic. It reaches zuri-ai only through the public API and events. It gets no
   database access and no internal service token.
2. **A separate versioned surface, `/api/v1/`** (FR-318), owned by the
   `integration` domain. Routes are thin adapters over the application services
   of the domains that own the data. Existing routes do not change.
3. **One tenant service credential** (FR-317), extending the existing tenant API
   key, whose model the `identity` domain owns. Deny by default; each route names
   the scope it needs. Existing keys and the routes that accept them (FR-019,
   FR-106) keep their current behaviour.
4. **Database isolation for this surface** (FR-318). It connects with its own login that
   cannot bypass row security and is not a member of the web runtime role, under
   forced policies keyed on transaction-local Tenant settings. A route is not
   opened before the tables it reaches have those policies and a cross-Tenant
   denial test on PostgreSQL.
5. **Intake is idempotent** (FR-319): receipt and business write commit
   together, keyed by Tenant and client.
6. **Events use a transactional outbox** (FR-320) with a pull feed as the source
   of completeness and signed webhooks as the fast path.
7. **The consumer owns offline behaviour.** It queues its writes and replays them
   with the same idempotency keys.
8. Bulk operational data and media stay outside zuri-ai.

## Open decisions

| Key | Question | This ADR assumes |
|---|---|---|
| D1 | Which production target is integrated with | Nothing. Required before isolation work |
| D2 | Whether mobile end users sign in to zuri-ai directly | Nothing. No sign-in requirement is registered |
| D3 | Whether zuri-ai gets a job record | No; a finished job arrives as sales order lines with an external reference (assumption) |
| D4 | Offline consumption beyond stock on hand | Nothing. Changing the no-negative-stock rule needs its own decision before parts intake |
| D5 | Who owns vehicle records | The outside service, in version 1 (assumption) |
| D6 | Longest outage to survive | 30 days, with receipts and events kept 90 days or more (assumption) |

## Alternatives and consequences

- **Let the outside service call existing web routes with a user session.**
  Rejected: no scopes, no expiry per caller, and every internal change becomes a
  breaking change for the consumer.
- **Tighten the existing runtime policies for all traffic.** Not chosen now: it
  risks the running web app. It remains worth doing separately.
- **Webhooks only.** Rejected: a consumer that was offline cannot know what it
  missed.
- Cost: a second database connection, role and policy set to operate for each
  production target, and a public contract that must stay compatible.

## Verification

Each slice carries its own tests. Before the surface is enabled for any Tenant:
cross-Tenant denial at database level, scope refusal per route, replay of an
intake request, redelivery of an event, and the OpenAPI contract test. This
document changes no code, schema or deployment.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 0.1.0b | 2027-01-01 | candidate | Initial proposal | uncommitted | Claude Sonnet 5.6 |
