---
domain: commerce
feature: FR-183
module: commerce
requirements:
  - FR-183
version: "0.1.0"
status: building
---

# FR-183 — POS checkout

## Intent

Sell a walk-in order at the counter in one transaction: order, payment and
Inventory issue together, or nothing.

## Payment state (2026-12-24)

This amends the FR-183 registry statement, which describes every POS payment as
`PENDING`. Decision:
[ADR-126](../../../decisions/ADR-126-POS-CASH-VERIFIED-AT-CHECKOUT.md).

| Method | State after checkout | Counts as revenue |
|---|---|---|
| `CASH` | `VERIFIED` by the cashier, audited as `selfVerified` | immediately |
| `QR`, `TRANSFER`, `CARD`, `OTHER` | `PENDING` | after the FR-163 verifier, who is not the cashier (FR-196) |

The same rule runs in `apps/server` (`pos-cashier-service.js`) and in
`services/scm` (`workflows/pos-checkout.js`).

A mistaken cash sale is corrected by a refund. It cannot be rejected.

## Not in this slice

Cash-drawer opening and closing, price lists, and receipt printing.
