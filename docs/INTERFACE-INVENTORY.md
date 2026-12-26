---
version: "1.51.0b"
created_at: "2026-08-18T00:00:00+07:00,ATHER"
last_update: "2026-12-26T00:00:00+07:00,Claude"
status: "candidate"
superseded_by: null
attributes:
  domain: "documentation-architecture"
  doc_type: "interface-inventory"
  scope: "current user-visible route registry and shell boundary"
---

# Zuri V2 — Interface Inventory

Version diff 1.48.0b to 1.49.0b (2026-12-26): add the FR-315 staff shift pages `/people/shifts`, `/people/shifts/schedule` and `/people/shifts/settings` and one People menu entry; 135 page routes after merging the booking pages.

Version diff 1.50.0b to 1.51.0b (2026-12-26): add `/restaurant/floor`, the restaurant floor plan (FR-311 to FR-314, ADR-131) under the new `restaurant` domain key; 136 page routes, 18 operational domain keys, 66 sub-domain entries.

Version diff 1.47.0b to 1.48.0b (2026-12-25): add `/warehouse`, the FR-307 place-first Warehouse console (ADR-129); 125 page routes.

Version diff 1.46.1b to 1.47.0b (2026-12-25): add the Delivery Governance routes `/governance`, `/projects/[projectId]/reviews`, `/release-evidence` and `/activity` (FR-302 to FR-305); 123 page routes.

Version diff 1.46.0b to 1.46.1b (2026-11-17): reconcile the recipe UI with current `main` after the ADR-119 pricing-page removal. The composed source has 119 page routes and 59 operational subdomain entries; `/inventory/recipes` remains present and the removed pricing page stays retired.

Version diff 1.48.0b to 1.49.0b (2026-12-26): add the five Booking pages, the public queue display and the customer's queue page (FR-309, FR-310); 132 page routes, 17 operational domain keys, 64 sub-domain entries.

Version diff 1.45.0b to 1.46.0b (2026-11-10): add `/inventory/recipes` for FR-156 recipe and BOM management, and a Recipes entry in the Inventory sidebar; 120 page routes, 60 operational subdomain entries.

Version diff 1.44.0b to 1.45.0b (2026-11-10): add `/procurement/cost-sheets`, the first UI over the FR-164/FR-154 supplier cost-sheet import (TASK-ZAI-053); 119 page routes.

Version diff 1.43.1b to 1.44.0b (2026-10-31): add the FR-295 Office handoff page; 118 page routes. Local implementation and deployment remain separate.

Version diff 1.43.0b → 1.43.1b (2026-10-30): link the 117-page UI dimensional
atlas as a dated schematic companion; route and geometry authority remain unchanged.

Version diff 1.42.0b → 1.43.0b (2026-10-22): retire the developer-only `/control/mission-control` surface with ADR-113; 117 page routes.

Version diff 1.41.0b → 1.42.0b (2026-10-19): add `/control/knowledge-studio`, a read-only installation-operator surface over the generated Zuri document graph and the original local renderer; 118 page routes.

Version diff 1.40.0b -> 1.41.0b: add `/notifications`, the authenticated in-app Agent approval inbox and idempotent mark-read action (TASK-ZAI-011 / FR-026); 117 page routes. This is local source only; no production migration or deployment is claimed.

Version diff 1.39.0b -> 1.40.0b: add the FR-278 read-only `/growth/line-sales` executive dashboard and its explicit unavailable Ads/Lead/call states; 116 page routes.

Version diff 1.38.0b -> 1.39.0b: add the FR-275 `/growth/insights` page (Marketing Insights); 115 page routes.

Version diff 1.37.0b -> 1.38.0b: retire Edge and harness pairing routes, describe the PRP LocalWorker API-key flow, and reconcile the inventory to 114 page routes; 59 operational subdomain entries remain.

| Field | Value |
|---|---|
| **Version** | 1.51.0b |
| **Status** | Candidate — normalized registry; runtime status is per interface |
| **Last Updated** | 2026-11-17 |
| **Primary responsibility** | Canonical registry of current user-visible interfaces and implementation status |
| **Runtime evidence** | `src/app/**/page.jsx`, `src/config/domains.js`, route/layout files |
| **Change authority** | [ZV2-CR-007](changes/ZV2-CR-007-INTERFACE-INVENTORY-NORMALIZATION.md) |

<!-- interface-inventory-counts: page_routes=136; operational_domain_keys=18; operational_subdomain_entries=66; business_home_shell_slots=1 -->

## 1. Responsibility and authority boundary

This document answers one question:

> What user-visible interfaces exist, where are they mounted, what do they do,
> what states and access boundary do they require, and what is their current status?

It does not own facts that already have a stronger source of truth:

| Concern | Authority | This document does |
|---|---|---|
| Route tree, layouts and URL topology | [ROUTES-SITEMAP.md](ROUTES-SITEMAP.md) | records the route that exposes an interface and links to the route map |
| Domain bar and sub-domain navigation | [SITEMAP-DOMAIN-NAV.md](SITEMAP-DOMAIN-NAV.md), `src/config/domains.js` | records the interface's domain context; does not redefine navigation |
| API endpoint catalog and DTO contracts | [Appendix A](appendices/A-api-spec.md), live `GET /api/docs` | records only the API dependency needed to understand a UI surface |
| Feature, requirement and test traceability | generated [FEATURE-MAP.md](FEATURE-MAP.md), [TRACE.md](TRACE.md) | references FR/SDD ids; does not duplicate global counts |
| Tokens, components and accessibility rules | [UI-DESIGN-SYSTEM.md](UI-DESIGN-SYSTEM.md) | names relevant patterns; does not restate token rules |
| Page-level schematic drawings | [UI page dimensional atlas](UI-PAGE-DIMENSIONAL-ATLAS.html) | provides a dated, not-to-scale visual companion; it does not define route status or exact geometry |
| Durable decisions and changes | ADRs, CRs and [RCA](../.brain/rca/2026-08-18-document-graph-did-not-govern-semantic-inventory.md) | links to rationale; does not contain a change ledger |

Generated views are projections, not authorities. Regenerate them with
`npm run govern`; never hand-edit `FEATURE-MAP.md`, `DOMAIN-MAP.md`, `TRACE.md`,
or `appendices/D-traceability.md`.

## 2. Shell boundary

The current entry journey is:

```text
Landing → credential Login → signed viewer resolution → Business Routing
→ Business Home/BusinessShell → domain → sub-domain → Project resource
```

| Shell | Entry condition | Owns | Current implementation | Required boundary |
|---|---|---|---|---|
| **EntryShell** | no authenticated viewer or pre-shell entry | `/`, `/login`, `/signup`, `/reset-password` | `src/components/layouts/EntryShell.jsx` | no domain bar, sidebar or Business context |
| **BusinessRoutingShell** | viewer exists but Business is not selected | `/businesses`, `/onboarding/profile`, `/waiting-room`, `/workspace-home` | `src/components/layouts/BusinessRoutingShell.jsx` | displays only authorized Business choices; offers sign-out (FR-046/FR-095) |
| **BusinessShell** | trusted viewer plus authorized `activeBusinessId` | `/overview` and Business domains | `src/app/(pm)/layout.jsx`, `BusinessShellGuard.jsx` | selection occurs before final chrome mounts; Topbar offers sign-out (FR-046/FR-095) |
| **ProjectResourceShell** | BusinessShell plus opened `projectId` | `/projects/[projectId]/**` | `src/app/(pm)/projects/[projectId]/layout.jsx` | Authorized Project module-local views and one shared Import plan action remain inside the selected Business (FR-250) |
| **PlatformControlShell** | trusted installation operator; no Business selection | `/control/**` | `src/app/(control)/layout.jsx` | no DomainBar, Business sidebar, Business context or Business navigation entry; offers sign-out (FR-046/FR-095) |

`/overview` is Business Home's Dashboard and the BusinessShell root. It is not a
Projects & Work sub-domain. Projects & Work starts at `/projects`.

## 3. Current interface registry

Each row represents one current routable page. Dynamic route parameters preserve
their source names so the registry can be checked mechanically against the route
tree. `implemented beta` means the route exists and has local proof; it does not
mean production identity, external providers or cutover gates are complete.

### 3.1 Entry and Business Home

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/office-handoff` | Office design handoff | Zuri-origin popup | receive a trusted Office package, select a currently owned Business Workspace, submit and read committed design IDs | origin denied, session required, empty scope, loading, conflict, error, committed readback | local implementation; `src/app/office-handoff/page.jsx`, FR-295; deployment pending |
| 1.17.0b | 2026-09-11 | candidate | Reconcile SCM, Goods Receipts, Billing/POS and the canonical LINE OA navigation; 95 pages and 50 operational entries | working-tree | RWANG |
| `/` | Landing | EntryShell | product entry, continue to login/demo boundary | initial, loading, local/offline-safe | implemented; `src/app/(entry)/page.jsx` |
| `/login` | Credential Login | EntryShell | email/account-code and password authentication with password reveal and an opt-in persistent session, then Business Routing; two links out — reset, and self-serve signup (FR-120) | ready, invalid credentials, unavailable session, error | implemented beta; `src/app/login/page.jsx`, `/api/auth/login`, FR-046 |
| `/reset-password` | Password Reset Redemption (ตั้งรหัสผ่านใหม่) | EntryShell | consume a single-use reset token handed over out of band — typed by hand or carried in the link — set a new credential, and report that every active session was revoked | unauthenticated, prefilled token, invalid/used/expired token (one generic message), password too short, confirmation mismatch, done | implemented; `src/app/reset-password/page.jsx`, `/api/auth/reset-password`, FR-104 |
| `/signup` | Self-Serve Signup (สมัครสมาชิก) | EntryShell | create your own `Person` + `PersonCredential` with no invite and no operator, be signed in, and continue into FR-066 at its `PROFILE` step — grants no scope, capability or membership | unauthenticated, confirmation mismatch (caught before any request), password below the minimum, address already taken (named plainly — no mail transport means nothing to hide it behind), rate-limited (429) | implemented; `src/app/signup/page.jsx`, `/api/auth/signup`, FR-120 |
| `/businesses` | Business Routing | BusinessRoutingShell | list authorized Businesses and select one; empty Business scope now routes to the pre-Business journey (FR-066); shell header offers sign-out (FR-046/FR-095) | auth required, empty Business scope, loading, error | implemented beta; `src/app/(entry)/businesses/page.jsx`, `GET /api/entry` |
| `/onboarding/profile` | Profile Setup (ตั้งค่าโปรไฟล์) | BusinessRoutingShell | complete the Profile over the session's own Person before any scope prompt (AC-066.1); routes onward by the server's `nextStep`; shell header offers sign-out (FR-046/FR-095) | auth required, loading, validation error, error | implemented; `src/app/(entry)/onboarding/profile/page.jsx`, `/api/onboarding/profile`, FR-066 |
| `/waiting-room` | Waiting Room (ห้องรอ) | BusinessRoutingShell | the Profile-only resting state: own pending invites, joined Workspaces, token acceptance, owner path Workspace creation; shell header offers sign-out (FR-046/FR-095) — the person most likely to need it, having no Business yet | auth required, incomplete profile redirect, loading, error | implemented; `src/app/(entry)/waiting-room/page.jsx`, `/api/onboarding/state`, `/api/workspace-invites/accept`, FR-066/FR-067 |
| `/plugin/authorize` | Plugin Authorization Consent (อนุมัติการเชื่อมต่อปลักอิน) | none — a bare server-rendered page, deliberately outside every shell so nothing about the granting account's scope surrounds a decision about delegating it | state, in server-derived terms only, what a first-party plugin is asking for — its registered name, the capabilities its own viewer resolves to, the exact redirect target and the granting account — and take approval or refusal. Only the POST it submits mints an authorization code (ADR-052 D4) | auth required (→ `/login`), invalid request refused in place without naming or following the `redirect_uri` that failed, session store unavailable stated as an outage rather than a refusal | implemented; `src/app/(entry)/plugin/authorize/page.jsx`, `POST /api/plugin/auth/authorize`, FR-123 |
| `/workspace-home` | Workspace Home | BusinessRoutingShell | joined top-level Workspaces (Portfolio); owner collaboration panel — ACTIVE members with remove, PENDING invites with revoke, and a mint form whose invite code is shown once with copy affordances (AC-067.1/2/7); owner continuation into the FR-020 one-step Business creator; Business Routing link only when Business access exists (AC-066.6); shell header offers sign-out (FR-046/FR-095) | auth required, incomplete profile redirect, loading, empty, error, session unavailable (503 kept apart from 401 — retry state, no redirect); panel-only states: roster loading, roster refused (same 404 as an absent Workspace), no members, no pending invites, expired-but-revocable invite, minted-code shown once, per-action confirm and server refusal | implemented; `src/app/(entry)/workspace-home/page.jsx`, `src/modules/identity/workspace-collaboration-view.js`, `src/lib/viewer-failure.js`, `/api/onboarding/state`, `/api/workspace-memberships` (GET roster, DELETE remove), `/api/workspace-invites` (POST mint), `/api/workspace-invites/[id]` (DELETE revoke), FR-046, FR-066, FR-067 |
| `/overview` | Business Home Dashboard | BusinessShell; shell-level cross-domain projection | Business briefing, KPI/health, strategy and attention links; Topbar offers sign-out (FR-046/FR-095) | Business required, ready, forbidden, loading, empty, error, offline | implemented beta; `src/app/(pm)/overview/page.jsx`, FR-060 |
| `/notifications` | Agent Approval Notifications | BusinessShell; global Topbar destination | read the authenticated person's approval notices and unread count; acknowledge an individual notice idempotently | auth required, loading, empty, error; each notice is recipient-only | implemented locally; `src/app/(pm)/notifications/page.jsx`, `GET /api/agent/approval-notifications`, `POST /api/agent/approval-notifications/[id]`, TASK-ZAI-011 / FR-026; production migration and deployment not claimed |

### 3.2 Projects & Work domain — global surfaces

The route registry retains eight Projects & Work destinations, including Files;
the Business Home slot is excluded from this count. ADR-096 / FR-250 presents
these through six logical sidebar modules. The count describes flat route entries,
not the number of visible modules. Delivery evidence is in the FR-250 feature note.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/projects` | Projects | BusinessShell → Projects & Work → Project Management | Business-scoped Project list, filters, open Project, create through objective intake | ready, empty, loading, error, forbidden | implemented; `src/app/(pm)/projects/page.jsx`, FR-003 |
| `/projects/new` | Objective intake | BusinessShell → Projects & Work → Project Management | create a structured plan from an objective; preview and submit | validation, conflict, loading, error, success | implemented; `src/app/(pm)/projects/new/page.jsx`, FR-017 |
| `/work` | All Work | BusinessShell → Projects & Work → Work Management | global WorkItem browse/filter/status editing | empty, loading, error, forbidden, offline | implemented; `src/app/(pm)/work/page.jsx`, FR-005 |
| `/execution` | Execution overview | BusinessShell → Projects & Work → Work Management | choose or summarize the seven canonical execution modes | ready, empty, loading, error, forbidden | implemented; `src/app/(pm)/execution/page.jsx`, FR-009 |
| `/execution/[mode]` | Execution mode view | BusinessShell → Projects & Work → Work Management | mode-specific view over the neutral work model | invalid mode, empty, loading, error, forbidden | implemented; `src/app/(pm)/execution/[mode]/page.jsx`, FR-009 |
| `/timeline` | Global Timeline | BusinessShell → Projects & Work → Work Management | cross-Project schedule and date-bound work | empty, loading, error, forbidden | implemented; `src/app/(pm)/timeline/page.jsx`, FR-064 |
| `/dependencies` | Dependency register | BusinessShell → Projects & Work → Work Management | cross-Project dependency list, create, inspect and delete | empty, loading, error, forbidden, cycle/domain validation | implemented; `src/app/(pm)/dependencies/page.jsx`, FR-007 |
| `/milestones` | Milestones and Gates | BusinessShell → Projects & Work → Work Management | global milestones/gates, status and evidence updates | empty, loading, error, forbidden, validation | implemented; `src/app/(pm)/milestones/page.jsx`, FR-006 |
| `/files` | Managed Files | BusinessShell → Projects & Work → Resource Coordination | Business/Project file metadata, reconcile, mount and safe content actions | empty, loading, error, capability-disabled, forbidden | implemented beta; `src/app/(pm)/files/page.jsx`, FR-045 |
| `/repositories` | Repositories | BusinessShell → Projects & Work → Resource Coordination | local repository metadata and Project links | empty, loading, error, forbidden, validation | implemented; `src/app/(pm)/repositories/page.jsx`, FR-008 |

### 3.2b Commerce domain

The `commerce` domain key stopped being a reserved slot on 2026-09-07 (FR-166,
FR-163, ADR-065). Every money figure on both pages comes from the server's
read — totals from lines, paid from verified payments — never from the page.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/commerce` | Commerce Dashboard | BusinessShell → Commerce / Dashboard | verified revenue (net of verified refunds) for today / this month / all time, by origin (chat, walk-in, online) and by day, pending money beside it, open and completed order counts | Business and `commerce` domain visibility; no-business, loading, error, ready | implemented; `src/app/(pm)/commerce/page.jsx`, FR-163 / ADR-065 |
| `/commerce/orders` | Orders console | BusinessShell → Commerce / Orders | order list with totals, paid, balance and payment state; confirm / complete (optionally issuing stock) / cancel; per-order lines and payments with record, verify and reject; create form with lines that may name an inventory SKU, a conversation, discounts and notes | Business and `commerce` domain visibility to read; orders and payments need OWNER or `SALES_REP`; verification needs OWNER or `PAYMENT_VERIFIER`; no-business, loading, error, ready, busy | implemented; `src/app/(pm)/commerce/orders/page.jsx`, FR-166, FR-163 / ADR-065 |
| `/commerce/invoices` | Billing and tax documents | BusinessShell → Commerce / Billing | configure the Business's authoritative LegalEntity/Branch, tax and verified PromptPay settings; preview and issue immutable invoice, receipt or tax document snapshots from an existing order; read the issued document after reload | Business and `commerce` domain visibility; OWNER for configuration/issue; unavailable until required issuer, policy and recipient settings are configured; no provider call | implemented; `src/app/(pm)/commerce/invoices/page.jsx`, FR-186 / ADR-065 |
| `/commerce/pos` | POS checkout | BusinessShell → Commerce / POS | choose configured Branch and WarehouseLocation, add active Inventory products with manual per-line prices, record a sale and cash/transfer/etc. payment as PENDING, and show the existing verification state | Business and `commerce` + `inventory` visibility; checkout requires the existing order/inventory write authorities; empty, loading, error, unavailable location, validation and pending states | implemented; `src/app/(pm)/commerce/pos/page.jsx`, FR-183 / ADR-065 |
| `/commerce/pos/lock` | POS screen lock settings | BusinessShell → Commerce / POS | turn the lock on, set idle time and lock-after-sale, set staff PINs | Business OWNER only; others see a refusal; loading and error states | implemented; `src/app/(pm)/commerce/pos/lock/page.jsx`, FR-301 / ADR-127 |
| `/commerce/pricing-rules` | สูตรคำนวณราคา | BusinessShell → Commerce / Pricing Rules | versioned formulas and variables, server simulation, immutable approval, version diff, ledger-backed sell-side admission | Business OWNER; loading, empty, invalid formula, conflict, revoked/expired, queue admission distinct from publication | implementation; FR-253 / ADR-098 |

### Booking and walk-in queue (FR-309, FR-310 / ADR-130)

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/booking` | Booking overview | BusinessShell → Booking / Overview | today's waiting queue and reservations; links to setup and displays | module on; Business OWNER today; module-off, no-Branch, loading, ready | implemented on a branch; `src/app/(pm)/booking/page.jsx` |
| `/booking/reservations` | Reservations | BusinessShell → Booking / Reservations | pick time and tables, enter the booker, list the day and move statuses | same access; loading, error, empty, busy | implemented on a branch; FR-309 |
| `/booking/queue` | Walk-in queue | BusinessShell → Booking / Queue | issue a number with its QR link; call, skip, seat, cancel | same access; loading, error, empty, busy | implemented on a branch; FR-310 |
| `/booking/setup` | Tables and opening hours | BusinessShell → Booking / Setup | add a Branch, zones, rooms, tables and extras; close and reopen; weekly opening hours | same access | implemented on a branch; FR-309 |
| `/booking/displays` | Queue displays | BusinessShell → Booking / Displays | create a display, show its pairing code, revoke | same access | implemented on a branch; FR-310 |
| `/queue-display` | Queue display | no shell, no session | enter the pairing code, then the current and recent numbers only | display token; pairing, ready, stale, revoked | implemented on a branch; FR-310 |
| `/queue-ticket` | Customer's own queue place | no shell, no session | own number, status, parties ahead, current number | token in the URL fragment; loading, ready, stale, expired | implemented on a branch; FR-310 |

### 3.2c Procurement domain

The `procurement` domain key landed live on 2026-09-07 (FR-164, FR-165,
ADR-066) — the buy side beside Commerce's sell side, meeting it only in the
Warehouse ledger. Every quantity and money figure on both pages comes from
the server's read — totals from lines, received and outstanding from the
receipt lines — never from the page.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/procurement/receipts` | Goods Receipts workstation | BusinessShell → Procurement / Goods Receipts | paged receipt registry; actual quantity/lot/serial intake against SENT orders; persisted printable receipt with PO and supplier | Business and Procurement read authority; existing receipt plus Inventory write ladders; no-Business, loading, error, ready, busy states; stale responses discarded on Business change | local implementation under verification; FR-165 / ADR-066 |
| `/procurement` | Procurement Dashboard | BusinessShell → Procurement / Dashboard | open purchase orders, awaiting delivery, partially received, outstanding value; the supplier list with archive; create-supplier form | Business and `procurement` domain visibility to read; suppliers need OWNER or `PROCUREMENT_BUYER`; no-business, loading, error, ready, busy | implemented; `src/app/(pm)/procurement/page.jsx`, FR-164 / ADR-066 |
| `/procurement/cost-sheets` | Supplier cost-sheet import | BusinessShell → Procurement / Cost Sheets | choose an ACTIVE supplier, currency and locked FX; download the workbook template; upload `.xlsx` for a preview with per-SKU Product suggestions; a person confirms each Product (suggestions are never auto-accepted) and commit sends the preview hash with confirmed mappings only; list and detail of committed sheets | Business plus Procurement/Inventory authority enforced by the server; no-Business, loading, error, preview, busy and committed states; stale preview hash refused | FR-164, FR-154; `tests/unit/supplier-cost-sheet-ui.test.js`, `tests/e2e/fr164-supplier-cost-sheet-import.spec.js` |
| `/procurement/purchase-orders` | Purchase Orders console | BusinessShell → Procurement / Purchase Orders | order list with total, receipt state and status; send / close / cancel; per-order lines (ordered, received, outstanding), receipts, and the receipt form (quantity per line, lot and expiry for a LOT-tracked SKU, serials for a SERIAL-tracked one, delivery-note number); create form with a supplier and lines that may name an inventory SKU at the agreed cost | Business and `procurement` domain visibility to read; orders and receipts need OWNER or `PROCUREMENT_BUYER`; the ledger half of a receipt needs OWNER or `INVENTORY_MANAGER` too; no-business, loading, error, ready, busy | implemented; `src/app/(pm)/procurement/purchase-orders/page.jsx`, FR-164, FR-165 / ADR-066 |

### 3.3 CRM domain

The `customer` domain key stopped being a reserved slot on 2026-08-20 (FR-091).
`Customer`, `Conversation` and `Message` had been written by the LINE ingest
seam since FR-023 while the domain advertised no page at all, so the product
received messages it could not show anyone. Both interfaces are read-only: LINE delivery remains under the account's server-owned transport (BR-011), and neither page can issue a write.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/customer` | CRM Dashboard | BusinessShell → CRM / Dashboard | conversation, customer and per-direction message counts, active channels, most recent conversations | ready, empty, loading, error, no-business | implemented beta; `src/app/(pm)/customer/page.jsx`, FR-091 |
| `/customer/conversations` | CRM Inbox | BusinessShell → CRM / Inbox | tenant-scoped conversation list with last-message preview, the selected thread oldest-first, PDPA consent status, and an owner-only "ลบข้อมูลส่วนบุคคล (PDPA)" action that requires typing ERASE before calling the FR-022 erasure trigger | ready, empty, loading, error, forbidden, no-business; explicitly no reply state; erasure confirm / counts / server refusal; a Membership without the `customer` domain receives the same 404 as an unknown Business (FR-061) | implemented beta; `src/app/(pm)/customer/conversations/page.jsx`, `POST /api/crm/customers/[customerId]/erasure`, FR-091, FR-022, FR-103 |
| `/customer/sales-tasks` | CRM Sales Tasks | BusinessShell → CRM / Sales Tasks | the follow-ups the sales team owes customers: summary KPIs (open, in progress, due today, overdue, mine), filter chips, the task table with due state recomputed on load, start / complete / cancel / reopen actions, and a create form (type, priority, due day, time window, conversation, assignee) | Business and `customer` domain visibility to read; writes need Business OWNER or `SALES_REP`; no-business, loading, error, ready, busy | implemented; `src/app/(pm)/customer/sales-tasks/page.jsx`, FR-161 / ADR-064 |
| `/customer/line-crm` | LineCRM-MCP workspace | BusinessShell → CRM / LineCRM | 12-module CRM workspace for dashboard, live chat, members, loyalty, campaigns, multi-OA, rich menu, automation, AI/MCP, member portal, audit log and settings | ready, empty, loading, forbidden, tab/query state | implemented; `src/app/(pm)/customer/line-crm/page.jsx`, `src/modules/line-crm/LineCrmShell.jsx`, FR-091, SDD-050 |

### 3.4 Market Intelligence domain

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/market` | Market Intelligence Dashboard | BusinessShell → Market Intelligence / Dashboard | translated `MarketObservation` feed for the active Business (provider, source entity, observation type, resolution status) with KPI counts computed from the returned rows; watch rules are shown as a labelled not-yet-available panel with no control | ready, empty, loading, error, forbidden, no Business selected | implemented; `src/app/(pm)/market/page.jsx`, `src/modules/market-intelligence/components/MarketDashboard.jsx`, `GET /api/market/observations`, FR-092 — empty on a live installation until a translation trigger exists |

### 3.5 People and Platform domains

The operational registry has eleven domain keys. Platform currently exposes nine
page routes from nine navigation entries because its Dashboard and Settings entries share
`/settings`; one route is one interface row here.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/people` | People Dashboard | BusinessShell → HR / People | People domain landing and directory entry | ready, empty, loading, error, forbidden | implemented; `src/app/(pm)/people/page.jsx`, FR-042 |
| `/people/directory` | People Directory | BusinessShell → HR / People / Directory | Business-scoped people search and view | empty, loading, error, forbidden | implemented; `src/app/(pm)/people/directory/page.jsx`, FR-042 |
| `/people/shifts` | Live shift board (FR-315; manager punch entry FR-316) | BusinessShell → HR / People / Shifts | who is working, late or next, open shifts; a manager records or corrects a punch | `people` domain, `shifts` module on; manager or ACTIVE Employment | implemented; `src/app/(pm)/people/shifts/page.jsx`, FR-315 |
| `/people/shifts/schedule` | Weekly shift schedule | BusinessShell → HR / People / Shifts | draft, publish and copy shifts; staff read published ones | as above; writes need a manager | implemented; `src/app/(pm)/people/shifts/schedule/page.jsx`, FR-315 |
| `/people/shifts/settings` | Shift settings | BusinessShell → HR / People / Shifts | timing rules, positions, templates, working terms | manager only | implemented; `src/app/(pm)/people/shifts/settings/page.jsx`, FR-315 |
| `/platform/product-readiness` | Product Readiness | BusinessShell → Platform / Product Readiness | read-only projection of implementation progress, verified requirements, feature readiness and one example use case per feature | platform-visibility required, auth required, ready, filtered-empty | implemented beta; `src/app/(pm)/platform/product-readiness/page.jsx`, FR-124 |
| `/platform/product-readiness/[domain]` | Product Readiness — domain lane | BusinessShell → Platform / Product Readiness / domain | the same contract scoped to one stable domain key | platform-visibility required, auth required, ready, unknown-domain not-found | implemented beta; `src/app/(pm)/platform/product-readiness/[domain]/page.jsx`, FR-124 |
| `/platform/users` | Users and Permissions | BusinessShell → Platform / Users | OWNER-scoped membership role and domain grants; attaching an existing Person to an owned Business as MEMBER (FR-038); Enterprise API key list / mint / revoke for Tenant owners and the installation operator (FR-106) | owner-only, empty, loading, error, forbidden; add-member inline result and refusal; key panel hidden for a caller governing no Tenant; raw key shown once on mint; revoke behind a confirmation | implemented; `src/app/(pm)/platform/users/page.jsx`, `src/modules/identity/platform-users-view.js`, FR-038/062/106 |
| `/platform/integrations` | Platform Integrations | BusinessShell → Platform / Integrations | owner-only provider/connection metadata and redacted Vault readiness | owner-only, empty, loading, error, manager unavailable; no raw secret state | implemented beta; `src/app/(pm)/platform/integrations/page.jsx`, FR-080 |
| `/platform/sot-pipeline` | SoT Pipeline Plan Board | BusinessShell → Platform / SoT Pipeline | view the SoT pipeline's P0–P10 phases with status derived from run evidence; navigate to run evidence and the approval inbox | business-scope required, loading, error, empty runs | implemented beta; `src/app/(pm)/platform/sot-pipeline/page.jsx`, FR-099 |
| `/platform/sot-pipeline/graph` | SoT Pipeline Graph | BusinessShell → Platform / SoT Pipeline | read-only node/edge view of the same plan payload with pending-decision badges | business-scope required, loading, error | implemented beta; `src/app/(pm)/platform/sot-pipeline/graph/page.jsx`, FR-101 |
| `/platform/sot-pipeline/inbox` | SoT Approval Inbox | BusinessShell → Platform / SoT Pipeline | approve or reject pending data-plane decisions (reject requires a reason); payload shown verbatim | business-scope required, loading, error, empty queue, action failure | implemented beta; `src/app/(pm)/platform/sot-pipeline/inbox/page.jsx`, FR-100 |
| `/profile` | My Profile | BusinessShell → Platform/identity | resolved local account, language and LINE-link state | auth required, loading, error, empty | implemented beta; `src/app/(pm)/profile/page.jsx`, FR-038 |
| `/settings` | Settings | BusinessShell → Platform / Settings | local preferences and shell/runtime settings | loading, error, ready, forbidden | implemented; `src/app/(pm)/settings/page.jsx`, FR-020 |
| `/audit` | Audit Log | BusinessShell → Platform / Audit | immutable audit event browser and filters | empty, loading, error, forbidden | implemented; `src/app/(pm)/audit/page.jsx`, FR-014 |
| `/backup` | Backup | BusinessShell → Platform / Backup | snapshot export and preview-then-confirm restore | loading, validation, confirmation, error, forbidden | implemented; `src/app/(pm)/backup/page.jsx`, FR-013 |

### 3.6 Asset Management domain

The foundation exposes one guarded, Business-scoped dashboard. Receiving and
register are declared navigation destinations but remain unavailable until their
write/read slices close; the dashboard labels those adapters rather than implying
that OCR, LINE retrieval, live Sheets sync, procurement lookup or Finance posting
is operational.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/assets` | Asset Management Dashboard | BusinessShell → Asset Management / Dashboard | foundation readiness, intake stages, evidence/procurement/lot gates, receiving/template entry and explicit external/Finance boundaries | Business and `assets` domain visibility required, ready, forbidden, configured/snapshot/external-boundary states | implemented beta; `src/app/(pm)/assets/page.jsx`, FR-133..140 / ADR-055/056 |
| `/assets/receiving` | Asset Receiving & Evidence Review | BusinessShell → Asset Management / Receiving | upload verified private evidence, create canonical draft, invoke OCR/Vision candidate, human accept, download/import/export Asset workbook | Business plus `assets` grant and owner/receiver/reviewer capability; idle, uploading, draft, candidate, review, error, `READY_FOR_REGISTRATION` | implemented beta; `src/app/(pm)/assets/receiving/page.jsx`, FR-137..139 / ADR-056 |
| `/assets/register` | Asset Register Workspace | BusinessShell → Asset Management / Register | searchable asset master register, category/status/branch filters, serial/tag drawer, manual registration promote action | Business plus `assets` grant; empty, loading, error, ready, drawer active | implemented beta; `src/app/(pm)/assets/register/page.jsx`, FR-133, FR-135 / ADR-055 |
| `/assets/scanner` | Mobile Stocktake & QR Scanner | BusinessShell → Asset Management / Scanner | camera QR barcode video scanner, fast asset lookup, custodian/location check, on-site physical stocktake verification | Business plus `assets` grant; camera permission, scanning, result active, audit submitted | implemented beta; `src/app/(pm)/assets/scanner/page.jsx`, FR-133, FR-135 / ADR-055 |

### 3.6b Inventory domain (คลังสินค้า)

One guarded, Business-scoped dashboard (FR-154, FR-155). Every number it shows
is recomputed by the server from the stock ledger on the same request; an
uncounted product shows "—", never a zero.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/inventory` | Warehouse Dashboard (domain `inventory`; labelled Warehouse because a Project's own Inventory tab, FR-077, shares the screen) | BusinessShell → Warehouse / Dashboard | KPIs (SKUs, counted, uncounted, below safety stock), the per-SKU table with stock policy, tracking mode and recomputed on-hand; console forms that create a category, a product master and a SKU (counted / uncounted, NONE / LOT / SERIAL) and append one ledger movement (receipt, issue, adjustment with lot code or serial numbers) | Business and `inventory` domain visibility to read; writes need Business OWNER or `INVENTORY_MANAGER`; no Business, loading, error, ready, busy | implemented; `src/app/(pm)/inventory/page.jsx`, FR-154, FR-155 / `docs/domains/inventory/CHARTER.md` |
| `/inventory/stocktakes` | Physical stocktake | BusinessShell → Inventory / Stocktake | Select NONE/LOT products and explicit locations/unlocated buckets, preview completeness, commit atomically, retry the same operation after a lost response and reopen saved per-line balances | Business visibility and Inventory write authority; blank count, incomplete, stale, pending, saved, denied and history/scope reset | implemented locally; `src/app/(pm)/inventory/stocktakes/page.jsx`, FR-184; production migration pending |
| `/warehouse` | Warehouse console (domain `warehouse`; data under the `inventory` grant, FR-307 / ADR-129) | BusinessShell → SCM / Warehouse | list locations with on-hand and the unlocated remainder, see what one holds, move stock out of it and open the stocktake desk with it preselected | Business visibility plus `warehouse` and `inventory`; a move needs Inventory manage authority | FR-307 |
| `/inventory/locations` | Locations & transfers (Inventory tab 2) | BusinessShell → Inventory / Locations | the Business's warehouse locations with type and `isVirtual`; on-hand per location for one SKU reported beside the Business-wide total and its unlocated remainder (BR-026); forms that create a location and move stock between two of them in one atomic pair | Business and `inventory` domain visibility to read; writes need OWNER or `INVENTORY_MANAGER`; no Business, loading, error, ready, busy, fewer-than-two-locations | implemented; `src/app/(pm)/inventory/locations/page.jsx`, FR-182, FR-174 / ADR-074 |
| `/inventory/work-orders` | Work orders (Inventory tab 3) | BusinessShell → Inventory / Work Orders | both work-order lists with planned, gross issue, completed and scrapped quantities and the blended unit cost; open forms for a customization run and a kitting run; RELEASE / COMPLETE / CANCEL per row through one versioned action | Business and `inventory` domain visibility to read; writes need OWNER or `INVENTORY_MANAGER`; no Business, loading, error, ready, busy, no-SKU, no-recipe | implemented; `src/app/(pm)/inventory/work-orders/page.jsx`, FR-182, FR-176, FR-177 / ADR-074 |
| `/inventory/recipes` | Recipes / BOM management (Inventory tab 4) | BusinessShell → Inventory / Recipes | List recipes by output Product, batch size, status and component count; create from non-archived Business Products with per-batch component quantities, fixed lines and recipe-level scrap allowance; inspect quantity-specific explosion, stock ledger on-hand, shortages and maximum buildable quantity; UPDATE, ARCHIVE and atomic Build | Business and `inventory` domain visibility to read; writes need Business OWNER or `INVENTORY_MANAGER`; no Business, loading, error, empty, ready, busy, shortage, version conflict, archived | implemented locally; `src/app/(pm)/inventory/recipes/page.jsx`, `src/modules/inventory/application/inventory-recipe-service.js`, FR-156, FR-177 / `docs/domains/inventory/CHARTER.md` |
| `/inventory/reservations` | ATP & reservations (Inventory tab 5) | BusinessShell → Inventory / Reservations | on-hand, committed, quote-held and available per SKU side by side, with over-commitment surfaced; the reservation list with a computed `live`; forms to place a quote or order hold and release one | Business and `inventory` domain visibility to read; writes need OWNER or `INVENTORY_MANAGER`; no Business, loading, error, ready, busy, no-counted-SKU | implemented; `src/app/(pm)/inventory/reservations/page.jsx`, FR-182, FR-180 / ADR-074 |
| `/inventory/hygiene` | SKU Hygiene (Inventory tab 7) | BusinessShell → Inventory / SKU Hygiene | Read the catalogue hygiene report (lookalike SKUs, services filed under goods, masters without variant axes, dormant SKUs, missing identifiers) with its severity and repair suggestion, tune the dormancy window, run a lifecycle action — MERGE a duplicate into its survivor, PHASE_OUT, REACTIVATE, ARCHIVE — with a recorded reason, and read the replenishment suggestion | Business visibility and the `inventory` domain to read; Inventory write authority for an action; no Business selected, clean report, blocked merge (references, stock, reservations), version conflict | implemented locally; `src/app/(pm)/inventory/hygiene/page.jsx`, FR-205, FR-206, FR-207 (ADR-083); production migration pending |
| `/inventory/products/[productId]` | SKU detail — identifiers and unit conversions | BusinessShell → Inventory (from a SKU code on the Dashboard or the Dashboard's code lookup; not a tab) | Read the SKU header (on-hand, tracking, base unit); list, add and two-step retire barcodes / GTIN / supplier / manufacturer / legacy codes with the pack unit each sits on; declare, edit and two-step retire unit conversions ("1 BOX12 = 12 EA") | Business visibility and the `inventory` domain to read; Inventory write authority for a change; loading (desks disabled), SKU from another Business or archived/merged (read-only with the reason), service or serial SKU (no conversion desk, reason shown), bad GTIN check digit (caught before send), identifier held by another SKU (names and links it), version conflict, retired rows on request | implemented; `src/app/(pm)/inventory/products/[productId]/page.jsx`, FR-203, FR-204 (ADR-083) |
| `/inventory/catalog-intake` | Import — catalogue intake (Inventory tab 8) | BusinessShell → Inventory / Import | Download this Business's workbook template; upload a filled `.xlsx` or paste JSON items and read the preview — each row's decision (create, match with additions, unchanged, conflict, invalid), the SKU it matched and by what, the issues and warnings; confirm the whole batch or cancel; reopen a recent intake from any channel, LINE included | Business visibility and the `inventory` domain to read; Inventory write authority to preview, confirm or cancel; no Business selected, workbook not the template (header, sheet, size, rows), uncommittable plan (confirm disabled with the reason), expired or stale plan, cancelled or committed intake | implemented locally; `src/app/(pm)/inventory/catalog-intake/page.jsx`, FR-208, FR-209 (ADR-084); production migration pending |

### 3.6b2 Restaurant domain (ร้านอาหาร)

| Route | Interface | Shell → parent | Purpose | Access | States | Requirements |
|---|---|---|---|---|---|---|
| `/restaurant/floor` | Restaurant floor, POS / tablet view (live mode and edit mode) | BusinessShell → Restaurant | table states and staff on duty; seat, move, extend, close and clear; edit a draft floor plan and publish it | Business visibility plus `restaurant.read`; writes need the floor or session permission; only with the `tableService` switch | module off, no Branch, no published plan, live, edit, save conflict | FR-311, FR-312, FR-313, FR-314 |

### 3.6c Knowledge (GKS) domain

The knowledge lane's navigation slot (FR-214, ADR-085). The label names the
authority the lane consumes; GKS, MSP and GenesisBlockDB remain external systems
(ADR-063 D4). Both pages render one committed projection of
`docs/DATA-PIPELINE-MAP.md` (FR-212) and hold no Business data.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/knowledge` | Knowledge Dashboard (domain `knowledge`) | BusinessShell → Knowledge (GKS) / Dashboard | the map's summary figures (chains by status, sources, entry surfaces, recipients), a link to the Data Pipeline Map, and the knowledge base console named as planned (TASK-ZAI-047) | server-side viewer resolution before render; 404 without `knowledge`; per-Business grant by the shell guard | implemented locally 2026-09-13 — FR-214; `tests/unit/knowledge-data-pipeline-map-ui.test.js` |
| `/knowledge/documents` | Knowledge Documents & Intake | BusinessShell → Knowledge (GKS) / Documents | bounded Text/Markdown upload, direct Markdown editor with neutral drafts, 1-click admission from existing readable Text/Markdown FileAssets, admission queue/status, published corpus query and source withdrawal | same `/knowledge` server guard; Business-scoped API; 404 without `knowledge`; unsupported and unavailable states are explicit | implemented locally 2026-09-16 — FR-173 / ADR-072; focused `tests/unit/knowledge-documents-ui.test.js`; no production activation |
| `/knowledge/data-pipeline` | Data Pipeline Map | BusinessShell → Knowledge (GKS) / Data Pipeline Map | layered node-edge SVG of sources, entry surfaces, processes, stores and recipients; chain (`?chain=CH-xx`), domain and status filters; detail panel for a node, edge or chain (domain, FEATs, requirements, surfaces, decisions, production evidence); list view with the same chains, nodes and edges as tables | same admission as `/knowledge`; read-only, no API | implemented locally 2026-09-13 — FR-213; `tests/unit/knowledge-data-pipeline-map-ui.test.js`, `tests/e2e/fr213-data-pipeline-map.spec.js` |
| `/knowledge/console` | Knowledge console | BusinessShell → Knowledge (GKS) / Knowledge console | scoped source/version pages; complete run attempts; corpus generations; explicit corpus query and exact chunk/parsed/raw evidence; text/FileAsset admission | Knowledge domain and current Business/Project/source/FileAsset authority; runtime capability gates mutations/query | FR-254, approved TASK-ZAI-047 design; isolated validation underway, not deployed |
| `/knowledge/candidates` | LINE FAQ candidates | BusinessShell → Knowledge (GKS) / LINE FAQ candidates | one card per `KnowledgeCandidate` for the active Business: canonical question/answer, editable while PENDING_REVIEW, Approve/Reject buttons, the admitted `KnowledgeSource` id once APPROVED | API-authorized (client component): `knowledge` domain to read, Business OWNER or `LINE_OA_PUBLISHER` to draft/edit/decide | implemented locally 2026-09-14 — FR-236, ADR-090 D6; `tests/unit/knowledge-candidates-ui.test.js`, `tests/integration/fr236-knowledge-candidate.test.js` |
| `/knowledge/gap-report` | Knowledge gap report | BusinessShell → Knowledge (GKS) / Knowledge gap report | one row per distinct product locator (or "no locator" when the traced query carried none) for the active Business: count of `NO_EVIDENCE` turns and last-seen time only — never the question text | API-authorized (client component): `knowledge` domain to read | implemented locally 2026-09-14 — FR-237, ADR-090 D7; `tests/unit/knowledge-gap-report-ui.test.js`, `tests/integration/fr237-knowledge-gap-report.test.js` |
### 3.7 Workspace compatibility surfaces

These pages remain routable Project Manager Space surfaces. They are not a second
global collaboration Workspace authority; ADR-027's future onboarding surface is
separately documented.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/workspaces` | Workspace list | BusinessShell → Projects & Work/Space compatibility | list and open Spaces | empty, loading, error, forbidden | implemented; `src/app/(pm)/workspaces/page.jsx` |
| `/workspaces/[workspaceId]` | Workspace detail | BusinessShell → Projects & Work/Space compatibility | Space metadata and related Projects | not found, loading, error, forbidden | implemented; `src/app/(pm)/workspaces/[workspaceId]/page.jsx` |

### 3.8 Project resource surfaces

All rows below are nested in ProjectResourceShell. Project-local work views are
not new global domains or new persistence aggregates.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/governance` | Delivery Governance | BusinessShell → Delivery Governance | Project picker with pending reviews and open required gates | empty, loading, error | implemented; `src/app/(pm)/governance/page.jsx` |
| `/projects/[projectId]` | Project Overview | ProjectResourceShell → Project Management | Project identity, health, summary and tab entry | not found, loading, error, forbidden | implemented; `src/app/(pm)/projects/[projectId]/page.jsx`, FR-043 |
| `/projects/[projectId]/activity` | Project Activity | ProjectResourceShell → Delivery Governance | Read-only activity of the Project and its records, filterable by record type | empty, loading, error | implemented; `src/app/(pm)/projects/[projectId]/activity/page.jsx` |
| `/projects/[projectId]/release-evidence` | Release Evidence | ProjectResourceShell → Delivery Governance | Read-only gates with status, required flag, target date and recorded evidence | empty, loading, error | implemented; `src/app/(pm)/projects/[projectId]/release-evidence/page.jsx` |
| `/projects/[projectId]/reviews` | Review Queue | ProjectResourceShell → Delivery Governance | Approval requests of the Project; eligible non-requester approves or rejects with a reason | empty, loading, error | implemented; `src/app/(pm)/projects/[projectId]/reviews/page.jsx` |
| `/projects/[projectId]/all-work` | Project All Work | ProjectResourceShell → Work Management | Project-filtered WorkItems and status actions | empty, loading, error, forbidden | implemented; `src/app/(pm)/projects/[projectId]/all-work/page.jsx`, FR-005 |
| `/projects/[projectId]/board` | Project Board | ProjectResourceShell → Work Management | board view over Project work | empty, loading, error, forbidden | implemented; `src/app/(pm)/projects/[projectId]/board/page.jsx`, FR-063 |
| `/projects/[projectId]/dependencies` | Project Dependency Map | ProjectResourceShell → Work Management | contained dependency graph; both endpoints must belong to Project | empty, loading, error, forbidden, graph error | implemented; `src/app/(pm)/projects/[projectId]/dependencies/page.jsx`, FR-040 |
| `/projects/[projectId]/domain-view` | Execution Domains | ProjectResourceShell → Delivery Design | Read-only projection of active Workstream primary/supporting domains, separate technical owners, deduplicated work and unbound totals; Requirements, Architecture, API and Docs & Decisions remain planned | authorized Project only; loading, request error, 401, redacted 404, empty/unassigned, unmapped, unavailable sources; keyboard and 390px layout | FR-251 owner-approved Phase A implemented and verified locally; release evidence recorded separately; `src/app/(pm)/projects/[projectId]/domain-view/page.jsx` |
| `/projects/[projectId]/feature-view` | Project Features | ProjectResourceShell → Delivery Design | Explicit Features and separate primary/supporting Domains; deduplicated Project work including unbound work. Query featureId opens detail. Authorized owner forms create/edit, bind Domain/Work/requirements, capture verified snapshots, redistribute allocation and delete/restore | Project read authority; owner actions reauthorized on every write; canonical/scoped pickers, review, retained uncertain intent, CAS/conflict and typed field errors; loading/refusal masks cached detail; single active modal, Escape/focus return and 390px layout; lifecycle and unavailable provenance remain explicit | FR-252 W3-W5 implemented locally; API/provider and independent source gates pass; browser acceptance covered by 45 passing checks plus two targeted privacy passes after a test-only locator correction (one overlap); original failed run retained in P4/integration evidence. Hosted release separate; `src/app/(pm)/projects/[projectId]/feature-view/page.jsx` |
| `/projects/[projectId]/roadmap` | Execution Roadmap | ProjectResourceShell → Work Management | read-only Project outcome, Business Goals, execution hierarchy, progress, dependencies, blocker evidence, identity references and closure gates | empty, loading, error, forbidden, unavailable fields | implemented; `src/app/(pm)/projects/[projectId]/roadmap/page.jsx`, `tests/unit/project-roadmap-ui.test.js`, FR-068 |
| `/projects/[projectId]/execution/[mode]` | Project Execution Mode | ProjectResourceShell → Project Management | mode view scoped to opened Project | invalid mode, empty, loading, error, forbidden | implemented; `src/app/(pm)/projects/[projectId]/execution/[mode]/page.jsx`, FR-009 |
| `/projects/[projectId]/files` | Project Files | ProjectResourceShell → Resource Coordination | Project file references and metadata actions | empty, loading, error, forbidden, capability-disabled | implemented; `src/app/(pm)/projects/[projectId]/files/page.jsx`, FR-045 |
| `/projects/[projectId]/import` | Project Plan Import | ProjectResourceShell → shared Import plan action | validate, dry-run, conflict preview and commit plan | validation, conflict, loading, error, forbidden, success | implemented; `src/app/(pm)/projects/[projectId]/import/page.jsx`, FR-012 |
| `/projects/[projectId]/inventory` | Project Inventory | ProjectResourceShell → Project Management | bounded read-only snapshot of work, gates, files, repos, team, progress and activity | not found, loading, error, forbidden, empty/partial/truncated/unavailable | implemented beta; working tree/pending commit for FR-077; `src/app/(pm)/projects/[projectId]/inventory/page.jsx` |
| `/projects/[projectId]/milestones` | Project Milestones and Gates | ProjectResourceShell → Work Management | Project-local milestone/gate browsing and evidence updates | empty, loading, error, forbidden, validation | implemented; `src/app/(pm)/projects/[projectId]/milestones/page.jsx`, FR-006 |
| `/projects/[projectId]/repositories` | Project Repositories | ProjectResourceShell → Resource Coordination | linked repository metadata and link/unlink actions | empty, loading, error, forbidden, validation | implemented; `src/app/(pm)/projects/[projectId]/repositories/page.jsx`, FR-008 |
| `/projects/[projectId]/structure` | Structure Plan | ProjectResourceShell → Work Management | Project → Workstream → Container → WorkItem WBS | empty, loading, error, forbidden | implemented; `src/app/(pm)/projects/[projectId]/structure/page.jsx`, FR-040 |
| `/projects/[projectId]/team` | Project Team | ProjectResourceShell → Resource Coordination | Business-scoped Membership roster and existing membership actions; no Project grant or workforce allocation | empty, loading, error, forbidden, validation | implemented; `src/app/(pm)/projects/[projectId]/team/page.jsx`, FR-036 |
| `/projects/[projectId]/timeline` | Project Schedule | ProjectResourceShell → Work Management | Project-local schedule and dates | empty, loading, error, forbidden | implemented; `src/app/(pm)/projects/[projectId]/timeline/page.jsx`, FR-064 |

### 3.9 Platform Control surface

Platform Control is an installation-operator-only operational surface. It is not
one of the ten operational Business domains (§4), is not configured in `DOMAINS`,
and does not require an active Business selection.

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/control/knowledge-studio` | Knowledge Studio | PlatformControlShell → local document graph | read-only graph of indexed Zuri Markdown documents and explicit relations; domain/service grouping, source tree, search, kind and hop filters, exact Markdown reader; original graph renderer loaded from the loopback local host | installation operator only, no Business scope; auth, loading, forbidden, graph/source unavailable and local host unavailable are explicit | local integration; `src/app/(control)/control/knowledge-studio/page.jsx`, FR-289; local renderer is not bundled or deployed |
| `/control/roadmap` | Platform Programme Roadmap | PlatformControlShell → programme plan snapshot | read-only six-phase / twelve-sprint / thirty-task plan, gates and deliverables; entered from `/settings` (operator-only link) and exits to `/businesses` through the shell header, which also offers sign-out (FR-046/FR-095) | auth required, loading, forbidden, ready; `isOperator` only; no Business scope | implemented locally; `src/app/(control)/control/roadmap/page.jsx`, FR-105 / ADR-048 |
| `/control/errors` | Error events | PlatformControlShell → deduplicated error list | operator reads errors grouped by fingerprint with occurrence count and first/last seen, resolves one; no request/response content, only name/message/parsed stack frames | forbidden (404), auth required, ready; `isOperator` only; no Business scope | implemented locally; `src/app/(control)/control/errors/page.jsx`, FR-247 / ADR-095 |
| `/control/usage` | Feature usage | PlatformControlShell → route/action usage breakdown | operator reads route and action counts, total and last-90-days-per-person; older than 90 days survives only as an aggregate (no person) | forbidden (404), auth required, ready; `isOperator` only; no Business scope | implemented locally; `src/app/(control)/control/usage/page.jsx`, FR-248 / FR-249 / ADR-095 |
| `/roadmap` | Programme Roadmap — signed-in preview | PlatformControlShell (title "Programme Roadmap") → programme plan snapshot, `audience="member"` | read-only programme plan and Domain map tabs for any signed-in person until 2026-10-15 00:00 Asia/Bangkok; no personal usage or tool/model detail (removed on the server); no navigation entry — the link is shared by the owner | closed (404 for everyone after the window), session unavailable, auth required, ready; any authenticated session; no Business scope | implemented locally; `src/app/roadmap/page.jsx`, FR-241 / ADR-092 |

### Marketing Strategy first slice

| Route | Interface | Shell/context | Primary content and actions | Required states/access | Status and evidence |
|---|---|---|---|---|---|
| `/growth` | Marketing Dashboard | BusinessShell → Marketing | Real plan summary and Strategy entry; unavailable provider measurements labelled | Business growth visibility; loading, empty, failure, unavailable | FR-159; `src/app/(pm)/growth/page.jsx`; locally verified beta; [phase evidence](roadmap/marketing/PHASE-STRATEGY-2026-09-06.md) |
| `/growth/strategy` | Marketing Strategy | BusinessShell → Marketing / Strategy | URL tabs; draft/edit/archive, immutable content comparisons, independent review, expiring decision and same-Business PM preview/commit receipt | Owner writes and PM preview; scoped reads; stale/version conflict; expired/revoked approval; Back/reload and Business change | FR-159, FR-158; `src/app/(pm)/growth/strategy/page.jsx`; locally verified beta; [phase evidence](roadmap/marketing/PHASE-STRATEGY-2026-09-06.md) |
| `/growth/paid-media` | Marketing Paid Media | BusinessShell → Marketing / Paid Media | Owner projections for campaign, operations, integration and verified Commerce revenue; paid provider metrics remain null and unavailable | Business growth visibility; loading, empty, failure, unavailable and unknown source states; no provider or CRM audience call | FR-185; `src/app/(pm)/growth/paid-media/page.jsx`; locally verified beta; [FR-185 contract](domains/marketing/features/FR-185-broadcast-planning-intent.md) |
| `/growth/broadcast` | Marketing Broadcast Planning | BusinessShell → Marketing / Broadcast | Backend/current-UI milestone for durable PLANNING intents with strict content, LINE account, consent and unavailable audience references; append-only revisions and archive | API owner create/revise/archive with Business scope and CAS; picker/detail UI follow-up remains; stale references, unavailable audience and dispatch stay visible | FR-185; `src/app/(pm)/growth/broadcast/page.jsx`; API locally verified beta, picker/detail UI pending; [FR-185 contract](domains/marketing/features/FR-185-broadcast-planning-intent.md) |
| `/growth/ask-marketing` | Ask Marketing | BusinessShell → Marketing / Ask Marketing | Deterministic read-only overview, ROAS and fatigue question states over owner DTOs; unsupported questions return unavailable | Business growth visibility; loading, error, unknown and unavailable; no LLM, provider, CRM audience or send action | FR-185; `src/app/(pm)/growth/ask-marketing/page.jsx`; locally verified beta; [FR-185 contract](domains/marketing/features/FR-185-broadcast-planning-intent.md) |
| `/growth/line-sales` | Executive LINE OA Sales Dashboard | BusinessShell → Marketing; linked from Marketing Dashboard | Weekly verified Commerce revenue, refund/pending/order summary and aggregate CRM follow-up health; Ads, lead attribution and call outcomes stay unavailable | Business-scoped read; week selector; source-specific ready/unavailable/unknown states; CRM health is a live snapshot, not historical weekly data | FR-278; `src/app/(pm)/growth/line-sales/page.jsx`; local implementation and focused tests; [FR-278](requirements/FR-278.md) |
| `/growth/insights` | Marketing Insights | BusinessShell → Marketing (URL only; no Insights navigation entry until data exists) | Brand selector, date presets and Overview / Results / Content tabs over one snapshot, with CSV export per metric; in this release the page reports that Insights is not available because `/api/insights/*` return 503 `INSIGHTS_NOT_CONFIGURED` | Signed-in; every binding re-authorized by Business visibility plus the `growth` domain; loading, not-configured, error | FR-275; `src/app/(pm)/growth/insights/page.jsx`; route tests with synthetic fixtures; no reporting source, browser proof with data or navigation entry (TASK-ZAI-124) |

The [approved 100-screen inventory](change-requests/marketing/MARKETING-INTERFACE-INVENTORY.md)
is a design inventory. These native routes implement the Strategy and FR-185
planning/read slices; Campaigns and Content are the native slices described
below; other Marketing screens remain planned, and automated team/provider activation
is not implied by human review and channel intent fields.

### Marketing Campaign slice (locally verified beta)

| Route | Interface | Native behavior | Authority and states | Trace |
|---|---|---|---|---|
| `/growth/campaigns` | MKT-UI-006 | Scoped list/board, search and phase filter | Growth visibility, bounded results, loading/empty/error | FR-160 |
| `/growth/campaigns/new` | MKT-UI-076 | New initiative plus versioned Strategy brief | Active Business owner; validation and atomic save | FR-160 |
| `/growth/campaigns/[initiativeId]` | MKT-UI-007–011 | Brief, Plan, Timeline, Results, Decisions in one URL tab bar | Exact Business/initiative; receipt-bound PM data; absent metrics unavailable; owner writes with CAS | FR-160 |

[Campaign contract](domains/marketing/features/FR-160-campaign-initiatives.md) and [local phase evidence](roadmap/marketing/PHASE-CAMPAIGNS-2026-09-06.md).
Version diff: adds three native route shapes covering seven approved interfaces;
provider measurements and automated Team refinement remain separately tracked.

### Marketing Content and Creative slice (locally verified beta)

| Route | Interface | Native behavior | Authority and states | Trace |
|---|---|---|---|---|
| `/growth/content` | MKT-UI-016/017/018 | Briefs, Production and Library in one URL tab bar; real PM task projection and current approved outputs | Growth visibility; loading/empty/error/truncated; rights and source readiness | FR-157 |
| `/growth/content/new` | MKT-UI-077 | Creative intent, channel and format, declared rights, optional source file and production task | Business owner; validated scoped choices; incomplete/unavailable references | FR-157 |
| `/growth/content/briefs/[briefId]` | MKT-UI-058 | Immutable versions, independent review, exact approval/rejection/revocation and archive | Exact Business; owner writes with CAS; stale/hash mismatch and archive conflicts | FR-157 |
| `/growth/content/assets/[assetId]` | MKT-UI-059 | One immutable output version, source/rights/review evidence and current usability | Scoped read; historical, expired, revoked and unavailable source states | FR-157 |

[Content contract](domains/marketing/features/FR-157-content-creative.md) and
[phase evidence](roadmap/marketing/PHASE-CONTENT-2026-09-06.md).
The asset route uses a Content revision id. Source files and production tasks retain
their owning Files/PM identities. Human review does not activate Team agents or publishing.

### Marketing Operations slice (locally verified beta)

| Route | Interface | Native behavior | Authority and states | Trace |
|---|---|---|---|---|
| `/growth/operations` | MKT-UI-044–047 | Intake, Calendar, Approvals and Handoffs in one URL tab bar over one aggregate DTO | Growth visibility; source state is explicit; PM/owner projections stay read-only | FR-162 |
| `/growth/operations/new` | MKT-UI-082 | Business-scoped Intake request form with capability, objective, required date, evidence and owner reference | Business owner; strict validation, audit and CAS on later edits | FR-162 |
| `/growth/operations/intake/[intakeId]` | MKT-UI-069 | Intake detail, edit and archive with exact Business identity guard | Owner writes with expectedVersion; stale and archived states remain visible | FR-162 |
| `/growth/operations/handoffs/[handoffId]` | MKT-UI-070 | Validated owner receipt and PM roadmap detail | Read-only; unavailable/partial owner evidence is distinct | FR-162 |

[Operations contract](domains/marketing/features/FR-162-operations-coordination.md). Calendar reads the PM roadmap owner port; Marketing does not create duplicate work, conversations, stock or provider actions.

## 4. Runtime registry reconciliation

The source registry has a shell slot plus operational domains. Counts are stated
explicitly so “domain count” cannot silently mix the two concepts:

| Count | Current value | Source interpretation |
|---|---:|---|
| Source `DOMAINS` entries | 17 | `business-home` plus sixteen operational domains |
| Operational domain keys | 17 | `restaurant`, `commerce`, `customer`, `market`, `growth`, `operations`, `people`, `projects`, `assets`, `line-oa`, `inventory`, `warehouse`, `procurement`, `platform`, `scm`, `crm` and `knowledge` (FR-214) |
| Business Home shell slots | 1 | `business-home`, `/overview`, always visible, not an operational domain |
| Source sub-domain entries | 56 | includes Business Home Dashboard |
| Operational sub-domain entries | 55 | excludes Business Home Dashboard |
| Projects & Work sub-domain entries | 8 | includes Files and excludes Business Home |
| Asset Management navigation entries | 4 | Dashboard, Receiving, Register and Scanner |
| LINE OA Studio navigation entries | 8 | Dashboard, Projects & Accounts, Design Studio, Live CRM, Connections, Templates, Team and Settings; LINE registry editing lives in Projects (main 2a1b6a81) |
| Marketing (`growth`) navigation entries | 5 | Dashboard, Strategy, Campaigns, Content & Creative and Operations (FR-157..162); the three FR-185 routes remain direct planning/read surfaces |
| Warehouse (`inventory`) navigation entries | 1 | Dashboard (FR-154, FR-155) |
| Commerce navigation entries | 2 | Dashboard and Orders (FR-162, FR-163) |
| Procurement navigation entries | 2 | Dashboard and Purchase Orders (FR-164, FR-165) |
| Platform navigation entries | 9 | Dashboard and Settings intentionally share `/settings` |

The marker at the top of this document is the published operational count. The
preflight check derives it from `src/config/domains.js` and fails if it drifts.
Reserved `soon` entries are navigation slots, not delivered product modules.

## 5. Shared interface-state contract

The registry uses these states consistently; individual rows identify the states
that materially apply to that surface.

| State | Meaning | Required behavior |
|---|---|---|
| `AUTH_REQUIRED` | trusted viewer/session is absent | route to EntryShell `/login`; do not query protected scope first |
| `BUSINESS_REQUIRED` | viewer has no selected authorized Business | route to BusinessRoutingShell `/businesses` |
| `READY` | scope and resource authorization succeeded | mount the declared shell and render content |
| `FORBIDDEN` | viewer lacks the required Business/domain/resource authority | fail closed; do not disclose cross-scope existence |
| `NOT_FOUND` | route/resource does not exist or is intentionally indistinguishable from unauthorized | render a non-enumerating not-found state |
| `LOADING` | async read is in flight | use the shared loading primitive; preserve shell boundary |
| `EMPTY` | authorized read returned no records | explain the empty state and expose the valid next action |
| `ERROR` | known read/write failure | show safe error, retry where possible, never report success on manager failure |
| `OFFLINE` | local-first runtime has no network | retain local behavior; label unavailable external capabilities explicitly |
| `PARTIAL` / `TRUNCATED` | bounded read cannot show the complete window | disclose section and limit; link to the owning detailed surface |

Presentation tokens and component accessibility rules remain in
[UI-DESIGN-SYSTEM.md](UI-DESIGN-SYSTEM.md); this table defines only interface-level
state obligations.

## 6. Verification and maintenance contract

Before adding or changing a page route:

1. declare the requirement/spec/test anchors in the source file;
2. add or update exactly one interface row here, including status and states;
3. update the owning route/domain/feature authority when its meaning changes;
4. run `npm run govern`, which regenerates graph projections and checks semantic
   route/API/interface parity;
5. run the relevant tests and `npm run verify` before calling the surface complete.

The current route evidence is:

| Evidence | Current value | Check |
|---|---:|---|
| `src/app/**/page.jsx` | 98 page routes | preflight compares every derived URL to this registry |
| `src/config/domains.js` | 16 operational domains, 55 operational sub-domains, 1 Business Home slot | preflight compares the control marker to the source registry |
| UI status | per-row, not a global completion claim | local implementation does not imply production provider/cutover readiness |

## 7. Out of scope

- API endpoint definitions, request/response schemas and secret-management
  lifecycle contracts (see [Appendix A](appendices/A-api-spec.md)).
- global FR/code/test coverage counts (see generated [FEATURE-MAP.md](FEATURE-MAP.md)
  and [TRACE.md](TRACE.md)).
- navigation redesign, new execution modes, new persistence aggregates or
  production identity/provider activation.
- historical change DAGs and owner follow-up ledgers; use CR/ADR/RCA documents.

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.46.1b | 2026-11-17 | candidate | Reconcile recipes with ADR-119 pricing removal; 119 page routes and 59 operational subdomain entries | working-tree | Codex |
| 1.46.0b | 2026-11-10 | candidate | Add `/inventory/recipes` for FR-156 recipe management; page routes 119 -> 120 | working-tree | Codex Luna |
| 1.43.1b | 2026-10-30 | candidate | Link the 117-route UI dimensional atlas as a derived schematic companion; route authority unchanged | working-tree | Codex |
| 1.40.0b | 2026-10-05 | candidate | Add the FR-278 `/growth/line-sales` executive dashboard; 116 page routes | working-tree | Codex |
| 1.39.0b | 2026-09-27 | candidate | Add the FR-275 `/growth/insights` page; 115 page routes | working-tree | Claude Opus 5.5 (MC0) |
| 1.38.0b | 2026-09-24 | candidate | Retire Edge and harness pairing routes, describe the PRP LocalWorker API-key flow, and reconcile to 114 page routes | working-tree | RWANG |
| 1.36.0b | 2026-09-19 | candidate | Reconcile Documents & Intake with the FR-254 Knowledge Console route and navigation; 115 page routes and 59 operational subdomain entries | working-tree | RWANG |
| 1.35.0b | 2026-09-19 | candidate | Compose FR-254 Knowledge Console route and navigation with the newer PM inventory baseline; retain 114 page routes and record 58 operational subdomain entries | 2bd61b49 | RWANG |
| 1.34.0b | 2026-09-17 | candidate | Describe implemented owner forms, scoped pickers, review/reconciliation and modal/refusal states; retain 113 page routes and separate hosted release evidence | 052821a7 + 892f23f3 | RWANG |
| 1.33.0b | 2026-09-17 | candidate | Register FR-252 Project Features list/detail route and states; preserve Pricing and Domain routes, 113 page routes | 052821a7 + 892f23f3 | RWANG |
| 1.32.0b | 2026-09-17 | candidate | FR-254 Knowledge console route and navigation; 112 pages and 57 subdomain entries; compose the approved Console with the production baseline | working-tree | RWANG |
| 1.27.0b | 2026-09-14 | candidate | Added the knowledge gap report page `/knowledge/gap-report` (FR-237, ADR-090 D7); page routes 107 -> 108 | working-tree | Claude Sonnet 5 |
| 1.26.0b | 2026-09-14 | candidate | Added the LINE FAQ candidates review page `/knowledge/candidates` (FR-236, ADR-090 D6), the third Knowledge (GKS) sub-item; page routes 106 -> 107, operational subdomain entries 55 -> 56 | working-tree | Claude Sonnet 5 |
| 1.23.0b | 2026-09-13 | active | Added the Knowledge (GKS) domain (FR-214, ADR-085) with its Dashboard `/knowledge` and the Data Pipeline Map `/knowledge/data-pipeline` (FR-213); page routes 102 -> 104, operational domain keys 15 -> 16, operational subdomain entries 53 -> 55 | working-tree | Claude Opus 5 |
| 1.22.0b | 2026-09-13 | active | Added the Import tab `/inventory/catalog-intake` (FR-208 / FR-209, ADR-084), the seventh Inventory tab; page routes 101 -> 102, operational subdomain entries 52 -> 53 | working-tree | Claude Opus 5 |
| 1.21.0b | 2026-09-13 | active | Added the SKU detail page `/inventory/products/[productId]` (FR-203 identifier desk, FR-204 unit-conversion desk; reached from the Dashboard, not a tab); page routes 100 -> 101, operational subdomain entries unchanged | working-tree | Claude Opus 5 |
| 1.20.0b | 2026-09-13 | active | Added the sixth Inventory tab `/inventory/hygiene` (FR-206 catalogue hygiene report, the FR-205 lifecycle/merge desk and the FR-207 replenishment card, ADR-083); page routes 99 -> 100, operational subdomain entries 51 -> 52 | working-tree | Claude Fable 5.1 |
| 1.18.0b | 2026-09-11 | candidate | FR-185: registered Paid Media, Broadcast Planning and Ask Marketing read/planning surfaces; page-route marker reconciled to 98 while direct routes remain outside the domain navigation count | working-tree | RWANG |
| 1.16.0b | 2026-09-11 | candidate | FR-186/FR-183: registered the Billing and tax documents page and POS checkout page; page-route marker reconciled to 90 while the existing operational domain counts remain unchanged | working-tree | RWANG |
| 1.16.0b | 2026-09-11 | candidate | FR-165: Goods Receipts registry, intake and printable detail under Procurement; 88 → 89 pages | working-tree | RWANG |
| 1.15.1b | 2026-09-10 | candidate | Reconciled the canonical Rich Menu deep link and corrected the compatibility route behavior in the LINE OA operations inventory | working-tree | RWANG |
| 1.15.0b | 2026-09-10 | candidate | Removed the duplicate LINE OA Integrations navigation entry and recorded Business-scoped Group/User registry editing under Projects; the old URL remains a compatibility redirect | working-tree | RWANG |
| 1.9.0b | 2026-09-06 | candidate | Reconcile Warehouse and Marketing after Server relocation; 70 pages and 35 operational navigation entries | See git history | RWANG |
| 1.10.0b | 2026-09-07 | candidate | Register the LineCRM-MCP workspace route from main and reconcile the inventory to 71 page routes | See git history | RWANG |
| 1.12.0b | 2026-09-07 | candidate | Registered LINE OA Integrations & AI (`/line-oa/integrations`) from main and reconciled the marker to 84 page routes and 45 operational sub-domain entries | working-tree | RWANG |
| 1.11.0b | 2026-09-07 | candidate | Registered the CRM Sales Tasks page (`/customer/sales-tasks`, FR-161, ADR-064) and reconciled the marker to 72 page routes and 36 operational sub-domain entries | working-tree | Claude Fable 5.1 |
| 1.13.0b | 2026-09-07 | candidate | Registered the live `procurement` domain (FR-164, FR-165, ADR-066) with its Dashboard and Purchase Orders console; reconciled the marker to 76 page routes, 12 operational domains and 39 operational sub-domain entries, and the §4 table to the live registry | working-tree | Claude Fable 5.1 |
| 1.12.0b | 2026-09-07 | candidate | Registered the Commerce Dashboard and Orders console (§3.2b, `/commerce`, `/commerce/orders`, FR-166, FR-163, ADR-065); marker reconciled to 74 page routes and 37 operational sub-domain entries | working-tree | Claude Fable 5.1 |
| 1.8.0b | 2026-09-06 | candidate | Add four Content routes covering six interfaces; reconcile 69 pages and 34 operational navigation entries | See git history | RWANG |
| 1.5.0b | 2026-09-05 | beta | Registered the reserved `line-oa` domain slot (FR-146, ADR-060); reconciled the marker to 10 operational domains and 30 sub-domain entries; page routes unchanged at 56 | working-tree | Claude Fable 5.1 |
| 1.4.0b | 2026-09-02 | beta | Added operational Asset Receiving and updated the dashboard/template boundaries; 56 page routes, 9 domains and 29 sub-domain entries | working-tree | RWANG |
| 1.3.0b | 2026-09-02 | candidate | Registered the guarded Asset Management foundation dashboard and reconciled the source registry to 55 page routes, 9 operational domains and 29 operational sub-domain entries; Receiving/Register and provider-backed adapters remain explicitly unavailable | working-tree | Codex |
| 1.2.2b | 2026-08-29 | candidate | Registered the FR-120 Self-Serve Signup screen — before it no unauthenticated visitor could create an account, which also meant no new person could be invited, since an invite needs a Person to attach to — restated `/login` as having two ways out rather than one, and reconciled the marker to 50 page routes | working-tree | ATHER |
| 1.2.1b | 2026-08-29 | candidate | Registered the FR-104 Password Reset Redemption screen — the consume leg had a route and no screen, so a minted token had nowhere to be spent — restated `/login`'s reveal and opt-in persistent session (AC-046-15), and reconciled the marker to 49 page routes | working-tree | ATHER |
| 1.2.0b | 2026-08-20 | candidate | Registered the FR-091 CRM Dashboard and Inbox, the first reader surface over the LINE ingress, and reconciled the counts to 41 page routes / 23 subdomain entries | working-tree | ATHER |
| 1.1.0b | 2026-08-18 | candidate | Added the FR-078 Customer Duplicate Review interface and reconciled the page/domain counts to the live registry | working-tree | ATHER |
| 1.0.0b | 2026-08-18 | candidate | Executed CR-007: bounded the document to a canonical UI registry, reconciled 37 routes and explicit Business Home/domain counts, and added machine-checkable evidence | working-tree | ATHER |
| 0.4.0 | 2026-08-14 | beta | FR-044/FR-046 shell boundary inventory before normalization | historical | ATHER |


## LINE OA operations (ADR-061)

| Route | Surface | Scope | Behavior |
|---|---|---|---|
| `/line-oa` | Account setup, execution policy and jobs | Business visibility; publishing requires owner/publisher | CLOUD default or Private Runtime (PRP LocalWorker) using the Business API key, explicit external model consent, credential readiness, enable/disable, job status and uncertain-send acknowledgement. |
| `/line-oa/projects` | LINE OA Projects & Accounts | Business visibility | View/manage LINE OA accounts plus the Business-scoped Group/User registry; account connection writes stay in the Connections flow. |
| `/line-oa/design-studio` | LINE OA Design Studio | Business visibility | Visual designer for Rich Menus, LIFF Apps, Flex Messages, and quick reply templates with live mobile preview. |
| `/line-oa/rich-menus` | Rich Menu compatibility entry (FR-151, FR-152) | Business visibility | Redirects to the canonical `/line-oa/design-studio?tool=rich-menu` workspace; the versioned menu editor and publish-job ledger have one Studio owner. |
| `/line-oa/live-crm` | LINE OA Live CRM & Chat | Business visibility | Real-time chat workspace, multi-agent inbox, customer profiling, and conversation threading. |
| `/line-oa/connections` | LINE OA Connections & API key | Business visibility | Manage LINE OA channel credentials, webhook registration and connection readiness. Configure the Business's model-provider API key, including PRP LocalWorker, under `/line-oa` (FR-266). The former `/line-oa/edge-connection` path redirects here. |
| `/line-oa/integrations` | Compatibility entry | Business visibility | Redirects to Platform Integrations; LINE account, webhook and registry editing is owned by LINE OA Studio. |
| `/line-oa/templates` | LINE Message & Component Templates | Business visibility | Pre-built templates library for flex bubble, carousel, card, and rich menu configurations. |
| `/line-oa/team` | LINE Studio Team & RBAC | Business visibility | Member permissions, publisher roles, access policies, and operator audit trail. |
| `/line-oa/settings` | LINE Studio Settings | Business visibility | Read-only account status and links to the account's Connections page and Platform model metadata surfaces; no duplicate credential/webhook writer. |

Version diff 1.5.0b → 1.6.0b: add the two Marketing routes and distinguish implemented Strategy from the full approved mockup inventory.

Version diff 1.7.0b → 1.8.0b: Content adds four route shapes and one navigation entry; six interfaces remain bounded by the FR-157 phase evidence.

Version diff 1.8.0b → 1.9.0b: preserve Warehouse and Marketing in the Server monorepo; enumerate 70 page routes, 11 operational domains and 35 navigation entries.

Version diff 1.18.0b → 1.19.0b: add the approved Stocktake desk and reconcile the enumerated 99 pages / 51 operational entries.

Version diff 1.24.0b → 1.25.0b (2026-09-14): add `/roadmap`, the 30-day signed-in preview of the programme roadmap (FR-241, ADR-092); 106 page routes.

Version diff 1.27.0b → 1.28.0b (2026-09-16): add `/control/errors`, the operator error list (FR-247, ADR-095); 109 page routes.

Version diff 1.28.0b → 1.29.0b (2026-09-16): add `/control/usage`, the operator feature-usage breakdown (FR-248, FR-249, ADR-095); 110 page routes.

Version diff 1.29.0b → 1.30.0b (2026-09-16): compose the approved PM hierarchical navigation inventory with main's usage breakdown route; preserve both route sets.

Version diff 1.30.0b → 1.31.0b (2026-09-16): reconcile the enumerated inventory marker to 111 page routes and 57 operational sub-domain entries, and bound `/knowledge/documents` to the existing Text/Markdown admission path with explicit local/unavailable states.

Version diff 1.30.0b → 1.32.0b (2026-09-17): register the owner-approved FR-251 Project-only Execution Domains route and its states; reconcile the stale 1.28.0b document-control cell. Enumerate 111 page routes. Local API, browser and build gates passed; hosted CI and release remain separate evidence in PR443.
