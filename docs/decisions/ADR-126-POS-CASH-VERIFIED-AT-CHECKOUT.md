---
id: ZAI:ADR-126
title: POS cash is verified at checkout
version: "1.0.0"
status: accepted
created_at: "2026-12-24"
last_update: "2026-12-24"
author: Claude Sonnet 5.6
superseded_by: null
approval_scope: behaviour-amendment-fr-183-and-fr-196-for-pos-cash-only-no-migration-no-backfill
approved_on: "2026-12-24"
approved_by: "Owner instruction given directly in the Claude Code session chat on 2026-12-24 (answer to: POS cash confirmed immediately, transfers wait for checking)"
attributes:
  doc_type: architecture-decision
  domain: commerce
  scope: "A CASH payment taken by POS checkout is VERIFIED in the checkout transaction; every other method and every non-POS payment keeps the FR-163 verifier and the FR-196 two-person rule"
relations:
  - type: relates_to
    target: ZAI:ADR-065
  - type: relates_to
    target: ZAI:ADR-120
  - type: relates_to
    target: ZAI:FR-163
  - type: relates_to
    target: ZAI:FR-183
---

# ADR-126 — POS cash is verified at checkout

**Status:** Accepted on 2026-12-24 on the owner's chat instruction. It ships no
schema column and no migration, rewrites no row, and has no production effect
until deployed.

## Context

POS checkout (FR-183) wrote the order as `COMPLETED` with a `PENDING` payment for
every method. A counter sale paid in cash therefore did not count as revenue
until a second person verified it, one bill at a time. ADR-120 left this contract
for a separate decision.

## Decision

### D1 — Cash is verified in the checkout transaction

For `method: CASH`, checkout writes the Payment as `VERIFIED` with `verifiedAt`
set to the sale time and `verifiedByPersonId` set to the cashier. It records
`PAYMENT_RECORDED` and then `PAYMENT_VERIFIED` with `selfVerified: true` and
`pos: true`. Both rows commit or roll back with the sale.

### D2 — This is an exemption from FR-196

FR-196 forbids the recorder of a payment to verify it. POS cash is the one
exemption: the cashier who records it also verifies it, without holding the
`PAYMENT_VERIFIER` capability. The person taking the money is the only person
who sees it at that moment.

### D3 — Everything else is unchanged

`QR`, `TRANSFER`, `CARD` and `OTHER` at POS stay `PENDING`. Payments recorded on
an order outside POS, cash included, still need the FR-163 verifier and FR-196.

### D4 — Both implementations

The same rule applies to `apps/server` and to the POS checkout unit of work in
`services/scm`.

## Consequences

- No second person checks a POS cash sale. A shortage in the drawer is found by
  comparing the drawer with the verified POS cash, not by a verification queue.
  No cash-drawer closing feature exists yet.
- A mistaken cash sale can no longer be rejected, because only a `PENDING`
  payment can be rejected. It is corrected by recording a refund, which a
  second person verifies.
- Cash sales made before this change keep their `PENDING` payments and are
  verified the existing way. No backfill.

## Version history

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-24 | Initial acceptance on owner instruction |
