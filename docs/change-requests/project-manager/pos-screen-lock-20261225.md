---
id: ZAI:POS-SCREEN-LOCK-20261225
doc_type: change-request
title: POS screen lock with a PIN per staff member
status: approved
version: "0.1.0"
approved_on: "2026-12-25"
relations: [{"type":"references","target":"ZAI:FR-183"},{"type":"references","target":"ZAI:FR-299"},{"type":"references","target":"ZAI:FR-300"}]
---

# POS screen lock with a PIN per staff member

## Approval

On 2026-12-25 the owner was shown four frames of the
[screen lock mockup](../../architecture/pos-screen-lock/approved-mockup-20261225.html)
in chat and approved it, and answered the product questions below in chat. The
lead Claude session relayed the approval and the answers to the authoring
agent. There is no separate signature. What the owner approved is the mockup
and these answers. The wording of the requirement statements below was composed
by the authoring agent and was not separately shown to the owner. The design
detail in [ADR-127](../../decisions/ADR-127-POS-SCREEN-LOCK-AND-STAFF-PIN.md)
comes from a design review, not from an owner answer.

### Owner answers recorded

- The counter device is shared. It locks after idle time (default 1 minute, the
  owner can change it, with a 10 second warning), has a manual lock button, and
  can lock after each sale (default off).
- The lock screen lists staff by name. Each unlocks with their own PIN of 4 to 6
  digits. After 5 wrong attempts they sign in with a password.
- A pending cart survives the lock and another person may continue it. The sale
  is recorded under whoever saves it. The server enforces the lock.
- A PIN unlock gives cashier access only, also for the Business owner. Anything
  else needs password sign-in.
- "Manager" means the Business OWNER, who may set a staff PIN and therefore
  knows it. Staff may set their own.
- The lock is off until an OWNER turns it on for a Business.

## Approved statements

> FR-301. POS screen lock with a PIN per staff member.

> SDD-115. Screen lock enforced on the persisted Session.

The full statements are pinned in the record migration manifest
`pos-screen-lock-20261225`.

## Delivery boundary

The canonical records use `planned` delivery status. This note authorizes no
production migration, secret provisioning or deployment.
