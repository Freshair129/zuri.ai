---
id: ZAI:RESTAURANT-BUNDLE-PHASE0-20261226
doc_type: change-request
title: Restaurant bundle phase 0 — rooms and zones bookable, packages later
status: approved
version: "0.1.0"
approved_on: "2026-12-26"
prior_art: none-found (npm run docs:find -- "restaurant table reservation queue")
relations: [{"type":"references","target":"ZAI:ADR-130"},{"type":"references","target":"ZAI:FR-169"}]
---

# Restaurant bundle phase 0

## Approval

The owner typed this in chat on 2026-12-26, relayed by the lead Claude session to
the authoring agent. There is no separate signature.

> อันนี้ก็คือรวมถึงระบบห้องด้วยใช่ไหมบางร้านมีห้องอาหารให้จองมีห้องส่วนตัวหรือแม้กระทั่งโซนของร้านและกรณีที่เป็นแพ็กเกจเป็นขายบันเดิลเช่นมีการรวมห้องรวมโต๊ะเก้าอี้แล้วก็เซอร์วิสอื่นๆแล้วก็อาหารพวกนี้ก็สามารถไปปลูกสูตรเอาทีหลังทำ BOM เอาได้ถ้าไม่ต้องเพิ่มอะไรตรงนี้เพื่อให้ตรงนั้นได้ก็เริ่มเสร็จสุดได้เลยบันทึกเขียน ARD ด้วยนะ

This approves the **direction**: rooms, private rooms and whole zones bookable;
packages of room, tables, chairs, services and food possible, with the food/BOM
part added later; proceed if nothing blocks that; record an ADR ("ARD" read as a
typo). The requirement wording below was composed by the authoring agent and was
not separately shown to the owner. The quantity/pool data model was decided by
Opus under the owner's delegation and is not a human approval.

## Scope

Phase 0: [ADR-130](../../decisions/ADR-130-RESTAURANT-BUNDLE-AS-CORE-MODULES-AND-HIERARCHICAL-BOOKABLE-RESOURCES.md),
the [booking](../../domains/booking/CHARTER.md) and
[restaurant](../../domains/restaurant/CHARTER.md) charters, the requirement
records and the phase 1 screen mockup. No application code, schema or migration.

## Approved statements

> FR-308. Restaurant module switches and business-type preset.

> FR-309. Bookable resources with a hierarchy and staff reservations.

> FR-310. Walk-in queue and queue display.

> FR-311. Floor plan and seating.

The full statements are pinned in the record migration manifest
`restaurant-bundle-phase1-20261226`.

## Not decided

Deposit and extra-seat or room pricing stay open. Recommended defaults: deposit
off; no charge in phase 1.

## Delivery boundary

The records use `planned` delivery status. Screens need the owner's approval of
the [mockup](../../architecture/restaurant-bundle/phase1-mockup-20261226.html)
before code. This note authorizes no production migration, secret provisioning or
deployment.
