---
version: "0.1.0"
created_at: "2026-12-03T00:00:00+07:00,Claude Opus 5.5"
status: proposed
superseded_by: null
attributes:
  domain: procurement, inventory, commerce, finance (future)
  doc_type: change-request
  scope: "Close the inventory, procurement and costing gaps found when Zuri SCM was compared with ERPNext v15 during the 1stCraft ERP case study"
---

# CR-021 — ERP gaps found against ERPNext v15: UOM, valuation, landed cost, correction documents, Thai purchase tax

The source left the number blank. Under `docs/change-requests/README.md`, a CR number
is a filename, not a key; CR-021 was the next free one on `main` when this was filed.

| Field | Value |
|---|---|
| **Status** | Proposed. Nothing here is approved or declared as an FR. |
| Source | Read-only review of `services/scm/src` and the procurement and commerce charters, 27 Nov 2026; key claims re-checked against the working tree on 3 Dec 2026 (see §6) |
| Reference model | ERPNext v15. Rows marked **(source)** were verified against the `version-15` GitHub source during the case study. The other ERPNext statements are general knowledge and are marked **(verify)**. |
| Requested by | Product owner, after the 1stCraft case study (Taweeplaspack, plastic film manufacturer) |
| Write location | Authored outside the repository, in `F:\1stcraft-case-study\handoff\`, and filed here on 7 Dec 2026 as `docs/change-requests/CR-021-ERP-GAPS-FROM-ERPNEXT-REVIEW.md`. Line numbers were updated against `main` at filing; see §6. |

## 1. Why a CR

The procurement charter places supplier invoices, payables, landed cost, valuation and
COGS in a future Finance lane (`docs/domains/procurement/CHARTER.md`, rows "Purchase
returns, credit notes…" and "Landed cost, valuation, COGS"). Several items below are
therefore **missing by charter, not defects**. This CR does two things:

1. It lists the gaps in priority order, so that the Finance lane starts from a model
   that a Thai manufacturing customer would accept.
2. It names the three items that are **flaws in what already exists** and that need
   fixing before any Finance work: issue-side cost, landed cost allocated by quantity,
   and `Math.ceil` on cost blends.

The case study used a real scenario: rolls of film weighing 18 to 22 kg, sold by weight
to some customers and by roll to others; resin bought in 25 kg sacks and issued in kg;
inbound freight added to stock cost; 1% withholding tax on transport paid at payment
time. Zuri cannot run that scenario today.

## 2. Items

Priority: **P1** = fix in the existing code (wrong result today). **P2** = needed before
Zuri can sell to a manufacturer. **P3** = Finance lane scope.

### CR-A (P1) — Value stock issues, not only receipts

| | |
|---|---|
| Today | `costSatang` is stamped on RECEIPT movements (`post-goods-receipt.js`). ISSUE rows take cost from input and the POS checkout path sets none (`stock-ledger.js:81`). Reporting averages receipt rows (`inventory-costing.js`). There is no valuation method setting. |
| Reference | ERPNext Stock Ledger Entry holds incoming rate, valuation rate and stock value difference on every movement. Issues are valued at the current rate. Method is set per item with a global default: FIFO or Moving Average **(source)**. Under FIFO, batch items are valued per batch; batchwise valuation is turned off only for Moving Average with `do_not_use_batchwise_valuation` (`batch.py set_batchwise_valuation`) **(source)**. |
| Change | Add a valuation method (start with Moving Average; FIFO layers later). On every ISSUE, ADJUSTMENT and work-order consumption, write the rate and value difference computed from the ledger, inside the same transaction as the movement. |
| Acceptance | Receive 10 @ 100, receive 10 @ 120, issue 5: the issue row carries rate 110.00 and value 550.00, and stock value after equals sum of value differences. |
| Why it matters | Without issue-side cost there is no COGS, so job cost (case item R09) and gross margin cannot be reported. |

### CR-B (P1) — Round cost to precision, not up

| | |
|---|---|
| Today | Cost blends use `Math.ceil` (10 occurrences under `modules/inventory` and `kernel/inventory` on 3 Dec). **Filing note (7 Dec):** on `main` at filing there are 8 occurrences under those folders, and only one is a cost blend: `amortiseSatang` (`kernel/inventory/inventory-costing.js:77`), which every batch and landed-cost spread goes through. The others round quantities up. The finding still holds through that one function. See §6. |
| Reference | ERPNext rounds to currency precision **(verify)**. |
| Change | Round half-up to 1 satang per unit. Carry the residual to a rounding line so that the total of line values equals the document total. Keep the single, deliberate `ceil` in FX supplier cost only if the owner confirms it is a commercial rule. |
| Acceptance | Allocate 100.00 over 3 units: unit values 33.33, 33.33, 33.34; total 100.00. |

### CR-C (P1) — Landed cost as its own document, allocated by amount

| | |
|---|---|
| Today | `batchCostSatang` on a GRN is spread by quantity only (`procurement.js:268`, `amortiseSatang(batch, totalQty)` in `post-goods-receipt.js:69`), with `ceil` per unit. It cannot be added after the receipt. **Filing note (7 Dec):** a GRN can now carry typed `landedCosts` components instead of `batchCostSatang` (`procurement.js:251–287`, FR-175/FR-165). These are still spread by counted quantity (`procurement.js:323`) and still entered at receipt time, so the finding holds. See §6. |
| Reference | ERPNext Landed Cost Voucher: references one or more Purchase Receipts, holds charges from their own supplier invoices, allocates by quantity or amount, and can be posted after the receipt **(verify option names)**. Case answer (Task 4): freight 12,000 on resin 450,000 / 10,000 kg gives 46.20 THB/kg. |
| Change | New `LandedCost` document: links to GRN lines, charge lines (type, supplier, amount ex-VAT), allocation basis (amount default, quantity optional). Posting re-values the affected receipt rows and any issues made since. |
| Acceptance | The case numbers reproduce 46.20 THB/kg. A charge posted after an issue adjusts that issue's value. VAT on the charge never enters stock value. |

### CR-D (P2) — Purchase and sales UOM on document lines, with fractional quantity

| | |
|---|---|
| Today | One base unit per product. Pack conversion has integer factors and applies only on the movement API. PO and GRN `qty` are `z.number().int().positive()` (`procurement.js:106,244`), so 12.5 kg cannot be received. |
| Reference | ERPNext lines carry `uom`, `conversion_factor`, `stock_qty`. With "Allow to Edit Stock UOM Qty for Sales Documents", editing `stock_qty` makes the system set `conversion_factor = stock_qty / qty` (`transaction.js stock_qty`), and the server recomputes `stock_qty = qty × factor` rounded to precision (`selling_controller set_qty_as_per_stock_uom`) **(source)**. |
| Change | Add `uom`, `conversionFactor`, `stockQty` to PO, GRN and sales lines. Allow decimal quantities in a fixed-precision integer form (for example milli-units) so that money stays integer. Support catch-weight: sell 3 rolls whose batches weigh 19.6 + 21.2 + 18.7 kg and bill 59.5 kg. |
| Acceptance | Buy 2 sacks of 25 kg, stock 50 kg; issue 12.5 kg. Sell 3 rolls billed at 59.5 kg (case TC3b), with rounding tested first. |

### CR-E (P2) — Correction documents instead of anonymous ADJUSTMENT

| | |
|---|---|
| Today | A wrong receipt is corrected by an Inventory ADJUSTMENT (charter). Commerce documents are immutable, but there is no credit or debit note. |
| Reference | ERPNext submitted documents are immutable; correction is Cancel (reversal tied to the document), Amend, Purchase Return or Credit/Debit Note **(verify)**. Thai law: a tax credit note (ใบลดหนี้) may be issued only for the reasons in Revenue Code s.82/10 and follows s.86/10. A commercial discount note that is not a s.86/10 credit note does not reduce output VAT (rd.go.th/24192). |
| Change | (1) GRN cancel and purchase return that post reversal movements referencing the source GRN. (2) Sales credit note with a reason code limited to the s.82/10 list, linked to the original tax invoice. (3) A separate "commercial adjustment" type that is clearly marked as not changing VAT. |
| Acceptance | Every correction movement has a source-document reference; no unreferenced ADJUSTMENT is needed to undo a receipt. A credit note without an allowed reason is rejected. |

### CR-F (P2) — Stock per location

| | |
|---|---|
| Today | On-hand and the `INVENTORY_INSUFFICIENT_STOCK` check are per product; location is metadata (`stock-ledger.js:52–53` check, `:79` location fields). |
| Reference | ERPNext stock is per item per warehouse; consignment at a customer site is a separate warehouse **(verify)**. Case item R06 (stock held at the customer's site, invoiced on usage) relies on this. |
| Change | Make (product, location) the balance key; check availability per source location; add a customer-site location type. |
| Acceptance | Transfer 100 to a customer site; selling 10 from the main warehouse fails if main has 0, even though the product total is 100. |

### CR-G (P3, Finance lane) — Supplier invoice, payables, input VAT, withholding tax

| | |
|---|---|
| Today | Not modelled (charter). Output VAT exists (`billing.js calculateThaiVat`). No input VAT, no WHT. |
| Reference | ERPNext: Purchase Invoice with three-way match against PO and receipt; Payment Entry with a Deductions table **(verify)**. Thai rules from the case: WHT is deducted at **payment**, because the duty and the date on the 50 ทวิ certificate are the payment date. Domestic road transport is VAT-exempt (s.81(1)(ณ)) and takes 1% WHT. Case: 12,000 − 120 = 11,880 transferred. |
| Change | Supplier invoice linked to GRN lines (quantity and price match with tolerance), input VAT, payable balance, payment with WHT lines and a 50 ทวิ print, monthly ภ.ง.ด.3/53 and ภ.พ.30 extracts. |
| Acceptance | The Task 4 case reproduces: stock 462,000; input VAT 31,500; WHT payable 120; cash out 493,380. |

### CR-H (P3, Finance lane) — Received-not-billed and GL, or a clear boundary with FlowAccount

| | |
|---|---|
| Today | No GL. The integration plan is a read-only pull from FlowAccount. |
| Reference | ERPNext Purchase Receipt posts Dr Stock, Cr Stock Received But Not Billed; the invoice clears it **(source, case Task 4 table)**. |
| Change | Decide one of two: (a) build a minimal GL for stock and payables, or (b) keep FlowAccount as the ledger and push GRN, landed cost and issue values to it. Either way, a "received not billed" report must exist. |
| Acceptance | After a GRN without an invoice, the received-not-billed report shows the GRN value; it returns to zero once the invoice is posted. |

## 3. What Zuri already does at or above ERPNext — keep these

- Append-only stock ledger enforced by database triggers, not only by application code.
- Atomic goods receipt with a compare-and-swap PO update, so two concurrent receipts cannot both pass the outstanding check.
- Integer satang money, with locked FX rate and BigInt maths.
- Segregation of duties on receipt (receiver ≠ PO author unless attested and audited).
- FEFO allocation, shelf-life issue block and serial-count checks.

Any change above must keep these properties. In particular, CR-A, CR-C and CR-E must
write their rows inside the same ledger fence and transaction as today's movements.

## 4. Suggested order

1. CR-B, then CR-A (small, and every later item depends on correct issue cost).
2. CR-C and CR-D (the two that block a manufacturing customer).
3. CR-E and CR-F.
4. Decide CR-H (a) or (b) before starting CR-G.

## 5. How to land it

Per `docs/change-requests/README.md`: nothing here is a requirement until each part is
declared as an FR in `docs/PRD-SDD-v1.0.md` (or a FEAT row), pinned with
`npm run docs:ids -- --write`, built inside a chartered lane, and annotated for
`npm run govern`. CR-G and CR-H need the Finance lane chartered first.

## 6. Evidence check on 3 Dec 2026

Re-checked in `F:\zuri.ai\services\scm\src` (read-only):

| Claim | Result |
|---|---|
| PO and GRN qty are integers | `procurement.js:85` and `:223` — `z.number().int().positive()`. **7 Dec:** holds; now `:106` (`zPurchaseOrderLine`) and `:244` (`zReceiptLine`) |
| Landed charge field on GRN | `procurement.js:236` — `batchCostSatang`. **7 Dec:** holds; now `:268`. New since: an optional `landedCosts` array of typed components (`:251–287`, FR-175/FR-165), mutually exclusive with `batchCostSatang`. Both are spread by counted quantity (`post-goods-receipt.js:69`, `procurement.js:323`) and entered only at receipt time, so CR-C still stands |
| Cost rounding up | 10 `Math.ceil` occurrences under `modules/inventory` and `kernel/inventory` (not each one reviewed). **7 Dec: the count no longer holds.** There are now 8 under those folders (9 in `services/scm/src`). Only `inventory-costing.js:77` (`amortiseSatang`, documented as rounding up on purpose) rounds a cost. `inventory-costing.js:370` rounds a quantity inside a cost sum. The rest (`inventory-wip.js:116,220`, `inventory.js:514`, `atp.js:84`, `de-kitting.js:82`, `kitting.js:59`, and `kernel/commerce/pricing-engine.js:111` for cartons) round quantities, not cost. CR-B still applies to `amortiseSatang`. The "10 cost blends" wording overstates its reach. `supplierCostSatang` (`procurement.js:220`) uses BigInt maths, not `Math.ceil`, so whether it rounds up was not checked at filing |
| Issue-side cost | `stock-ledger.js:78` — `costSatang: data.costSatang ?? null` (taken from input). **7 Dec:** holds; now `:81`. `transfers.js:46` does the same. No valuation-method setting was found by grep |
| Stock per product, not per location | **7 Dec (added at filing):** `stock-ledger.js:52–53`, `repo.onHandOf(sql, product.id)` then `INVENTORY_INSUFFICIENT_STOCK`. Location ids are carried on the row (`:79`) but not in the balance check |
| Charter boundary | Procurement charter rows for returns, credit notes, invoices, payables, landed cost, valuation, COGS — confirmed |
| WHT, credit note, journal | No implementation. The only grep hit is `infrastructure/sqlite-store.js:29`, the SQLite `journal_mode = WAL` pragma, which is unrelated. **7 Dec:** unchanged |

Re-checked again on 7 Dec 2026 at filing, against `main` at `72b694b9`, in the filing worktree. The 3 Dec check
read the primary checkout, which may have been at an older commit. The **7 Dec** notes above record every difference.
No claim was dropped.

Not checked: `contracts/v1/scm-api.v1.json`, and anything outside `services/scm/src`.
"Absent" means "not found by grep", not proven absent.
