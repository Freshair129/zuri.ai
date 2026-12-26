---
id: ZAI:RESTAURANT-FLOOR-EDITOR-AND-SHIFTS-20261226
doc_type: change-request
title: Phase 1 screens, floor plan editor and staff shifts approval
status: approved
version: "0.1.0"
approved_on: "2026-12-26"
prior_art: none-found (npm run docs:find -- "floor plan editor shift schedule time clock")
relations: [{"type":"references","target":"ZAI:ADR-130"},{"type":"references","target":"ZAI:ADR-127"}]
---

# Phase 1 screens, floor plan editor and staff shifts

## Approval

On 2026-12-26 the owner was asked in chat, relayed by the lead Claude session to
the authoring agent:

> อนุมัติแบบหน้าจอเฟส 1, ผังร้านแบบทำ POS ก่อน และกะตาม D1–D9 ไหม

The owner answered:

> อนุมัติทั้งหมด

This is a direct owner chat approval of:

- the phase 1 screen mockup
  [phase1-mockup-20261226.html](../../architecture/restaurant-bundle/phase1-mockup-20261226.html);
- the floor plan editor as one product with two views over one plan, the POS view
  first and the 3D view later as view-only;
- the recommended answers to D1 to D9 in the
  [staff shift proposal](../../architecture/staff-shifts/proposal.md).

The requirement statements below, the record models and the other design detail
were composed by the authoring agent from the design notes and were **not shown to
the owner**. There is no separate signature.

## Scope

[ADR-131](../../decisions/ADR-131-FLOOR-PLAN-EDITOR-ONE-PLAN-TWO-VIEWS.md),
[ADR-132](../../decisions/ADR-132-SHIFTS-DOMAIN-AND-CLOCK-ONLY-STAFF-PIN.md), the
[shifts charter](../../domains/shifts/CHARTER.md) and the requirement records.
Documentation only: no application code, schema or migration.

## Approved statements

> FR-313. Floor plan editor with floors, layers and typed elements.

> FR-314. Floor plan draft, check and publish versions, with a staff view.

> FR-315. Shift schedule and live shift board.

> FR-316. Time clock with a clock-only staff PIN.

The titles above summarize them; the full statements are pinned in the record
migration manifest `floor-editor-and-shifts-20261226`.

## Delivery boundary

`planned` only. This note authorizes no production migration, secret provisioning
(`ZURI_PIN_PEPPER`) or deployment.
