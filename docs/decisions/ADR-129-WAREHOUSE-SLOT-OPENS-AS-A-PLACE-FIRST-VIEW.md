---
id: ZAI:ADR-129
title: The Warehouse slot opens as a place-first view of the Inventory ledger
version: "1.0.0"
status: accepted
created_at: "2026-12-25"
last_update: "2026-12-25"
author: Claude Sonnet 5.6
superseded_by: null
approval_scope: warehouse-slot-navigation-and-read-and-transfer-ui-no-schema-no-new-api
approved_on: "2026-12-25"
approved_by: "Owner answer in the Claude Code session chat on 2026-12-25 approving alternative A of the shown mockup"
attributes:
  doc_type: architecture-decision
  domain: inventory
  scope: "The warehouse bar slot reserved by ADR-069 D3 opens as a UI over the Inventory ledger before bins and stocktake campaigns exist"
relations:
  - type: relates_to
    target: ZAI:ADR-069
  - type: relates_to
    target: ZAI:ADR-074
  - type: relates_to
    target: ZAI:FR-167
  - type: relates_to
    target: ZAI:FR-174
  - type: relates_to
    target: ZAI:FR-184
---

# ADR-129 — The Warehouse slot opens as a place-first view

**Status:** Accepted on 2026-12-25 on the owner's chat approval. No migration and
no production effect until deployed.

## Context

ADR-069 D3 reserved the `warehouse` slot for locations, bins, transfers and
stocktake. ADR-074 D1 put locations and transfers in the Inventory lane and kept
the slot `soon` until a bins-and-stocktake console is built. FR-184 then added a
stocktake desk to Inventory. Inventory therefore already creates locations,
transfers stock and counts it, but every view starts from a SKU: no screen
answers "what is at this location".

## Alternatives

1. **A — a place-first view in the slot (chosen).** Locations, their contents,
   move and count. Inventory keeps the SKU-first screens.
2. **B — add a per-location view to `/inventory/locations` and leave the slot
   reserved.** Smaller, but the owner's Warehouse module stays absent.
3. **C — move locations and stocktake out of Inventory into Warehouse.** The
   cleanest split, but it rebuilds existing navigation and authority.

## Decision

### D1 — The slot opens now, without bins

`warehouse` is no longer `soon`. This amends the "until" condition of ADR-074 D1
and the reserved wording of ADR-069 D3 and FR-167. Bins and stocktake campaigns
are still not built; each needs its own requirement and schema change.

### D2 — Inventory keeps ownership

Warehouse is a navigation domain and a UI, not a second module or ledger. Its
page and code belong to the Inventory lane. It calls the existing Inventory APIs
and adds no model, route handler or write path.

### D3 — Two grants

The page needs the `warehouse` grant, as every domain route does. Its data needs
the `inventory` grant, because the APIs enforce it. No grant is implied or
migrated. A user with only the `warehouse` grant sees that the Inventory grant is
missing. Owners hold both.

### D4 — What stays in Inventory

Creating, editing and archiving locations stay on `/inventory/locations`.
Counting stays on `/inventory/stocktakes`; the console only preselects the
location there.

## Consequences

- Transfer and per-location stock now have two entry points: by SKU and by
  location. Both use the same services, so they cannot disagree.
- Existing non-owner memberships gain nothing. An owner grants Warehouse to the
  staff who should see it.
- The `physicalStock` capability still hides the slot (FR-169).

## Version history

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-25 | Initial acceptance on owner approval |
