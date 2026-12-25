---
id: ZAI:ADR-125
title: Below 768px the Business shell becomes a mobile app shell
version: "1.8.0"
status: accepted
created_at: "2026-12-22"
last_update: "2026-12-25"
author: Claude
superseded_by: null
approval_scope: mobile-app-shell-below-768px-presentation-only
approved_on: "2026-12-22"
approved_by: "Owner decision 2026-12-22, given in chat to the lead Claude session and relayed to the authoring agent. This is a human owner decision; it is not a delegated decision"
attributes:
  doc_type: architecture-decision
  domain: project-manager
  scope: "Presentation of the Business shell and redesigned surfaces at viewport widths below 768px; no URL, grant, route-guard, schema or business-rule change"
relations:
  - type: relates_to
    target: ZAI:ADR-008
  - type: relates_to
    target: ZAI:ADR-010
  - type: relates_to
    target: ZAI:ADR-011
  - type: relates_to
    target: ZAI:ADR-096
  - type: relates_to
    target: ZAI:FR-299
  - type: relates_to
    target: ZAI:FR-300
---

# ADR-125 — Below 768px the Business shell becomes a mobile app shell

**Status:** Accepted on 2026-12-22 (owner). The designed screens (frames 1-17)
are merged to `main` in PRs #918, #919 and #921-#926; frame 18 is not built (D6).
Not verified on a real phone, including iOS Safari and Android back behaviour.
No deployment is claimed. Delivery state is tracked in the
[roadmap](../roadmap/ROADMAP.md).
Amends [ADR-008](ADR-008-BUSINESS-CENTRIC-SHELL-AND-SCOPE-LENS.md),
[ADR-010](ADR-010-ZURI-HERITAGE-DESIGN-SYSTEM.md) and
[ADR-011](ADR-011-CONTEXT-BAR-AND-BUSINESS-SCOPE-CEILING.md) for viewports
narrower than 768px only.

## Context

The owner found the web application unusable on phones. At 375px the shell
stacks a topbar, a horizontally scrolling domain bar and a breadcrumb strip,
keeps an unlabelled icon rail beside the content, and shows desktop tables and
forms at a smaller size. The owner approved an 18-frame design with Thai
captions, kept verbatim as
[approved-mockup-20261222.html](../architecture/mobile-app-shell/approved-mockup-20261222.html).
Every name, code and figure in it is fictional. Its own header text says no code
or document had been changed when it was drawn.

## Decision

### D1 — One header, a labelled bottom bar and a menu sheet

Below 768px the Business shell renders:

- one 56px header: Business name (opens the switcher), search (command palette)
  and notifications;
- content at full width, starting with the page title and the domain's local
  tabs;
- a bottom navigation whose items are all labelled;
- a "เมนู" sheet listing every granted domain that is not on the bottom bar,
  keeping the existing groups, with profile and sign-out.

It renders no sidebar rail, no domain bar and no breadcrumb strip. At 768px and
above nothing changes. URLs, route keys, grants, capability gates, route guards
and business rules are unchanged at every width.

### D2 — Bottom bar composition is derived from grants

`หน้าหลัก` (Business Home) is always first and `เมนู` always last. Between them
come at most three domains that the viewer is granted in the selected Business,
taken in this fixed priority:

`commerce`, `inventory`, `projects`, `customer`, `procurement`

The existing visibility rules apply before the priority does (FR-061, the
`physicalStock` capability gate, reserved slots). A viewer with fewer eligible
domains gets fewer items. Users cannot pin or reorder items. Short labels in the
design: ขาย, สต็อก, งาน, แชท, จัดซื้อ. The bar is a presentation projection, not
a new grant.

### D3 — A mobile-only Business quick-switch sheet

Tapping the Business name opens a bottom sheet of the viewer's Businesses in the
current Organization, with the viewer's role in each, and a button to the
existing Business picker. Switching keeps the current page when the target
Business has the domain and the viewer is granted it; otherwise the existing
rule applies (land on Business Overview with a notice).

This is a scoped exception to ADR-011 and to ADR-008 D4's "no persistent topbar
scope dropdowns". The sheet is transient, exists only below 768px, switches
Business only, and adds no context level. Business remains the scope ceiling.

### D4 — Cards replace tables

Below 768px a redesigned collection surface shows cards or list rows, not a
horizontally scrolling table. A redesigned page never scrolls horizontally as a
whole: boards show one status at a time and overflow tabs fold into
"เพิ่มเติม". A surface not yet redesigned keeps its current behaviour until it
is migrated.

### D5 — Touch and contrast rules

Touch targets are at least 44px and the primary button is 48px. Text inputs use
16px type and are 48px high, with the label above and the correction below.
There is one primary action per screen, within thumb reach (floating at bottom
right on lists, a sticky bar on forms). Primary buttons use dark ink on amber
(about 6.5:1) instead of white on amber (about 2.8:1).

### D6 — Designed scope, and what is not accepted

The design covers the shell, switcher, Business overview, order list, new order,
receive payment, order detail and payment verification, empty and error states,
the product list, goods receipt, the project board and work list, and member
list and permissions (frames 1-17).

**Frame 18, the FEFO/FIFO stock-method template, is not accepted for this
round.** Stock issue stays FEFO as FR-155 states. POS, the CRM inbox,
procurement, LINE OA Studio and knowledge screens are not designed; they get the
shell only.

### D7 — POS and procurement screens (added 2026-12-24)

D6 left POS and procurement with the shell only. A check at 375px on 2026-12-24
found that the POS result card (with the change due) appears above the viewport
after checkout, and that procurement tables hide their row actions and append
the create and receive forms under the list. The design for both is
[approved-mockup-pos-procurement-20261224.html](../architecture/mobile-app-shell/approved-mockup-pos-procurement-20261224.html)
(frames 1-10, fictional data).

Below 768px POS is four steps (products, cart, payment, result) and procurement
uses cards with full-screen create, detail and receive views. D4 and D5 apply.
No URL, API, grant or business rule changes; prices are still typed by the
cashier, and a received quantity is never filled in without the user's action.
Supplier cost sheets, barcode scanning and a price catalogue are not designed.

Approval: the owner was shown the mockup in chat on 2026-12-24, was asked
whether to approve it, and told the lead Claude session to go ahead on its best
judgment. Layout details the mockup does not fix are the lead session's choice.

### D8 — Tablet POS from 768px to 1279px (added 2026-12-25)

D1 and D7 stop at 767px, so a tablet got the desktop chrome and the desktop POS
console. For the `/commerce/pos` route only, at viewport widths 768-1279px, this
amends D1's "at 768px and above nothing changes". The design is
[approved-mockup-pos-tablet-20261225.html](../architecture/mobile-app-shell/approved-mockup-pos-tablet-20261225.html)
(frames 1-5, fictional data); the requirement is ZAI:FR-300.

- One compact header (menu, Business, branch and warehouse, stock reload,
  notifications) and a narrow icon rail replace the context bar, domain bar,
  sidebar, breadcrumb strip and footer. The rail holds the same items as the D2
  bottom bar.
- The menu drawer holds what that chrome offered at this width: the domain bar
  entries and the current section menu (both under the existing grants and
  capability gates), command search, the organization and Business context with
  the existing Business picker, the ERP/PM lens, the Roadmap control behind its
  operator capability, the language marker, profile and sign-out. The drawer
  drawn in frame 5 is illustrative.
- Product tiles are three columns in landscape and two in portrait. The cart
  panel is fixed on the right; its lines scroll inside it and its total and
  primary button stay visible. Payment and result replace the panel content.
  Cash has an on-screen numeric keypad. Controls are at least 44px high and
  text inputs use 16px type.
- Presentation only: state and the checkout write stay in the one POS workspace
  shared with D7 and the desktop console, so a width change cannot drop the
  cart, the unanswered-checkout block or the result.

On the phone (D7) and the tablet, the save button takes no tap for half a
second after the payment step appears (added 2026-12-25 from a review finding):
it sits where "รับเงิน" was, the chosen method outlives a sale, and a non-cash
sale needs nothing else, so a double tap could record one unseen.

Below 768px (D7), from 1280px and on every other page nothing changes. Back
button handling (D6) is not extended to the tablet layout.

Approval: the owner was shown five rendered frames in chat on 2026-12-25 and
approved them. Layout details the mockup does not fix are the implementing
agent's choice.

## Open items

None of these is promised. Each needs its own check before the page that uses it
is built. Findings are from a source reading at `ce2a8498`; later notes are dated.

1. **Overview attention items for pending payments and low stock** (frame 4).
   The Business Home attention queue has no such rows today. This needs new
   read-model data. **Still open (2026-12-23):** the phone overview shows the
   existing attention rows only; neither row is built. Recorded by the
   implementing agent; no decision or human approval is implied.
2. **Lot expiry on the receive form** (frame 13). **Resolved 2026-12-22 by
   owner decision, relayed by the lead session: a reviewed contract extension.**
   `zRecordMovement` takes an optional `expiresAt` on a receipt that names a
   `lotCode`. A new lot is created with it; an existing lot without an expiry
   takes it, audited with the previous value; the same date is accepted; a
   different date refuses the whole receipt. No schema change. The wording of
   ZAI:FR-155 does not mention an expiry on a receipt and was not amended: it
   is a source-preserved record, so a wording change needs its own reviewed
   requirement. **Note 2026-12-23:** the refusal above is the movement contract's.
   The Procurement goods receipt (FR-165) is a different path: it fills an
   undated lot but keeps an existing expiry and silently ignores a differing one.
   That gap is an open follow-up in the roadmap.
3. **"สร้างออเดอร์และรับชำระ"** (frame 7). **Default chosen 2026-12-22 by the
   lead session under the owner's standing delegation. It is not a human
   approval and the owner may revise it.** The action creates the order as
   before and opens the existing payment sheet for it. It does not confirm the
   order, because a payment can already be recorded on a DRAFT order. Closing
   or failing the payment step leaves the draft order in place. After a create
   whose answer never arrived the screen asks the user to check the order list
   before sending it again. **2026-12-23:** the create contract takes an optional
   `idempotencyKey`, one per draft, so sending that draft again answers with the
   order already saved; if the draft was edited in between it is refused once
   with `SALES_ORDER_ALREADY_CREATED`. No schema change: the order id is derived
   from the Business, the actor and the key. Chosen by the lead session under the
   owner's standing delegation; not a human approval.
4. **Barcode scan on the new-order screen** (frame 6). An identifier resolve
   route exists; camera scanning on this screen has not been assessed, and the
   built screen has none (2026-12-23).
5. **Controls with no place in the design:** the ERP/PM lens toggle (ADR-008
   D3), the topbar Roadmap control (FR-105) and the TH/EN marker. The proposed
   home is the menu sheet; the owner has not decided. As built (2026-12-23) the
   menu sheet carries the Roadmap control and the TH/EN marker; the phone shell
   has no lens toggle. This records the code, not an owner decision.
6. **Order detail** (frame 9) is a full-screen view. It must not add or change a
   URL.
7. **Desktop button contrast.** D5 applies below 768px. Whether desktop primary
   buttons follow is not decided.

## Alternatives and consequences

Keeping the desktop chrome and only shrinking it was rejected: the stacked bars
and unlabelled rail are the problem. User-pinned tabs were not chosen. A new
mobile route tree or a separate client was not chosen, so grants and URLs have
one implementation.

The shell gains a second presentation that tests must cover at a narrow
viewport. Below 768px, FR-250's "sidebar modules" are presented as module
navigation without a sidebar; the six modules and every destination remain.

## Verification

Implementation is accepted against FR-299 with browser tests at 375-390px and at
desktop width: no horizontal page overflow, bottom-bar composition for owner and
restricted members, every granted domain reachable through the bar or the sheet,
and unchanged desktop navigation.

The browser specs are `apps/server/tests/e2e/fr299-mobile-*.spec.js`. Under the
verification policy, E2E runs on schedule or manual dispatch, so a green
pull-request run is not a result for them. The scheduled run of
2026-12-23 on `d3f3793a` (run 51199937874) had 302 passed and 3 flaky: one test
each in the inventory, new-order and orders specs got a failed API answer while
creating its data and passed on retry. The run is red, because the policy fails
on flaky. The cause was SQLite lock waits taking every database engine thread on
the 4-CPU runner (`.brain/rca/2026-12-23-e2e-sqlite-engine-thread-starvation.md`);
run 51237458696 on the fix branch had 305 passed, none flaky.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.0.0 | 2026-12-22 | accepted | Record the owner-approved mobile shell decisions | uncommitted | Claude |
| 1.1.0 | 2026-12-22 | accepted | Resolve open item 2: a lot receipt may carry an expiry date | uncommitted | Claude |
| 1.2.0 | 2026-12-22 | accepted | Open item 3: delegated default, create does not confirm (lead session, not a human approval) | uncommitted | Claude |
| 1.3.0 | 2026-12-23 | accepted | Open item 1 note: overview built without the two rows, item stays open | uncommitted | Claude |
| 1.4.0 | 2026-12-23 | accepted | Record merged implementation and verification limits; notes on open items 2, 4 and 5. No decision changed | uncommitted | Claude |
| 1.5.0 | 2026-12-23 | accepted | Open item 3: order creation takes a per-draft idempotency key (delegated to the lead session) | uncommitted | Claude |
| 1.6.0 | 2026-12-24 | accepted | D7: POS and procurement phone screens (owner go-ahead in chat) | uncommitted | Claude |
| 1.7.0 | 2026-12-25 | accepted | D8: tablet POS layout, 768-1279px on `/commerce/pos` only, FR-300 (owner approved the mockup in chat) | uncommitted | Claude |
| 1.8.0 | 2026-12-25 | accepted | D7/D8: the phone and tablet save button ignores taps for a moment after the payment step appears (review finding, implementing agent) | uncommitted | Claude |
