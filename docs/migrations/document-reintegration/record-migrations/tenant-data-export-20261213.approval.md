---
id: ZAI:TENANT-DATA-EXPORT-20261213
doc_type: change-request
title: Tenant data export
status: approved
version: "0.1.0"
approved_on: "2026-12-13"
relations: [{"type":"references","target":"ZAI:FR-013"},{"type":"references","target":"ZAI:FR-075"},{"type":"references","target":"ZAI:FR-074"},{"type":"references","target":"ZAI:SEC-001"}]
---

# Tenant data export

## Approval

On 2026-12-13 the lead session assigned the SaaS-readiness item "tenant data
export" (read-only; no deletion or other destructive operation) and instructed
the implementing agent to declare a new FR when no existing one fits. FR-013
(snapshot export) and FR-075 (installation-wide restore) are operator-only and
installation-wide, so neither covers a per-Tenant OWNER download. This note
records that assignment as the approval for issuing FR-298. It is an agent
decision under the lead session's delegated authority and is NOT human owner
approval; the owner may amend or withdraw the statement on review. It does not
authorize a schema change, migration, tenant deletion, production operation,
deployment, or any broader data-portability redesign.

## Approved statement

> Tenant data export: an authenticated Tenant OWNER (`ownsTenant`, not Business
> ownership, visibility or operator authority) downloads a read-only, portable
> JSON export of their own Tenant through `GET /api/tenant/export`. Every
> exported field is on an explicit per-model allowlist (Tenant, Businesses,
> Workspaces, Projects, Workstreams, WorkItems, Milestones, People, Memberships
> as non-secret fields, and a bounded audit-event summary); credentials, tokens,
> keys, LINE channel secrets and free-form JSON payload columns are never
> selectable. Each collection is capped at 2000 rows per request and continues
> by `collection` and `cursor`; the audit summary lists at most 500 recent
> events. Queries are scoped by the Tenant id alone, a Tenant the viewer does not
> own answers 404 exactly like one that does not exist, and each export records a
> TENANT_DATA_EXPORTED audit event. The route is an `expensive` API rate-limit
> class. No deletion or write of tenant data.

## Delivery boundary

The canonical record uses `planned` delivery status until the normal review and
merge process records otherwise. Local tests and governance do not establish
production deployment or activation.
