---
id: ZAI:WAREHOUSE-CONSOLE-20261225
doc_type: change-request
title: Warehouse console, a place-first view of stock
status: approved
version: "0.1.0"
approved_on: "2026-12-25"
relations: [{"type":"references","target":"ZAI:ADR-129"},{"type":"references","target":"ZAI:FR-174"},{"type":"references","target":"ZAI:FR-184"}]
---

# Warehouse console, a place-first view of stock

## Approval

On 2026-12-25 the owner was shown rendered frames of the
[warehouse console mockup](../../architecture/warehouse-console/approved-mockup-20261225.html)
(phone 375px and desktop) in the Claude Code session chat, with three
alternatives, and answered that alternative A is approved. There is no separate
signature. The same message stated that the slot opens before bins exist and
that a user who is not an owner needs both the Warehouse and the Inventory
grant. The wording of the requirement below was composed by the authoring agent
from the mockup and was not separately shown to the owner. Decisions are
recorded in
[ADR-129](../../decisions/ADR-129-WAREHOUSE-SLOT-OPENS-AS-A-PLACE-FIRST-VIEW.md).

## Approved statement

> Warehouse console at `/warehouse`: the `warehouse` slot of SCM opens as a place-first view over the Inventory ledger. It lists every storage location that is active or holds stock with its on-hand units and SKU count, reports the stock that names no location as its own unlocated entry, and shows the SKUs held at the selected location. From a location a user moves stock to another location through the existing atomic transfer, and opens the Inventory stocktake desk with that location preselected. It adds no model, migration, API or write path: reading and writing keep the Inventory grant and authority, the slot keeps its `warehouse` grant and the `physicalStock` capability gate, and creating or editing locations stays in Inventory.

## Delivery boundary

This note authorizes no schema change, migration, grant change, production
operation or deployment.
