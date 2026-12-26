# ERP module map — where each module the owner names lives

| Field | Value |
|-------|-------|
| **Version** | 1.5.0b |
| **Status** | Accepted — hand-maintained; every row must name a lane that exists or say "not chartered" |
| **Created** | 2026-09-07 |
| **Last Updated** | 2026-12-25 |
| **Relates to** | `docs/PRODUCT.md` §4, `docs/DOMAIN-MAP.md` (generated), `docs/FEATURES.md`, ADR-025, ADR-065, ADR-066, ADR-069, ADR-071 |

> For LLM readers: [llms.txt](../llms.txt) is the repository index, and
> The optional one-file corpus can be built locally with `npm run docs:llms`;
> its `llms-full.txt` output is generated and not committed.

The owner names ERP modules in the vocabulary of an ERP taxonomy ("Supply
Chain Management: Warehouse, Inventory, Procurement, Order Management"); the
repository is organised by **domain lanes** (ADR-025 — one charter per
`src/modules/<d>`). This page is the bridge: for each module the owner names,
which lane answers it, under which FRs, and how much of the module that lane
actually delivers today. It declares no ids and owns nothing; the charters do.

Reading the state column:

- **built** — the lane exists, the FRs are implemented locally (the PRD row is
  the authority on what "implemented" covers), and the production migration
  state is whatever the PRD row says.
- **partial** — the lane covers the module's core and the named gaps are open.
- **deferred** — named in a charter's "not owned" or "later" table with an
  owner, no FR yet.
- **not chartered** — no lane claims it; the first step is a charter and an FR.

## Supply Chain Management (SCM)

Row named by the owner on 2026-09-07: *Warehouse, Inventory, Procurement,
Order Management*.

**This row is now the navigation, not only a table.** Since FR-167
([ADR-069](decisions/ADR-069-SCM-IS-A-PARENT-DOMAIN-OVER-WAREHOUSE-INVENTORY-PROCUREMENT-AND-ORDER-MANAGEMENT.md))
the domain bar holds one **SCM** slot and the sidebar lists all four modules
beneath it, in this order. Each keeps its own route key, because that is what a
member's stored grant names — the group is a container and is never granted.
Warehouse opens as a place-first view (FR-307,
[ADR-129](decisions/ADR-129-WAREHOUSE-SLOT-OPENS-AS-A-PLACE-FIRST-VIEW.md)); what is missing had narrowed on 2026-09-10.
[ADR-074](decisions/ADR-074-LOCATED-STOCK-LEDGER-WIP-WORK-ORDERS-AND-LANDED-COST.md)
D1 put **locations and transfers in the Inventory lane**, because the location
columns are attributes of `StockMovement`, which only that lane may write, and
splitting the table from the columns would have put a foreign key across a
charter boundary. The `warehouse` slot is a view over that lane under its own grant;
bins, putaway and picking, and stocktake campaigns are still not built.

| ERP module | Lane (route key · charter) | FRs / FEAT | State | What is delivered | What is still open |
|---|---|---|---|---|---|
| Inventory | `inventory` · `docs/domains/inventory/CHARTER.md` (`DOM-INVENTORY`) | FR-154, FR-155, FR-156, FR-168, FR-174..FR-181, FR-184, FR-201..FR-210 · FEAT-020, FEAT-025, FEAT-031, FEAT-032 · ADR-074, ADR-083, ADR-084 | **built** | catalogue identity (category, family, factory, master, SKU, bundle), the three natures — declared once at the master since ADR-083 so a service is never a variant of a good — the append-only ledger with lots (FEFO) and serial units, on-hand recomputed on read, recipes / BOM at a batch size and the atomic build; since ADR-074 also warehouse locations and atomic transfers, landed cost in integer satang with the flat single-drop truck absorbed, the customization and kitting work orders with a declared scrap allowance and an irreversible customer lock, de-kitting, the shelf-life storage guard, Available-to-Promise with two-tier reservations, six agent tools on the existing Gate E / Gate F registries, and the physical stocktake (FR-184); since ADR-083 the ERP item-master governance: variant axes with a unique variant key per master and a lookalike guard, barcodes / GTIN / supplier and manufacturer codes with a resolve-before-create step, unit-of-measure conversions (a pack is a factor, not a SKU), the SKU lifecycle (PHASE_OUT / REACTIVATE / MERGE with a guarded ARCHIVE), reorder point / quantity / lead time with a replenishment suggestion, and the read-only catalogue hygiene report on its own console tab; since ADR-084 catalogue intake from JSON, a Business-specific Excel workbook and a LINE `#sku` command, each resolving every item by barcode and code before it creates and committing all or nothing | stock (quantity) intake from Excel or LINE, Google Sheets, FlowAccount catalogue and stock synchronisation, cycle-count campaigns, category hierarchy, automatic merge (the report proposes, a person disposes) |
| Warehouse | `warehouse` — a slot under SCM since FR-167, open since FR-307; its stock, locations and code live in `inventory` | FR-155, FR-174, FR-307 · ADR-129 | **partial** | the ledger is a located stock position per SKU: nine typed locations, atomic transfers, and on-hand per location reported beside the Business-wide total (ADR-074 D1/D2); the `/warehouse` console lists what each location holds, moves it and opens a count there | bins and their putaway/picking rules, stocktake campaigns and reconciliation (the legacy `StockCount` shape — ERD §22 row "Phase 5 shared/inventory") |
| Procurement | `procurement` · `docs/domains/procurement/CHARTER.md` (`DOM-PROCUREMENT`) | FR-164, FR-165 · FEAT-024 · ADR-066 | **built** (2026-09-07) | suppliers, purchase orders with lines at the agreed cost, SEND / CLOSE / CANCEL, goods receipts posted line by line into the Inventory ledger with lot, expiry and serials, `receiptState` computed on read, the order RECEIVED by the receipt that completes it | purchase requests and approvals, RFQs and quotes, purchase returns and credit notes, supplier invoices and payables, landed cost, promotion of a Market Intelligence `SupplierCandidate` |
| Order Management | `commerce` · `docs/domains/commerce/CHARTER.md` (`DOM-COMMERCE`) | FR-162, FR-163 · FEAT-023 · ADR-065 | **partial** | sales orders with lines naming SKUs, DRAFT → CONFIRMED → COMPLETED, payments and refunds verified by a second hat, revenue from verified money, fulfilment that issues stock through the Inventory contract | fulfilment states (picking, packing, shipping, delivered), partial shipments and backorders, invoices and receipts, the offer / price catalogue, an order from a LINE chat, returns |

How the three lanes fit: Procurement is the **buy side**, Commerce the **sell
side**, and they meet only in Inventory's ledger — a goods receipt adds
(reference `PO:<code>/GRN:<code>`), a fulfilled sales order removes
(reference `ORDER:<code>`). Neither lane's role widens Inventory's write
authority (ADR-065 D4, ADR-066 D4).

## Customer Relationship Management (CRM)

Row named by the owner on 2026-09-07/08: *top nav bar ตามหลัก ERP* (the top
nav bar should read as ERP domains), applied to the rest of the bar the same
way [ADR-069](decisions/ADR-069-SCM-IS-A-PARENT-DOMAIN-OVER-WAREHOUSE-INVENTORY-PROCUREMENT-AND-ORDER-MANAGEMENT.md)
answered it for SCM.

**This row is also the navigation, not only a table.** Since FR-172
([ADR-071](decisions/ADR-071-CRM-IS-A-PARENT-DOMAIN-OVER-CUSTOMER-AND-MARKET-INTELLIGENCE.md))
the domain bar holds one **CRM** slot and the sidebar lists both modules
beneath it. Each keeps its own route key; `customer`'s bar label moved from
"CRM" to "Customer" so the group and the leaf do not both read "CRM" — the
same relabel class ADR-069 D4 used for Inventory/Warehouse.

| ERP module | Lane (route key · charter) | FRs / FEAT | State | What is delivered | What is still open |
|---|---|---|---|---|---|
| Customer | `customer` · `docs/domains/crm/CHARTER.md` (`DOM-CRM`) | FR-091, FR-093, FR-103, FR-127, FR-161 | **built** | conversation inbox (read-only per BR-011), LINE reply delivery receipt, PDPA consent attestation, sales tasks (follow-ups a salesperson owes a customer), conversation intelligence analysis (schema + consent-gated persistence, no LLM producer yet) | a full sales pipeline (leads, opportunities, quotes), an order from a LINE chat, the analysis producer/UI |
| Market Intelligence | `market` · `docs/domains/market-intelligence/CHARTER.md` | FR-061, FR-092 | **partial** | market translation core (RawExternalRecord → provider-neutral MarketObservation) | a dashboard beyond the one Dashboard entry, a public API, promotion of a `SupplierCandidate` into Procurement |

Why these two and not Marketing: CRM taxonomy in every suite the owner would
recognise (Salesforce, HubSpot, SAP C/4HANA, Odoo) treats market/customer
intelligence as a CRM analytics function, but offers Marketing as its own
top-level application, not a CRM child — Odoo ships them as separate apps.
Marketing already has five sub-pages and its own FRs (FR-157, FR-159, FR-160,
FR-162); nesting it here would misrepresent the taxonomy this row exists to
follow, not honour it. [ADR-071](decisions/ADR-071-CRM-IS-A-PARENT-DOMAIN-OVER-CUSTOMER-AND-MARKET-INTELLIGENCE.md)'s
Context table records the same check against every other remaining domain
(Marketing, Operations, HR/People, Development, Asset Management, LINE OA
Studio, Platform) — each already stands as one complete ERP-recognised module
with no sibling to consolidate.

## Projects & Work

The owner approved [ADR-096](decisions/ADR-096-PROJECTS-AND-WORK-HIERARCHICAL-NAVIGATION.md)
and FR-250 on 2026-09-16. The existing `projects` key, `DOM-DEVELOPMENT`
identity and project-manager charter remain. This is one domain with six logical
modules; it creates neither a new ERP parent nor six grants. Business Home links
to owner surfaces and remains a cross-domain projection.

| Logical module | Lane and authority | FRs | State and boundary |
|---|---|---|---|
| Project Management | project-manager; `projects` | FR-250, FR-086, FR-077, FR-012 | Existing Project and read-only Inventory surfaces; shared Import plan action |
| Work Management | project-manager; `projects` | FR-250, FR-005, FR-006, FR-007, FR-009, FR-040, FR-064, FR-068 | Existing Business work surfaces and seven Project Work views |
| Delivery Design | presentation in project-manager; referenced artifact owners retain authority | FR-250 | Planned disclosure only; Domains, Features, Requirements, Architecture, API and Docs & Decisions |
| Resource Coordination | project-manager navigation; identity owns Membership | FR-250, FR-036, FR-045, FR-008 | Existing Team, Files and Repositories; workforce Resources remains planned and is not represented by Team |
| Delivery Governance | project-manager presentation; future capability ownership follows its specification | FR-250 | Planned disclosure only; Risks, Reviews, Test & Release Evidence and Activity |
| Agent Delivery | project-manager presentation; agent/provider execution retains its owner lanes | FR-250 | Planned disclosure only; Command Center, Agents, Fleets and Workflows |

The navigation implementation is tracked separately from each capability in the
[FR-250 delivery record](domains/project-manager/features/FR-250-hierarchical-project-navigation.md).
A visible planned module is not evidence that its API, model or workflow exists.

## Adding a row

When the owner names another ERP module: find the lane in `docs/DOMAIN-MAP.md`
(generated) or the charter that lists the concept under "explicitly not
owned"; add one row here with the FRs the PRD declares; keep the state column
honest to the PRD row's evidence column. A module with no lane gets **not
chartered** and a pointer to the ADR that would create one — never a lane name
invented here.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.5.0b | 2026-12-25 | beta | Warehouse row: the slot opens as a place-first view (FR-307, ADR-129); bins and count campaigns stay open | working-tree | Claude Sonnet 5.6 |
| 1.4.0b | 2026-09-16 | beta | Record the approved Projects & Work six-module presentation, preserve existing lane/grant identities and distinguish planned capabilities from navigation implementation | approved baseline 3f36668f | RWANG |
| 1.0.0 | 2026-09-07 | accepted | Created with the owner's SCM row: Inventory built (FEAT-020), Warehouse partial, Procurement built (FEAT-024, ADR-066), Order Management partial (FEAT-023) | working-tree | Claude Fable 5.1 |
| 1.2.0 | 2026-09-13 | accepted | Inventory row: FR-201..FR-207 / FEAT-031 / ADR-083 (SKU governance — nature at the master, variant identity, identifiers, unit conversions, lifecycle with merge, replenishment, hygiene report); the "missing" cell drops cycle counting (FR-184) and gains category hierarchy and automatic merge as deliberate non-goals | working-tree | Claude Fable 5.1 |
| 1.3.0 | 2026-09-13 | accepted | Inventory row: FR-208..FR-210 / FEAT-032 / ADR-084 (catalogue intake from JSON, Excel and LINE that resolves before it creates); the "missing" cell names stock intake and Google Sheets instead of the catalogue converters that now exist | working-tree | Claude Opus 5 |
| 1.1.0 | 2026-09-08 | accepted | Added the CRM row (FR-172, ADR-071): Customer built (FR-091/093/103/127/161), Market Intelligence partial (FR-092) | working-tree | Claude Sonnet 5 |
