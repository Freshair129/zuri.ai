---
domain_id: DOM-COMMERCE
domain: commerce
modules:
  - commerce
owns_models:
  - PricingRuleSet
  - PricingCalculation
  - SalesOrder
  - SalesOrderLine
  - Payment
  - BusinessBillingProfile
  - CommerceDocument
  - CommerceDocumentSequence
owns_routes:
  - src/app/(pm)/commerce/**
  - src/app/api/commerce/**
owns_code:
  - src/modules/commerce/**
technical_owner: TD-COMMERCE
status: active-foundation
version: "1.2.0b"
created_at: "2026-09-07T00:30:00+07:00"
updated_at: "2026-09-17T03:00:00+07:00"
---

<!-- owns_routes are longest-prefix globs (ADR-025). The two claims reserve the
     `/commerce` page tree and the `/api/commerce/**` handlers away from
     project-manager's `src/app/(pm)/**` + `src/app/api/**` catch-all. The
     generators read each list as an unbroken run of `  - value` lines, so
     annotations stay outside the frontmatter. -->

# Commerce domain charter

> For LLM readers: [llms.txt](../../../llms.txt) is the repository index, and
> The optional one-file corpus can be built locally with `npm run docs:llms`;
> its `llms-full.txt` output is generated and not committed.

## Mission

Commerce is the Business-scoped authority for **what the Business sold, how the
money settled, and which local document snapshot records that sale**: the sales
order with its lines, the payments and refunds against it, revenue that only
verified money makes, and immutable invoice/receipt/tax-document snapshots. It
answers, for every Business,

1. What did we sell, to whom, from which conversation, for how much?
2. What has actually been paid — verified, not merely claimed — and what is
   still owed?
3. Where did the revenue come from: chat (attributed to a Conversation), the
   shop floor, online?
4. Which stock did a sale consume?
5. Which configured issuer, buyer, tax and payment facts were captured when a
   document was previewed or issued?

Stable identities:

```text
Product domain:   DOM-COMMERCE
Technical owner:  TD-COMMERCE
Route key:        commerce
Display label:    Commerce
```

Architecture decision: [ADR-065](../../decisions/ADR-065-COMMERCE-LANE-ORDERS-AND-PAYMENTS-BOUNDARY.md).

## Owned records

- `PricingRuleSet` and `PricingCalculation` — Business-scoped draft/immutable
  approved formula versions and deterministic results with pinned source/rule/input
  lineage (FR-253, ADR-098; TASK-ZAI-055/056). Only an authorized sell-side projection
  is admitted by Knowledge; internal costs and rule variables are not public data.

- `SalesOrder` (`order_id`) — `code` `ORD-YYYYMMDD-NNN` unique per Tenant,
  Business-scoped, optional `Customer` and `Conversation` of the same Tenant,
  `origin` CHAT / WALK_IN / ONLINE, DRAFT → CONFIRMED → COMPLETED, cancel from
  either open state, money as integer satang (FR-166).
- `SalesOrderLine` — a line that may name an Inventory `Product` (SKU) with a
  price given at the time of sale, a quantity and a discount (FR-166).
- `Payment` (`payment_id`) — `code` `PAY-YYYYMMDD-NNN`, PAYMENT or REFUND,
  method, amount, PENDING → VERIFIED | REJECTED, `bankReference` unique per
  Tenant as an attribute, the slip as a `FileAsset` (FR-163).
- `BusinessBillingProfile` — one Business-scoped profile for the configured
  non-VAT/VAT policy and verified PromptPay recipient. Seller legal identity is
  read from the existing `LegalEntity`; it is not copied into a Commerce seller
  master. The owner configuration flow may update `LegalEntity.legalAddress`
  and the selected `Branch` address/tax code only when the shared-identity
  guard permits it (FR-186).
- `CommerceDocument` (`commerce_document_id`) — immutable `INVOICE`,
  `RECEIPT`, `TAX_INVOICE` or `ABB_TAX_INVOICE` snapshot for one Business,
  order and active Branch. Issue allocates one per-Business/type/calendar-year
  sequence, stores the canonical request hash beside the idempotency key, and
  writes one audit row; preview has no number, timestamp or row (FR-186).
- `CommerceDocumentSequence` — the transactional per-Business/type/year
  counter used by `CommerceDocument`; it is an implementation record, never a
  user-editable numbering input.

**Never stored:** an order's total, paid, balance or payment state. They are
computed on every read from the lines and the VERIFIED payments — the same
rule progress and stock on-hand follow.

## Explicitly not owned

| Concept | Authority | Commerce behavior |
|---|---|---|
| `Product`, `ProductMaster`, stock and its ledger | Inventory | a line names a SKU by internal id; fulfilment calls Inventory's exported `appendMovement` inside the order's transaction and never widens Inventory's authority |
| `Customer`, `Conversation` | crm | read by internal id through the Business's tenant (BR-001); never written |
| `FileAsset` bytes | file management | the slip is a reference; bytes stay where every file lives |
| Catalogue offers, gift tiers, recipient segments, price tiers, corporate clients (`CatalogOffer`, `GiftTier`, `RecipientSegment`, `CorporateClient` in the owner's ontology) | **this lane, later** — each its own FR | a line's price is given at sale time until an offer catalogue exists |
| Slip OCR | a later candidate extraction (the Asset evidence rule: a candidate never verifies itself) | a human verifies; `PAYMENT_VERIFIER` or the owner |
| LegalEntity and Branch identity | Identity / Business master data | Billing reads the verified LegalEntity and selected active Branch; Billing may update address fields only through the owner flow and refuses a shared LegalEntity edit |
| Statutory e-tax certification, tax filing and provider settlement | external legal/provider boundary | local snapshots and PromptPay payloads carry no statutory or bank-success claim |
| Store credit | future Finance / Commerce FR | not modelled |
| Ads, ROAS, attribution to an ad | future Marketing lane | `origin` CHAT and `conversationId` are the hook; no ad id is stored (ADR-054 D5) |
| Purchase orders, goods receipts, suppliers | Procurement (`docs/domains/procurement/CHARTER.md`, FR-164 / FR-165) | the buy side; Commerce is the sell side. Both meet only in the Inventory ledger (a receipt adds, a fulfilled order removes) |

## Scope and authorization

Every owned row carries `tenantId` and `businessId`, derived on the server from
the trusted viewer and the selected visible Business (`businessId` in a request
is a selector the service validates, never the scope). Reading needs Business
visibility plus the `commerce` domain (FR-061). Writing an order and recording
a payment need Business OWNER or `SALES_REP` (`commerce.order.write`);
verifying or rejecting a payment needs Business OWNER or `PAYMENT_VERIFIER`
(`commerce.payment.verify`). Every refusal of scope is the FR-072
`404 Business not found`.

## Aggregate invariants

- Internal keys are UUIDs; codes and bank references are never keys.
- Money is integer satang in every column; the API speaks baht with at most
  two decimals.
- Lines change only while DRAFT; CONFIRM locks them; COMPLETE needs CONFIRMED.
- COMPLETE (and with it any stock issue) also needs verified settlement: VERIFIED payments net of VERIFIED refunds cover the order total, else `409 COMMERCE_SETTLEMENT_NOT_VERIFIED` with nothing changed. POS checkout does not pass this path and is unchanged; historical rows are not rewritten ([ADR-120](../../decisions/ADR-120-VERIFIED-SETTLEMENT-BEFORE-ORDER-COMPLETION.md), delegated decision D-D11).
- A payment cannot be recorded on a CANCELLED order; a refund can, and a refund
  is never verified beyond what was verifiably paid.
- Only VERIFIED payments count — for the order's state and for revenue.
- Fulfilment issues every counted line or nothing; a SERIAL-tracked line is
  refused (a sale cannot pick serials).
- A document request carries buyer `ISSUANCE_INPUT` or the explicitly allowed
  anonymous walk-in receipt policy. Seller identity, tax policy and PromptPay
  recipient come from current Business configuration; missing or unverified
  values fail explicitly.
- A durable `RECEIPT` requires verified payment at least equal to its document
  gross amount. Preview may show unpaid or pending state without claiming that
  money was received.
- Preview is POST and non-persistent. Issue is POST, requires an idempotency
  key, persists an immutable snapshot and canonical request hash, and retries
  the exact request to the same document. Reusing the key with a changed
  order, type, branch, buyer or PromptPay choice fails with 409.
- POS checkout creates a WALK_IN order, a payment and tracked stock issues
  atomically. POS cash is VERIFIED by the cashier at checkout (ADR-126); for
  every other payment the existing verifier is the only path to VERIFIED money.
  Cash change is computed from integer satang.
- Every write is one transaction that bumps `version` and appends one
  `AuditEvent` (`SALES_ORDER`, `PAYMENT`, `BUSINESS_BILLING_PROFILE`,
  `COMMERCE_DOCUMENT`).

## Source layout

```text
src/modules/commerce/
├── domain/commerce.js                          money, contracts, totals, status machines, revenue
├── application/commerce-authority.js           the view / order / verify ladder, FR-072 refusals
├── application/sales-order-service.js          the only writer of orders and lines (FR-166)
├── application/payment-service.js              the only writer of payments (FR-163)
├── application/revenue-read-model.js           verified revenue by origin and day (read-only)
├── domain/billing.js                            billing/POS schemas, VAT and PromptPay calculators (FR-186/183)
├── application/billing-invoice-service.js      profile, preview, issue and immutable document reads (FR-186)
├── application/pos-cashier-service.js           atomic POS order/payment/Inventory composition (FR-183)
├── components/BillingWorkspace.jsx              owner config and preview/issue UI
├── components/PosWorkspace.jsx                  manual-price POS and pending-payment UI
├── components/phone/, components/tablet/        phone (FR-299) and tablet (FR-300) POS presentations
└── index.js                                    stable module exports
```

The POS screen lock (FR-301, ADR-127) is owned by the identity domain. POS
catalogue and checkout call identity to resolve, arm and settle the counter
Session; `/commerce/pos/lock` renders identity's settings component.

Runtime surfaces are `/commerce`, `/commerce/orders`, `/commerce/invoices`,
`/commerce/pos` and `/api/commerce/**`.

## Delivery state

FR-166 and FR-163 are implemented locally with both migrations written
(`20260907000000_commerce_orders_payments`) and the production SQL **not
applied** (an owner-instructed operator step, ADR-057). FR-186 and FR-183 are
implemented locally with migration `20260911010000_commerce_billing_pos` and
the production SQL **not applied**. Local document snapshots are not statutory
e-tax certification, and a local PromptPay payload is not evidence of bank
settlement. Not in this slice: the offer catalogue, slip OCR, store credit,
terminal registry, price catalogue, provider calls, or LINE intake of an order
from a chat.

## References

- [ADR-065](../../decisions/ADR-065-COMMERCE-LANE-ORDERS-AND-PAYMENTS-BOUNDARY.md)
- [FR-253 pricing rules and engine](features/FR-253-pricing-rules-and-engine.md)
- [FR-300 tablet POS](features/FR-300-tablet-pos.md)
- [FR-166 sales orders](features/FR-166-sales-orders.md)
- [FR-163 payments and revenue](features/FR-163-payments-and-revenue.md)
- [Owner-approved Billing/POS contract](../../change-requests/ZAI-PROPOSAL-COMMERCE-BILLING-POS-20260910.md)
- [Inventory ontology record](../inventory/ONTOLOGY.md) — the offer layer this lane still owes

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.0.0 | 2026-09-07 | active-foundation | Established the Commerce lane with sales orders, lines and payments; corrections from the legacy Orders & Payments shape recorded in ADR-065 | working-tree | Claude Fable 5.1 |
| 1.1.0b | 2026-09-11 | owner-approved beta | Added FR-186 durable billing documents and issuer/tax/PromptPay configuration plus FR-183 atomic manual-price POS composition; production migration/provider activation remains pending | working-tree | RWANG |
| 1.1.1b | 2026-09-11 | owner-approved beta | Published PR #318 claimed FR-182 for SCM, so the already-approved billing subject is recorded as FR-186 through the id-ledger abandonment path; POS remains FR-183 and behavior is unchanged | working-tree | RWANG |
| 1.2.0b | 2026-09-17 | owner-approved beta | FR-253 versioned rules, formula/variable console, shared pricing and ledger-backed sell-side Knowledge admission; no production activation | uncommitted | RWANG |
| 1.3.0b | 2026-12-24 | owner-instructed | POS cash is VERIFIED at checkout (ADR-126, amends FR-183 and FR-196 for POS cash only); no migration | uncommitted | Claude |
| 1.4.0b | 2026-12-25 | owner-approved beta | FR-300 tablet POS presentation, 768-1279px (ADR-125 D8); no API, schema or rule change | uncommitted | Claude |
