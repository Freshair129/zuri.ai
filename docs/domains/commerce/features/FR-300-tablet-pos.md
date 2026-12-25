---
domain: commerce
feature: FR-300
module: commerce
requirements:
  - FR-300
version: "0.1.0"
status: building
---

# FR-300 — Tablet POS

## Intent

A cashier on a tablet sells without scrolling past desktop chrome: products on
the left, the cart with its total and next action fixed on the right.
Decision: [ADR-125](../../../decisions/ADR-125-MOBILE-APP-SHELL-BELOW-768PX.md) D8.

## Where it lives

| Concern | Place |
|---|---|
| Width switch (768-1279px) | `apps/server/src/lib/use-is-phone.js` (`useIsTablet`) |
| Header, rail, drawer, on `/commerce/pos` only | `apps/server/src/components/layouts/TabletShell.jsx`, `AppShell.jsx` |
| Tiles, cart, payment, result | `apps/server/src/modules/commerce/components/tablet/PosTablet.jsx` |
| State and the one checkout write | `PosWorkspace.jsx`, shared with phone and desktop |
| No sale from a double tap on "รับเงิน" (phone too) | `apps/server/src/lib/use-settled.js` |
| Keypad entry rule | `apps/server/src/lib/pos-checkout.js` (`keypadInput`) |

The drawer renders the desktop domain bar and section menu themselves, so grants
and capability gates cannot differ from the desktop.

## Verification

- `apps/server/tests/unit/commerce-pos-checkout.test.js` — the keypad rule.
- `apps/server/tests/e2e/fr300-tablet-pos.spec.js` — 1024x768 and 768x1024:
  sales, missing price, visible primary button, unanswered checkout, width
  changes, drawer reachability, 1280px unchanged.

Per the verification policy, E2E runs on schedule or manual dispatch; a green
pull-request run is not a result for this spec. A real tablet, including its
on-screen keyboard and Back button, is not verified.
