---
id: ZAI:DROP-PIN-CLOCK-20261227
doc_type: change-request
title: Drop the PIN time clock
status: approved
version: "0.1.0"
approved_on: "2026-12-27"
prior_art: docs/change-requests/booking/restaurant-floor-editor-and-shifts-20261226.md
relations: [{"type":"references","target":"ZAI:ADR-132"},{"type":"references","target":"ZAI:ADR-127"}]
---

# Drop the PIN time clock

## Approval

On 2026-12-27 the owner said in chat, relayed by the lead Claude session to the
authoring agent. The words below are an English translation; the original was not
passed on:

> Time attendance is mostly already connected to fingerprint scanner systems; we
> do not want the PIN system.

The requirement statement below was composed by the authoring agent and was **not
shown to the owner**. There is no separate signature.

## Scope of the decision

- **Dropped:** the PIN time clock, meaning the clock on the venue's tablet with a
  clock-only staff PIN.
- **Unchanged:** the POS screen lock and its per-person PIN
  ([ADR-127](../../decisions/ADR-127-POS-SCREEN-LOCK-AND-STAFF-PIN.md), FR-301),
  and manager entry of punches that already exists in the `shifts` module.
- **Open and undesigned:** how a fingerprint scanner would be integrated. No
  scanner model is chosen. Importing punches is neither approved nor promised.

This changes documentation only: no application code, schema or migration.

## Approved amendment

### `ZAI:FR-316`

```text
| FR-316 | Time clock with a clock-only staff PIN: the PIN clock is withdrawn by the owner's decision of 2026-12-27 and is not to be built (no venue-device clock, no clock-only PIN and no staff self-entry by PIN); the title is kept only as this id's pinned subject. What remains of this requirement is manager entry: a shift manager can record a clock-in, break or clock-out on a person's behalf with a reason. Recorded times are never overwritten, a correction is a new entry with a reason and editor, a missing clock-out is never guessed, unusual punches are listed for managers, and time records are kept at least 2 years after that pay period is paid. Fingerprint scanner integration and punch import are undesigned, unapproved and no part of this requirement. | planned |
```
