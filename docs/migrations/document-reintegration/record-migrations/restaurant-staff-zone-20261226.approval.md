---
id: ZAI:RESTAURANT-STAFF-ZONE-20261226
doc_type: change-request
title: Restaurant phase 1 — staff on duty per zone
status: approved
version: "0.1.0"
approved_on: "2026-12-26"
prior_art: none-found (npm run docs:find -- "staff zone assignment on duty")
relations: [{"type":"references","target":"ZAI:ADR-130"},{"type":"references","target":"ZAI:FR-193"}]
---

# Staff on duty per zone

## Approval

The owner's next message, relayed by the lead Claude session to the authoring
agent on 2026-12-26:

> แสดงพนักงานที่อยู่ประจำโซนด้วยได้ไหม ปกติเค้าทำกันไหม

The lead session relayed it as an addition to phase 1. It is a request for the
capability and a question about common practice. The design (per-shift
assignment, inheritance, no effect on availability or permissions, no names on
public screens) is the lead session's, adjusted by the authoring agent; it and
the statement wording were not separately shown to the owner.

## Approved statements

> FR-312. Staff on duty per zone.

The full statement is pinned in the record migration manifest
`restaurant-staff-zone-20261226`.

## Delivery boundary

`planned` only. No code, schema, migration or deployment. Attendance, shift
scheduling and tips are out of scope.
