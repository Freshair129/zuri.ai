---
domain_id: DOM-INVENTORY
domain: inventory
modules:
  - inventory
owns_models:
  - InventoryCategory
  - ProductFamily
  - Factory
  - ProductMaster
  - Product
  - ProductBundle
  - ProductBundleItem
  - ProductRecipe
  - ProductRecipeLine
  - ProductLot
  - SerialUnit
  - StockMovement
  - WarehouseLocation
  - CustomizationWorkOrder
  - KittingWorkOrder
  - StockReservation
  - InventoryStocktake
  - InventoryLedgerFence
  - LineStockDisclosurePolicy
  - ProductIdentifier
  - ProductUnitConversion
  - InventoryCatalogIntake
owns_routes:
  - src/app/(pm)/inventory/**
  - src/app/(pm)/warehouse/**
  - src/app/api/inventory/**
  - src/app/api/internal/scm/**
owns_code:
  - src/modules/inventory/**
technical_owner: TD-INVENTORY
status: active-foundation
version: "1.9.0"
created_at: "2026-09-06T21:00:00+07:00"
updated_at: "2026-12-25T12:00:00+07:00"
---

<!-- owns_routes are longest-prefix globs (ADR-025). The two claims reserve the
     `/inventory` page tree and the `/api/inventory/**` handlers away from
     project-manager's `src/app/(pm)/**` + `src/app/api/**` catch-all. The
     generators read each list as an unbroken run of `  - value` lines, so
     annotations stay outside the frontmatter. -->

# Inventory domain charter (คลังสินค้า)

> For LLM readers: [llms.txt](../../../llms.txt) is the repository index, and
> The optional one-file corpus can be built locally with `npm run docs:llms`;
> its `llms-full.txt` output is generated and not committed.

## Mission

Inventory is the Business-scoped authority for **what the Business sells or
uses as goods, and how many of them it holds**: the catalogue identity of a
product from its category down to one serial-numbered unit, and the ledger
every stock movement is written to. It answers, for every Business,

1. What is this product — its category, family, master, variant (SKU), the
   factory it came from, and which bundles pack it?
2. Is this a counted good (นับสต๊อก), an uncounted good (ไม่นับสต๊อก) or a service (บริการ)
   — declared once at the master since ADR-083, so a service is never a variant of a good?
5. Is this SKU the same physical thing as one we already have — by its variant, by its
   barcode or a partner's code — and if it is, how do the two become one without losing
   a ledger row?
3. For a counted product: how many are on hand right now, is that below its
   safety stock, and which lot or serial unit is each one?
4. What happened to the stock, when, by whom, and against which reference?

Stable identities:

```text
Product domain:   DOM-INVENTORY
Technical owner:  TD-INVENTORY
Route key:        inventory
Display label:    Inventory (คลังสินค้า), under the SCM slot since FR-167.
                  It read "Warehouse" while it sat in the domain bar beside a
                  Project's own Inventory tab (FR-077); under SCM the two are
                  never on screen together, and Warehouse is the reserved
                  sibling for bins and stocktake — locations and transfers
                  themselves landed here with ADR-074 D1
```

## The eight ids the owner asked for, and where each lives

| Owner's id | Model | Human identity | Notes |
|---|---|---|---|
| `category_id` | `InventoryCategory` | `code` unique per Tenant; optional `slug` unique per Business | Thai and English names; the ontology's `vibe`, `target_recipient`, `guardrail` are plain attributes |
| `product_family` | `ProductFamily` | `code` unique per Tenant | groups product masters across categories |
| `factory_id` | `Factory` | `code` unique per Tenant | referenced by a product master (default maker) and by a lot (actual maker of that batch) |
| `product_master` | `ProductMaster` | `code` unique per Tenant | in exactly one category; optional family and factory; `baseCost`, `specs` |
| `product_id` | `Product` (SKU) | `code` unique per Tenant | the variant of a master (`color`, `material`, and since FR-202 `variant` on the master's declared axes with a `variantKey` unique per master); carries `stockPolicy` (inherited from the master's `nature` since FR-201) and `trackingMode` |
| `bundle_id` | `ProductBundle` + `ProductBundleItem` | `code` unique per Tenant | a pack of SKUs with quantities; availability is derived from the ledger |
| `lot_id` | `ProductLot` | `code` unique per product | a manufacturing batch with optional factory, dates and `receivedQty` |
| `serial_id` | `SerialUnit` | `serialNo` unique per product | one physical unit with its custody status |
| `recipe_id` (FR-156) | `ProductRecipe` + `ProductRecipeLine` | `code` unique per Tenant; one recipe per (output SKU, `batchSize`) | the bill of materials at a batch size — "for 10 seats" and "for 20 seats" are two rows, as a gift box has a BOM at 10 / 50 / 100 / 500 sets; lines are component SKUs with `qty` per batch, `fixed` lines do not scale |

Every one of those is an **attribute** (BR-002): the primary key is always the
internal UUID, and no external or human code is ever a foreign key.

## The three natures: counted, uncounted, service

A `Product` is created with a `stockPolicy` that never changes afterwards. The
three differ in **accounting**, not only in how the ledger treats them (FR-168):

- **TRACKED** (นับสต๊อก): every movement is a `StockMovement` row and on-hand is
  the sum of them — recomputed on every read, never stored on the product. A
  `trackingMode` says how units are identified: `NONE` (an anonymous
  quantity), `LOT` (a receipt must name or create its lot) or `SERIAL` (every
  movement names one serial per unit; a unit exists from its receipt and is
  `ISSUED` by its issue).
- **UNTRACKED** (ไม่นับสต๊อก): still a good — it can be bought, received and
  consumed — but the Business has chosen not to carry a perpetual count of it
  (consumables, made-to-order, print-on-demand). It has no ledger: refused by
  code (`INVENTORY_PRODUCT_UNTRACKED`), a summary prints `null` for its on-hand
  (never a zero that reads as "measured and empty"), and it never limits a
  bundle's availability. The decision is reversible in principle: the Business
  could decide to start counting it.
- **SERVICE** (บริการ): not a good at all, so nothing about stock applies and
  nothing ever could. It carries no `trackingMode` but `NONE`, the ledger
  refuses it by its own code (`INVENTORY_PRODUCT_IS_A_SERVICE`, distinct from
  the uncounted refusal precisely because this one can never be reversed), and
  a goods receipt naming it is refused (`PROCUREMENT_RECEIPT_LINE_IS_A_SERVICE`)
  — a service is performed, not delivered to a warehouse. It may still sit on a
  purchase order and be paid for there, which is what gives freight or
  installation a catalogue identity instead of leaving it as free text.

  Until FR-168 a service was recorded as UNTRACKED. That conflated "we do not
  count this good" with "this is not a good", which is a distinction an
  accountant makes and the catalogue could not.

**The nature is declared at the master, once (FR-201, ADR-083 D1, BR-038).**
`ProductMaster.nature` is GOOD or SERVICE, fixed at creation, and every SKU
inherits it: a SERVICE master's SKUs are SERVICE (a request for anything else is
`INVENTORY_NATURE_MISMATCH`), a GOOD master's SKUs are TRACKED or UNTRACKED
(defaulting to `defaultStockPolicy`) and never SERVICE. Until ADR-083 the nature
lived only on the SKU, and the repository's own fixtures filed an engraving
service as a colour-variant of a tumbler. A service SKU is stored with
`safetyStock` 0, `trackingMode` NONE and no replenishment parameters, and the
stock summary counts `services` apart from `untracked`. The migration backfills
existing masters from their SKUs (all-SERVICE becomes SERVICE); a service left
under a GOOD master keeps working and is reported by the hygiene report.

## SKU governance — one physical thing, one SKU (ADR-083)

The catalogue's identity guard used to be `code` alone, which is no guard against
the ways an item master actually bloats: the same variant entered twice, a case of
twelve beside the single, a barcode typed as a code on one row and a name on
another, an intake that does not know the SKU exists. Since ADR-083:

- **Variant identity (FR-202, BR-039).** A master declares `variantAxes`
  (`["color","size"]`); a SKU carries `variant` (one value per axis, the legacy
  `color` / `material` columns standing in for a same-named axis) and the
  service derives `variantKey` — the normalized `axis=value|axis=value`
  fingerprint — unique per master by index, archived or not
  (`INVENTORY_PRODUCT_VARIANT_EXISTS` names the row that already is that variant;
  REACTIVATE is the answer when it is archived). A master without axes has no
  key and gets the exact-match **lookalike guard** instead:
  `INVENTORY_PRODUCT_LOOKALIKE` unless the caller passes `allowLookalike`, which
  the audit row records.
- **Identifiers (FR-203, BR-002).** `ProductIdentifier` holds a GTIN (check
  digit validated; EAN-13 and UPC-A are GTIN-13 / GTIN-12, not kinds of their
  own), a BARCODE, a SUPPLIER_CODE, a MANUFACTURER_PART or a LEGACY_CODE —
  unique per Tenant per kind, the two scannable kinds sharing one value space,
  never a key and never an `ExternalRef`. `resolveProduct` answers "which SKU is
  this" from the code, the FlowAccount code or any active identifier, follows a
  merge to the survivor, and is the call an intake makes before it creates.
- **Unit conversions (FR-204, BR-037).** `ProductUnitConversion` makes a pack
  size an integer factor on the SKU; the ledger counts base units only, and a
  movement that names a unit is converted before `appendMovement` sees it.
- **Lifecycle and merge (FR-205, BR-040).** `Product.status` is ACTIVE,
  PHASE_OUT (receipts refused, sell-down continues) or ARCHIVED (refused while
  stock or a live reservation remains). MERGE moves a duplicate's stock to the
  survivor through the ledger, re-points its identifiers, unit conversions,
  bundle items and recipe lines, and leaves it ARCHIVED with
  `mergedIntoProductId` set. Nothing is deleted.
- **Catalogue intake (FR-208..FR-210, ADR-084, BR-041).** JSON, a Business-specific
  Excel workbook and a LINE `#sku` command all convert into one
  `InventoryCatalogIntake` envelope. The planner resolves each item by its active
  identifiers and SKU code (following merges) **before** it plans a create; a match
  only adds the identifiers and conversions the SKU lacks and never overwrites; a
  create passes every guard above against the catalogue and the rest of the batch.
  A preview is persisted with its plan hash, and a commit re-plans in one
  transaction and applies exactly that plan through this lane's own writers — or
  nothing. The LINE command itself is an agent-lane adapter over these exports
  (BR-042); this lane owns the parser, the formatters and the pipeline.
- **Hygiene report and replenishment (FR-206, FR-207).** `hygieneReport` is a
  pure function over the catalogue and the ledger — lookalikes, nature
  mismatches, undeclared axes, dormant SKUs, missing identifiers, services with
  stock fields, phased-out stock — shown on the `/inventory/hygiene` tab beside
  the merge desk. `reorderPoint` / `reorderQty` / `leadTimeDays` yield a
  replenishment suggestion that the Procurement lane may act on; Inventory never
  writes a purchase order.

## Owned records

- `InventoryCategory`, `ProductFamily`, `Factory`, `ProductMaster`, `Product`,
  `ProductBundle`, `ProductBundleItem` — catalogue identity (FR-154).
- `ProductLot`, `SerialUnit`, `StockMovement` — the stock ledger (FR-155),
  consumed FEFO for lot-tracked SKUs when an issue names no lot.
- `ProductRecipe`, `ProductRecipeLine` — the bill of materials at a batch size
  (FR-156): explosion, shortages against the ledger, and the atomic build that
  issues components and receives the output. Since ADR-074 a recipe also
  declares the loss it expects (`scrapAllowanceFactor`, BR-029).
- `WarehouseLocation` — where stock is (FR-174), typed by one of nine
  supply-chain buckets, with `isVirtual` for the places the Business does not
  hold. `StockMovement` gained `sourceLocationId` / `targetLocationId`, and a
  transfer is one movement pair in one transaction (BR-026). It takes only what
  the source location's own ledger sum holds (units, serials and lots), so a
  transfer cannot move a location below zero. The same bound applies to a manual
  issue, de-kitting and work-order consumption that name a source; an issue that
  names none is bounded Business-wide. A POS sale takes
  from its location first and then from unlocated stock (goods receipts name no
  location yet), one row for each, and is refused when the location's balance plus any
  positive unlocated stock is short. A negative unlocated balance does not reduce what a
  location holds; the Business-wide on-hand of the SKU and of each lot still bounds the sale. A work order naming one location is released only if that location holds the
  stock it will consume. A work order returns only what its own ledger rows still show at the work
  location, and a `BLOCKED_SHORTAGE` run takes no second completion.
- `CustomizationWorkOrder`, `KittingWorkOrder` — work in progress (FR-176,
  FR-177): what a run intends and how far it has got. They hold **no quantity
  the ledger also holds** — on-hand anywhere is still the sum of movements —
  and they write stock only through this lane's own `appendMovement`.
- `StockReservation` — what is already promised (FR-180): a soft, expiring
  `QUOTE` hold or a committed `ORDER` one. It never writes the ledger, because
  a promise is not a physical fact, and it is never deleted (BR-031).
- `InventoryStocktake` and `InventoryLedgerFence` — the durable physical-count
  preview/idempotency record and the Business-scoped lock-only revision that
  serializes every write-side ledger read (FR-184). A stocktake adjusts through
  `appendMovement`; it is never a second stock ledger.
- `ProductIdentifier`, `ProductUnitConversion` — a SKU's barcodes and partner
  codes, and its pack sizes as integer factors (FR-203, FR-204). Attributes of
  one SKU, re-pointed by a merge, never keys.
- `InventoryCatalogIntake` — one catalogue intake preview and its result
  (FR-208): the normalized envelope, the plan and its hash, the status. It holds
  no catalogue data of its own; the SKUs it creates are written by the writers
  above and named only inside its JSON.

## Explicitly not owned

| Concept | Authority | Inventory behavior |
|---|---|---|
| Catalogue *offers*, gift tiers, recipient segments, price tiers, corporate clients and their orders (`CatalogOffer`, `GiftTier`, `RecipientSegment`, `CorporateClient`, `ORDERED` in the owner's ontology) | future Commerce lane | Inventory holds the goods an offer is made of; the offer, its price and who bought it are Commerce's. See [ONTOLOGY.md](ONTOLOGY.md) |
| Purchase orders, goods receipts, suppliers | Procurement (`docs/domains/procurement/CHARTER.md`, FR-164 / FR-165) | a goods receipt posts RECEIPT rows through this lane's exported `appendMovement` with `PO:<code>/GRN:<code>` as the reference; the PO and supplier stay Procurement's, and Procurement's role never widens this lane's write authority |
| Physical company assets (equipment the Business owns and depreciates) | Asset Management | a different question — "what do we own" versus "what do we hold to sell or use up" |
| COGS, journal posting, the books | future Finance | **inventory valuation** is owned here since ADR-074 D3: `StockMovement.costSatang` is the landed unit cost of a movement, integer satang, computed by `domain/inventory-costing.js`. It is a valuation of what we hold, not a book entry; `ProductMaster.baseCost` remains a catalogue attribute and is neither. The valuation rule and its scope are stated once, in [Valuation](#valuation--one-rule-one-scope-fr-175-adr-074-d3) |
| Warehouse bins and stocktake campaigns | not built; each needs its own requirement | **locations, and the Warehouse console at `/warehouse`, are owned here** (ADR-074 D1, ADR-129): the console is a place-first view over this lane's ledger under the `warehouse` grant, not a second module |
| FlowAccount catalogue and stock synchronisation | future Integration lane | this lane records FlowAccount's item code for a tradeable set on `Product.flowAccountSku`, unique per Tenant and never a key (BR-002/BR-032), and refuses a kitting run whose output has none; pushing anything to FlowAccount is not this lane's |
| The graph projection (Neo4j-style nodes and edges) | Knowledge / GKS | the relational rows are the source; a projection reads them |

## Scope and authorization

Every owned row carries `tenantId` and `businessId`, derived on the server from
the trusted viewer and the selected visible Business (`businessId` in a request
is a selector the service validates, never the scope). Reading needs Business
visibility plus the `inventory` domain (FR-061). Every write needs Business
OWNER or the `INVENTORY_MANAGER` role binding (permission
`inventory.catalog.write`, FR-076 pattern). Every refusal is the FR-072
`404 Business not found`.

## Aggregate invariants

- Internal keys are UUIDs; codes, serials, lot numbers and references are never keys.
- A code is unique inside one Tenant and is never recycled; archiving keeps the row.
- `stockPolicy` and `trackingMode` are fixed at creation, because the meaning of
  every ledger row depends on them.
- A `StockMovement` is appended, never edited or deleted. RECEIPT adds, ISSUE
  removes, ADJUSTMENT corrects with its own sign. An ISSUE that would take
  on-hand below zero is refused.
- A SERIAL product writes one ledger row per unit, so a unit's history is its own rows.
- `ProductLot` has one writer: this lane. Another lane that needs a lot changed
  calls an exported contract; Procurement sets a lot's first expiry through
  `setLotExpiryIfUnset`, which compare-and-swaps `version`, bumps it and audits
  `PRODUCT_LOT_EXPIRY_SET` (`409 PRODUCT_LOT_VERSION_CONFLICT` for a stale writer).
- The movement reason `GOODS_RECEIPT` is reserved to Procurement's receipt
  writer, which derives the unit cost from recorded inputs (FR-165). The public
  `recordMovement` refuses it (`422 INVENTORY_RECEIPT_REASON_RESERVED`). A direct
  Inventory RECEIPT with another reason keeps its own cost policy, unchanged here.
- Every write is one transaction that bumps `version` where the row has one and
  appends one `AuditEvent` (SCREAMING_SNAKE entity types: `PRODUCT`,
  `STOCK_MOVEMENT`, `SERIAL_UNIT`, …).
- On-hand, below-safety-stock and bundle availability are pure calculators in
  `domain/inventory.js`; no page shows a number a service would disagree with.

## Valuation — one rule, one scope (FR-175, ADR-074 D3)

This section is the single statement of how a unit of stock is valued. Code
comments, feature notes and other documents point here instead of restating it.

**The rule.** The unit cost zuri-ai shows on a product page, carries into a
work order's output and prices a quote from is one number per product: the
**moving weighted average of the stock on hand**, in integer satang. It is
recomputed from the ledger on every read by one pure function,
`movingAverageValuation` in `domain/inventory-costing.js`. Nothing stores it,
and no column holds a running average.

Every caller replays the same columns, named once by
`INVENTORY_VALUATION_MOVEMENT_SELECT` in
`application/inventory-valuation-service.js`. The work orders and the agent's
quote tool read through that module's `readInventoryValuation`. The product
page and the pricing catalogue load the rows themselves with the same select,
because they also need the rows — for the cost history and for the evidence
hash — and pass them to the same function.

**The scope is the product, Business-wide — not the location.** A `Product`
belongs to one Business, so "per product" and "per product and Business" are the
same thing. Valuation is deliberately not kept per location, for three reasons
the decision record gives: ADR-074 D3 refuses any scheme in which one physical
unit has two costs depending on who asks; D2 makes a transfer a change of place
only, a pair of rows that sums to zero; and location is nullable on a movement,
so a located figure could never account for the whole position. A transfer pair
is therefore removed from the replay before anything is priced, whatever cost
its rows carry.

**How the replay works.** Movements are replayed in ledger order: `occurredAt`,
then `createdAt`. Movements that share both timestamps — the lines of one goods
receipt, written in one transaction — are a single step: their costed receipts
blend together with one rounding, then their uncosted inflows enter, then their
outflows leave. The result therefore never depends on row order or on a row's
`id`.

| Movement | Effect on quantity | Effect on the average |
|---|---|---|
| Receipt with a cost | adds | blends in: `ceil((onHand × average + qty × cost) / (onHand + qty))`, exact integer arithmetic, rounded up as BR-027 rounds every shared cost |
| Receipt with a cost onto an empty position | adds | becomes the receipt's cost; the position restarts |
| Issue, or adjustment down | removes at the current average | none |
| Transfer (issue at the source, receipt at the target) | none for the product | none |
| Adjustment up with no cost (a count correction) | adds at the current average | none |
| Receipt with **no** cost | adds, carried at the current average | none — and the figure is reported **partial** |

The average moves only when a costed inflow lands. When the last unit leaves,
the position keeps the average those units left at, so a work order that has
just issued its final raw unit can still cost its output; the next costed
receipt replaces that figure outright.

**A receipt without a cost is never counted as free.** Its units enter the
quantity and are carried at the running average (unknown stays unknown: a
product that has never had a costed receipt reports `null`, not 0.00). The
valuation is then flagged `partial`, with the number of uncosted units, from
that receipt until the position empties and a costed receipt restarts it.

**Two conditions a later receipt cannot clear.** A ledger row that cannot be
interpreted is skipped and reported (`INVALID_ROW`). A balance that goes below
zero at any point of the replay is reported (`NEGATIVE_BALANCE`): the ledger
accepts a movement dated in the past or the future, so its rows can describe
stock leaving before it arrived, and the cost of such a position cannot be
proven. Either keeps the figure partial for the rest of the replay. The ledger
writer does not yet refuse such a movement; the
[FR-175 note](features/FR-175-moving-average-valuation.md) lists that gap.

**Who accepts a partial figure.** The product page shows it with a warning. The
kitting, customization and de-kitting work orders use it, as they used an
incomplete figure before. The pricing catalogue and the agent's quote tool
refuse it (`PRICING_CATALOG_COMPLETE_LEDGER_COST_REQUIRED`,
`INVENTORY_COST_UNKNOWN`): a published price must rest on complete cost
evidence.

**What is not the valuation.** `allTimeReceiptAverageSatang` — the average
price paid across every receipt ever — is a purchasing statistic. It is shown
under its own name and nothing may price, cost a work order or value stock from
it. `ProductMaster.baseCost` is a catalogue attribute. Neither COGS nor a
journal entry is produced here; those remain Finance's.

## Source layout

```text
src/modules/inventory/
├── domain/inventory.js                      vocabularies, Zod contracts, pure calculators
├── domain/inventory-costing.js              landed cost in satang, the moving-average valuation replay, the FlowAccount set pattern (FR-175, FR-177)
├── application/inventory-valuation-service.js the one movement select every cost projection replays, and the reader the work orders and agent tool call (FR-175)
├── domain/inventory-wip.js                  scrap allowance, dedication guard, shelf life, ATP (FR-176..FR-180)
├── domain/warehouse-location.js             location contract, transfer rules, located on-hand (FR-174)
├── application/inventory-authority.js       the view / manage ladder, FR-072 refusals
├── application/inventory-catalog-service.js the only writer of catalogue rows (FR-154)
├── application/inventory-stock-service.js   the only writer of the ledger (FR-155), FEFO, appendMovement
├── application/inventory-recipe-service.js  the only writer of recipes; explode and build (FR-156)
├── application/warehouse-location-service.js the only writer of locations; located stock read (FR-174)
├── application/location-transfer-service.js  the atomic transfer pair (FR-174)
├── application/customization-work-order-service.js  branded WIP, irreversible on completion (FR-176)
├── application/kitting-work-order-service.js assembly from a frozen BOM (FR-177)
├── application/de-kitting-service.js         controlled disassembly (FR-178)
├── application/inventory-shelf-life-service.js  the ageing audit and the maintenance that resets it (FR-179)
├── application/inventory-atp-service.js      reservations and Available-to-Promise (FR-180)
├── application/inventory-stocktake-service.js physical count preview/commit (FR-184)
├── domain/inventory-governance.js            nature, variant key, lookalike, GTIN, unit conversion, lifecycle and merge rules, hygiene report, replenishment (FR-201..FR-207)
├── application/inventory-identity-service.js identifiers, unit conversions, resolve-before-create (FR-203, FR-204)
├── application/inventory-hygiene-service.js  the hygiene report and the replenishment suggestion, read-only (FR-206, FR-207)
├── ui/sku-console.js                         pure console helpers: identifier input problems, units offered, base-quantity preview, Thai refusal text (FR-203, FR-204)
├── domain/catalog-intake.js                  intake envelope, the pure resolve-before-create planner, payload and plan hashes (FR-208)
├── application/catalog-intake-service.js     preview / commit / cancel / read — the one intake pipeline (FR-208)
├── import/catalog-workbook.js                Excel template and reader, never judging a cell (FR-209)
├── import/catalog-line-command.js            the LINE `#sku` parser and reply formatters (FR-210)
└── index.js                                 stable module exports
```

Runtime surfaces are `/inventory` and `/api/inventory/**`. The domain must not
import a page or route to reach another domain's private repository;
cross-domain work uses an explicit contract or read projection.

## Delivery state

FR-154, FR-155 and FR-156 are implemented locally with both migrations
(`20260906230000_inventory_domain`, `20260906233000_inventory_recipe`) written
and the production SQL **not applied** (an owner-instructed operator step,
ADR-057).

FR-174…FR-181 (FEAT-025, ADR-074) are implemented locally: locations and the
located ledger, landed cost in satang, the customization and kitting work
orders, de-kitting, the shelf-life storage guard, ATP with two-tier
reservations, and the six agent tools. Migration
`20260910120000_smartgift_scm_wip` is written and **not applied**.

Surfaces: the API family above and the `/inventory` console dashboard. FR-184
adds the bounded stocktake preview/commit to that existing surface; it does not
create a `/warehouse` console. Not in this slice: bins, campaign scheduling,
numeric SERIAL counts, Excel/LINE intake converters for stock, FlowAccount
catalogue/stock synchronisation, or the graph projection of the ontology.

FR-201…FR-207 (FEAT-031, ADR-083) are implemented locally: the nature at the
master, variant identity and the lookalike guard, identifiers with
`resolve`, unit conversions, the SKU lifecycle with MERGE, the hygiene report
and replenishment. Migration `20260913120000_inventory_sku_governance` was
**applied on production on 2026-09-13** (owner-instructed, ADR-057) and main
52c9881e is deployed. The `/inventory/hygiene` tab is the
sixth Inventory tab. Since 2026-09-13 identifiers and unit conversions also have a
console: the SKU detail page `/inventory/products/[productId]` (reached from a
SKU code on the dashboard or from the dashboard's code lookup), and the
movement form's unit select with its base-quantity preview. Not in this slice:
category hierarchy and automatic merge (the report proposes, a person disposes).

FR-208…FR-210 (FEAT-032, ADR-084) are implemented locally: the catalogue intake
envelope and planner, the Excel template, reader and Import tab (the seventh
Inventory tab), and the LINE `#sku` command on the server-owned worker.
Migration `20260913200000_inventory_catalog_intake` was **applied on production on
2026-09-13** (owner-instructed, ADR-057) and main ada5188b is deployed. Not in this slice: stock (quantity) intake, Google Sheets, a
file or image sent over LINE, and updating an existing SKU's descriptive fields
from an import.

## References

- [ONTOLOGY.md](ONTOLOGY.md) — the owner's node/edge ontology and how each concept maps here
- [FR-154 catalogue identity](features/FR-154-inventory-catalogue-identity.md)
- [FR-155 stock ledger](features/FR-155-inventory-stock-ledger.md)
- [FR-175 moving-average valuation](features/FR-175-moving-average-valuation.md) — what each cost figure showed before and shows now
- [FR-184 stocktake](features/FR-184-inventory-stocktake.md)
- [FR-201 nature at the master](features/FR-201-nature-at-the-master.md)
- [FR-202 variant identity](features/FR-202-variant-identity.md)
- [FR-205 SKU lifecycle and merge](features/FR-205-sku-lifecycle-and-merge.md)
- [ADR-083](../../decisions/ADR-083-SKU-GOVERNANCE-NATURE-AT-THE-MASTER-VARIANT-IDENTITY-AND-CATALOGUE-HYGIENE.md) — SKU governance: the review, the decisions and the ERP mapping
- [ADR-084](../../decisions/ADR-084-CATALOGUE-INTAKE-RESOLVES-BEFORE-IT-CREATES.md) — catalogue intake: one envelope, resolve before create, the LINE command
- [FR-210 LINE #sku command](features/FR-210-line-sku-command.md)
- [ADR-025](../../decisions/ADR-025-DOMAIN-DRIVEN-DOCS-ARCHITECTURE.md) — the domain spine this charter lives in

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.9.0 | 2026-12-25 | active-foundation | Claims the Warehouse console route `/warehouse` (FR-307, ADR-129): a place-first view over the existing location, stock and transfer APIs. No model or API change | working-tree | Claude Sonnet 5.6 |
| 1.8.0 | 2026-11-13 | active-foundation | Review findings C8/C14: exports the version-checked `setLotExpiryIfUnset` contract so Procurement no longer writes `ProductLot`, and reserves the movement reason `GOODS_RECEIPT` to the receipt writer whose cost is derived from recorded inputs. Valuation semantics unchanged | working-tree | Claude Sonnet 5.5 |
| 1.7.0 | 2026-11-12 | active-foundation | States the valuation rule and its scope in one place: the moving weighted average of the stock on hand, per product and Business-wide, replayed from the ledger (FR-175, ADR-074 D3). Every cost projection now follows it; the all-time receipt average is kept only as a separately named purchasing statistic. No model, migration or ownership change | working-tree | Claude Fable 5.2 (lead), Codex gpt-6-luna (implementation) |
| 1.6.0 | 2026-10-23 | active-foundation | Registers FR-291 scoped customer stock disclosure policy and projection, default-OFF owner authorization and non-portable recovery boundary; Commerce and Knowledge retain price and publication authority | working-tree | Codex |
| 1.5.0 | 2026-09-13 | active-foundation | Claimed `InventoryCatalogIntake` (FR-208) and recorded ADR-084: one catalogue intake envelope for JSON, Excel and LINE, a planner that resolves before it creates and never overwrites, a persisted preview whose plan hash an all-or-nothing commit must match, the Excel template/reader and Import tab (FR-209), and the parser and formatters behind the agent lane's `#sku` LINE command (FR-210). The catalogue writers now accept a transaction client | working-tree | Claude Opus 5 |
| 1.4.0 | 2026-09-13 | active-foundation | Claimed `ProductIdentifier` and `ProductUnitConversion` (FR-203, FR-204) and recorded ADR-083's SKU governance: the nature declared at the master and inherited (FR-201), variant identity with a unique key per master and the lookalike guard (FR-202), the SKU lifecycle with PHASE_OUT / REACTIVATE / MERGE and the guarded ARCHIVE (FR-205), the read-only hygiene report on the new `/inventory/hygiene` tab (FR-206) and replenishment parameters (FR-207). Every ledger rule still reads the SKU; nothing existing changes meaning | working-tree | Claude Fable 5.1 |
| 1.3.0 | 2026-09-11 | owner-approved | Added FR-184's durable NONE/LOT stocktake aggregate and lock-only ledger fence to Inventory; the existing `/inventory` surface remains the only UI and SERIAL observation, bins, campaigns and production migration remain out of scope | working-tree | RWANG |
| 1.2.0 | 2026-09-10 | active-foundation | Claimed `WarehouseLocation`, `CustomizationWorkOrder`, `KittingWorkOrder` and `StockReservation` (FR-174..FR-181, ADR-074): the located ledger with its atomic transfer, landed cost in satang, the two WIP work orders and the irreversible customer dedication, de-kitting, the shelf-life storage guard, Available-to-Promise with two-tier reservations, and the FlowAccount set code recorded as a per-Tenant `Product.flowAccountSku` attribute rather than a second `code` or an installation-unique `ExternalRef`. Inventory valuation moves in from "future Finance"; the `warehouse` bar slot stays reserved for bins and stocktake | working-tree | Claude Opus 5 |
| 1.1.0 | 2026-09-06 | active-foundation | Claimed `ProductRecipe` and `ProductRecipeLine` (FR-156 — the legacy Culinary recipes relabelled as a bill of materials at a batch size), recorded FEFO consumption on the ledger, and the `Warehouse` display label | working-tree | Claude Fable 5.1 |
| 1.0.0 | 2026-09-06 | active-foundation | Established the Inventory domain: eight catalogue/ledger identities, counted-versus-uncounted policy, authority ladder, invariants and explicit external boundaries | working-tree | Claude Fable 5.1 |


## Customer stock disclosure boundary

Inventory owns LineStockDisclosurePolicy and the narrow customer stock
projection in [FR-291](../../requirements/FR-291.md), under the
[approved LINE fact contract](../../change-requests/integration/line-agent-stock-price-facts-20261023.md).
This grants neither staff authority to a Customer nor pricing ownership to
Inventory. Commerce retains price authority and Knowledge retains publication
proof; Core orchestrates and revalidates the separate owner projections.

Portable JSON recovery excludes this disclosure authority and clears existing
grants when its account/Product/Business parents are replaced. A restored
installation starts with disclosure OFF and needs explicit owner enabling;
a legacy business snapshot cannot replay a prior enabled grant.

Version 1.5.0 to 1.6.0 registers Inventory ownership of the scoped policy model
and customer projection while preserving Commerce/Knowledge/Identity boundaries.
