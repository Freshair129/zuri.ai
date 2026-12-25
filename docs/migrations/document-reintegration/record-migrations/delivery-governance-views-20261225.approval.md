---
id: ZAI:DELIVERY-GOVERNANCE-VIEWS-20261225
doc_type: change-request
title: Delivery Governance project views
status: approved
version: "0.1.0"
approved_on: "2026-12-25"
relations: [{"type":"references","target":"ZAI:ADR-096"},{"type":"references","target":"ZAI:ADR-103"},{"type":"references","target":"ZAI:FR-250"},{"type":"references","target":"ZAI:FR-272"}]
---

# Delivery Governance project views

## Approval

On 2026-12-25 the owner was shown six rendered frames of the
[mockup](../../architecture/project-manager-system/approved-mockup-delivery-governance-20261225.html),
together with the findings below, and approved it in the authoring session.
There is no separate signature. The approval is of the mockup and the proposed
scope; the wording of the requirements below was composed by the authoring agent
and was not separately shown to the owner.

## Findings the design rests on

- `ProjectApprovalRequest` (FR-272) has a decision route, but no production code
  calls `requestApproval`, so the review queue is empty until a producer exists.
  This change does not add a producer.
- `PipelineRun` is data-ingestion evidence with no Project link. It is not test
  or release evidence. Release evidence is read from the Project's `Gate` rows.
- `GET /api/audit` is operator-only and most `AuditEvent` writers leave
  `businessId` null. Activity is therefore composed per Project from the
  Project's own record ids, as the FR-077 inventory already does.

## Approaches

1. **Per Project, with a Business-level Project picker (chosen).** Complete data
   and one authorization rule (Project readability).
2. One cross-Project feed per Business. Faster overview, but needs a new
   aggregation and filtering authority. Deferred.

## Approved statements

| ID | Statement |
|---|---|
| FR-302 | Project review queue: an authorized reader of one Project sees every FR-272 approval request of that Project across execution runs, with state, action class, expected effect, requester and expiry, a pending request past its expiry shown as expired; a current eligible reviewer other than the requester approves, or rejects with a reason, through the existing FR-272 decision route. Reading creates and changes nothing, and no request producer, grant or eligibility rule is added. |
| FR-303 | Project release evidence view: an authorized reader of one Project sees its gates with status, required flag, target date and recorded evidence, and how many required gates are satisfied (passed or waived). It is read-only, reads the existing gate list, and never presents data-pipeline runs as test or release evidence. |
| FR-304 | Project activity feed: an authorized reader of one Project sees the audit events of that Project and of its workstreams, containers, work items, milestones, gates, files, dependencies, execution runs and approval requests, newest first, paged and filterable by record type, with time, action, record title and actor name; raw payloads, before and after snapshots and events of other Projects are never returned, and the operator-only installation audit read is unchanged. |
| FR-305 | Delivery Governance navigation: the Delivery Governance module opens a Business-level Project picker showing pending reviews and unsatisfied required gates per readable Project, and each Project has review, release evidence and activity tabs; Risks stays planned. It adds no grant, schema change or write path. |

## Delivery boundary

No Prisma schema change, migration, new grant, production operation or
deployment. Canonical records use `planned` delivery status.
