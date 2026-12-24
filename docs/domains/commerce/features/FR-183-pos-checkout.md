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

## Presentations

One workspace (`PosWorkspace`) owns the cart, the checkout write and the
unanswered-checkout block for all three layouts: phone below 768px (FR-299),
tablet 768-1279px ([FR-300](FR-300-tablet-pos.md)) and the desktop console.

## Not in this slice

Cash-drawer opening and closing, price lists, and receipt printing.
