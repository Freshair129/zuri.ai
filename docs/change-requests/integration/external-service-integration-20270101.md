---
id: ZAI:EXTERNAL-SERVICE-INTEGRATION-20270101
doc_type: change-request
title: Register the requirements for external service integration
status: approved
version: "0.1.1"
approved_on: "2027-01-01"
approval_scope: start-of-ESI-00-documentation-only-no-code-no-schema-no-migration-no-deployment
prior_art: docs/plans/EXTERNAL-SERVICE-INTEGRATION-PLAN-20261231.md
relations: [{"type":"references","target":"ZAI:ADR-133"}]
---

# Register the requirements for external service integration

## Approval

On 2027-01-01 the owner was asked in chat whether to approve the
[integration plan](../../plans/EXTERNAL-SERVICE-INTEGRATION-PLAN-20261231.md)
and start slice ESI-00, and answered "approved, start ESI-00" (translated from
Thai). ESI-00 is, in that plan, the boundary ADR and the requirement records.

The requirement statements below were composed by the authoring agent and were
**not shown to the owner** before registration. Reviewing and merging the pull
request is the point at which their wording can be changed or refused.

## Owner confirmation of the wording

Later on 2027-01-01, after registration, the owner was given a short Thai summary
of the four statements with a link to this file and asked whether the wording
could be used. The answer was that it can (translated from Thai). This confirms
FR-317 to FR-320 as written. It does not accept ADR-133 or settle D1 to D6.
The sealed approval copy of version 0.1.0 is unchanged.

## Scope of the decision

- **Approved:** the plan's sequence and writing the ESI-00 records.
- **Not decided:** the plan's open decisions D1 to D6. ADR-133 records which
  recommendations it assumes. The statements below are written so that none of
  them settles D1, D2, D3, D4 or D6.
- **Not registered yet:** mobile end-user sign-in (plan slice ESI-12), which
  waits for decision D2; billing documents and payments (ESI-13); and the
  workshop features.
- **No feature record.** The sanctioned record writer adds standalone FR records
  only, so no FEAT bundle is created here.

This changes documentation only: no application code, schema or migration.

## Requirement statements

```text
| FR-317 | Tenant service credential for an outside service: a Tenant owner or installation operator issues a credential bound to one Tenant and a named set of its Businesses, with an explicit list of scopes and an expiry, and can rotate or revoke it. The versioned public surface of FR-318 accepts it only for the scope the route names and refuses by default, and every write made there records the credential as the audit actor. Per-credential and per-Tenant limits and quotas refuse an excess request with a retry time, and requests and writes are counted per Tenant and credential. Existing Enterprise API keys and the routes that accept them (FR-019, FR-106) keep their current behaviour. | planned |
| FR-318 | Versioned public API for outside services: a separate version-prefixed surface, described by its own OpenAPI document that is checked against the routes, with one error envelope carrying stable codes and cursor pagination. Within its credential's scopes an outside service can read the Tenant's customers, products and stock availability. A published version changes only additively. Tenant isolation on this surface is enforced by the database itself, through a login that cannot bypass row security and policies that deny by default, so that a fault in application scoping cannot return or change another Tenant's rows. | planned |
| FR-319 | Idempotent intake of business records from an outside service: customers, billable lines including labour, and parts consumed or returned are submitted with an idempotency key and the time the work happened. Each request is either accepted with a retrievable receipt or refused with a stable code. A request repeated within the published receipt retention period returns the first result without a second effect, a reused key with different content is refused, outside identifiers are mapped per Tenant and client and never used as primary keys, one physical consumption reduces stock at most once, and existing stock rules apply unless a later decision changes them. | planned |
| FR-320 | Outbound business events to an outside service: an event is recorded in the same transaction as the change it reports, can be pulled from a cursor within a published retention period so that a consumer that was offline catches up, and is also delivered to subscribed webhooks with a signature, a stable event id and a timestamp, retried with backoff and then held for inspection. Delivery is at least once, so a consumer must be able to recognise a repeated event by its id, and an event carries only data of the subscribing Tenant. | planned |
```
