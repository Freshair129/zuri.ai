---
id: ZAI:CLOCK-PIN-APPROVAL-20261226
doc_type: change-request
title: Clock PIN and venue tablet design approval
status: approved
version: "0.1.0"
approved_on: "2026-12-26"
prior_art: none-found (npm run docs:find -- "clock PIN activation venue tablet approval")
relations: [{"type":"references","target":"ZAI:ADR-132"},{"type":"references","target":"ZAI:ADR-127"}]
---

# Clock PIN and venue tablet

## Approval

On 2026-12-26 the owner approved in chat, as proposed, all of the
[clock PIN proposal](../../architecture/staff-shifts/clock-pin-proposal.md). The
lead session relayed the approval to the authoring agent.

This is a direct owner chat approval of the design. It is **not** a human review
of any code, and there is no separate signature.

## Approved

1. An enrolled clock device, not a Session.
2. A self-chosen PIN through a one-time activation code, never valid for POS.
3. The daily and per-device limits of section 4 of the proposal.
4. PIN activation through LINE is later; the tablet comes first.

The choices in section 7 of the proposal were made while building and were **not**
shown to the owner.

## Scope

The backend of [FR-316](../../requirements/FR-316.md) and a screen mockup. No
screen code until the owner approves the mockup. FR-316 stays `planned`. This
note authorizes no production migration, secret provisioning or deployment.
