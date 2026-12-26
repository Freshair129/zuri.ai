# SITEMAP — V2 Domain Navigation (V1-style, Business-bound)

| Field | Value |
|-------|-------|
| **Version** | 0.11.0b |
| **Status** | Accepted |
| **Author** | Claude |
| **Date** | 2026-12-25 |
| **Relates to** | ADR-011 (context-bar and Business scope ceiling — authoritative), ADR-055, ADR-060 (LINE OA Studio — local implementation slices), ADR-008, ADR-003, ADR-006, FR-020, FR-039, FR-133, PARITY-INVENTORY.md, ROUTES-SITEMAP.md |

Adopts V1's information architecture — **top-level = domain, sidebar = the domain's
sub-features, with an explicit root contract per domain** — and binds it to V2's new
**Business** layer, adding a **second bar under the current topbar** for the domains.

> **Scope presentation & entry flow moved to [ADR-011](decisions/ADR-011-CONTEXT-BAR-AND-BUSINESS-SCOPE-CEILING.md).**
> This document is the authoritative **domain → sub-domain map** (§3) and business-binding
> rules (§4). How Tier-1 scope is *labelled and anchored* (the dual ERP⇄PM lens) and what the
> user lands on (`login → RBAC → Home → Business Overview`) are defined there; §1–§2 below show
> the ERP-lens default.

> **Accepted entry amendment:** ADR-015 / FR-044 defines the pre-shell journey as
> `Landing (/) → credential Login (/login) → Business Routing (/businesses) →
> BusinessShell (/overview)`. The route boundary and Business Routing proof remain
> authoritative; FR-046 / ADR-017 now provide the implemented `PersonCredential` and
> signed-session authentication boundary. The old demo-login wording below is retained
> only in historical decision records.

> **Approved next entry amendment:** ADR-027 / FR-066/067 adds `Profile` before any
> operating scope. A Profile-only member may remain in `/waiting-room`, accept a
> Workspace invitation, or open top-level `/workspaces` without creating Tenant,
> Business, Space or Project. Business Routing remains the gate before BusinessShell;
> this is a documentation target and is not yet runtime behavior.

> **Approved Projects & Work amendment (FR-250 / ADR-096, 2026-09-16):**
> the existing `projects` domain is labelled Projects & Work. Its sidebar selects
> six logical modules; module-local tabs select the existing Business or authorized
> Project views. The updated sections 3 and 5.1 below supersede the older
> Development label and project-tab examples retained elsewhere in this document.
> Business remains the scope ceiling. Domain keys, grants and URLs are unchanged.
> Implementation evidence is recorded in the
> [FR-250 note](domains/project-manager/features/FR-250-hierarchical-project-navigation.md).

> **Approved mobile amendment (FR-299 / [ADR-125](decisions/ADR-125-MOBILE-APP-SHELL-BELOW-768PX.md), 2026-12-22; implemented on `main`, not verified on a real phone):**
> below 768px only, one 56px header, a labelled bottom navigation and a "เมนู"
> sheet replace the context bar, domain bar, breadcrumb and sidebar rail, and a
> Business-only switch sheet is allowed. Section 2.1 gives the rules. The domain
> map, URLs and grants below are unchanged.

## 1. The three navigation tiers

```
Tier 1  Context    Portfolio → Tenant → Business  (Workspace → Organization → Business in UI; shell stops here)
Tier 2  Domain     Business Home · Commerce · CRM · Market Intelligence · Marketing ·
                   HR / People · Asset Management · LINE OA Studio · Development · Platform
                   (a NEW bar under the topbar; the set is BOUND to the Business)
Tier 3  Sub-domain the active domain's sidebar; each domain defines its own root contract
```

### 1.1 Stable product-domain IDs

The route key and display label are projections. They are not foreign keys for
execution plans, tags or authorization. The IDs below are the stable product
domain identities used by FR-070.

| Product domain ID | Route key | Display label | Execution role |
|---|---|---|---|
| `DOM-BUSINESS-HOME` | `business-home` | Business Home | non-owning cross-domain shell projection |
| `DOM-COMMERCE` | `commerce` | Commerce | commerce, products, orders and B2B/wholesale |
| `DOM-CRM` | `customer` | CRM | customer/account/person context |
| `DOM-MARKET-INTELLIGENCE` | `market` | Market Intelligence | translated external market state and derived market intelligence |
| `DOM-MARKETING` | `growth` | Marketing | campaigns, channels and KPI outcomes |
| `DOM-OPERATIONS` | `operations` | Operations | operating periods, processes and SLA outcomes |
| `DOM-PEOPLE` | `people` | HR / People | workforce and accountable Human context |
| `DOM-ASSET-MANAGEMENT` | `assets` | Asset Management | physical asset identity, intake, custody, location and allocation |
| `DOM-LINE-OA-STUDIO` | `line-oa` | LINE OA Studio | design, publication and operation of LINE Official Accounts, several per Business (ADR-060; local implementation slices are wired) |
| `DOM-INVENTORY` | `inventory` | Warehouse | catalogue identity, the stock ledger (lots, serial units, FEFO) and recipes / BOM (FR-154..156; labelled Warehouse because a Project's Inventory tab shares the screen) |
| `DOM-PROCUREMENT` | `procurement` | Procurement | suppliers, purchase orders and goods receipts that post into the Warehouse ledger (FR-164, FR-165, ADR-066) |
| `DOM-DEVELOPMENT` | `projects` | Projects & Work | Project and execution-plan views |
| `DOM-PLATFORM` | `platform` | Platform | configuration, identity, audit and system capabilities |

Changing a label or route key does not change the product domain ID. A domain
ID is not a technical charter owner; the technical owner is carried separately
as `technicalOwnerDomainId` (FR-070).

- **Context is chosen on pages, not dropdowns.** The Base Context Bar exposes exactly Workspace,
  Organization, and Business. Schema Workspace and Project are module-local resources: they do not
  appear as shell selectors, breadcrumb switchers, or sidebar parents.
- **Business binds the domain bar.** A Business exposes only the domains it has enabled
  through the applicable visibility and capability rules; for example, `physicalStock`
  gates Warehouse within SCM. Reserved Operations stays hidden for every Business
  until future scope is selected. The per-business module registry remains deferred.
- **Domain root is explicit.** Each domain opens its own first sub-domain. Reserved
  domains keep their `Dashboard` as the first sub-domain. A domain label in the sidebar
  is context text, not a navigation target.
- **Operations reservation amendment (owner, 2026-10-29).** The `operations`
  registry key and reserved Dashboard remain available for future scope, while
  its standalone slot is hidden from the domain bar. This presentation choice
  changes no grants, domain identities, data, Marketing Operations, or the PM
  `OPERATIONS` execution mode.
- **Amended by FR-060 (2026-08-17).** `/overview` is no longer Development's root. It
  became the **Business Home** Dashboard — a shell-level, cross-domain slot placed first
  in the bar — because it already rendered Business strategy and per-domain health while
  nominally belonging to Development. Development now roots at `/projects`. Business Home
  is `alwaysVisible`: it is the Business's landing surface, so it is not gated on
  `Membership.domainKeysJson` the way a capability domain is.
- **URLs never carry scope (ADR-006).** Business/workspace are ambient (selection pages →
  cookie/context), not the path — so `/commerce/inventory`, never `/business/{id}/commerce/...`.
  Switching Business keeps you on the same domain+sub-domain where it exists.

## 2. Layout — two bars

```
┌──────────────────────────────────────────────────────────────┐
│ Zuri   Workspace › Organization › Business    ERP · PM   ⌘K   ◐   👤 │  Base Context Bar — exactly 3 levels
├──────────────────────────────────────────────────────────────┤     (no Space or Project selector)
│ Business Home  Commerce  CRM  Market Intelligence  Marketing  HR / People  Asset Management  LINE OA Studio  Development · Platform │  Domain bar (Tier 2, per-business)
├──────────────────────────────────────────────────────────────┤
│ 🏠  Workspace › Organization › Business › PRJ-x › Files          │  Breadcrumb — context plus opened resource
├───────────────┬──────────────────────────────────────────────┤
│   Overview    │                                                │
│   Projects    │              content                          │  Sidebar (Tier 3: Development only)
└───────────────┴──────────────────────────────────────────────┘
```

```mermaid
flowchart TD
  B[Business: The V School] --> D1[Commerce]
  B --> D2[CRM]
  B --> D2b[Market Intelligence]
  B --> D3[Marketing]
  B --> D4[Operations]
  B --> D5[HR / People]
  B --> D5b[Asset Management]
  B --> D5c[LINE OA Studio]
  B --> D6[Development]
  B --> D7[Platform]
  D1 --> C0["Dashboard (always #1)"]
  D1 --> C1[POS] --> C2[Inventory] --> C3[Products] --> C4[Invoices] --> C5[Delivery] --> C6[Procurement]
```

## 2.1 Layout below 768px (FR-299, ADR-125)

| Place | Content |
|---|---|
| Header, 56px | Business name (switch sheet) · search · notifications |
| Content | page title and the domain's local tabs, then content |
| Bottom bar | `หน้าหลัก` first · up to three granted domains · `เมนู` last |
| `เมนู` sheet | every other granted domain (same groups), profile, sign-out |

The middle slots follow the fixed priority `commerce`, `inventory`, `projects`,
`customer`, `procurement`, after grant and capability filtering. There is no
user pinning. The switch sheet lists Businesses in the current Organization and
links to the Business picker; it keeps the current page only when the target
Business offers it to the viewer.

## 2.2 Tablet POS, 768px to 1279px (FR-300, ADR-125 D8)

On `/commerce/pos` only: one compact header, an icon rail holding the same items
as the phone bottom bar, and a menu drawer with the domain bar entries, the
current section menu, command search, Business context and picker, lens,
Roadmap (operator only), language, profile and sign-out. Every other page and
width keeps the layouts above.

## 2.3 POS screen lock (FR-301, ADR-127)

`/commerce/pos/lock` is the OWNER's screen-lock and staff PIN page, reached from
the profile page's PIN card. The lock screen is an overlay, not a route. A PIN
unlock reaches only `/commerce/pos` and `/commerce/orders/**`.

## 2b. Navigation journey & selection-by-page

Selection happens on **pages**, never in a topbar dropdown. The Base Context Bar and breadcrumb
show only `Workspace > Organization > Business`; an opened Project is a resource, not a selectable
shell scope. The active lens changes labels, never identity or isolation.

| # | Page | How you pick the next scope (no dropdown) | Breadcrumb |
|---|---|---|---|
| 0 | `/login` | auth + RBAC (who sees which businesses/domains) | — |
| 1 | **`/` Home** | cards → pick / create **Company** | 🏠 หน้าแรก |
| 2 | Home (company chosen) | cards → pick / create **Business** | 🏠 › ABC |
| 3 | **`/overview` Business Overview** | domain bar → pick a **domain** | 🏠 › ABC › ภาพรวม |
| 4 | **`/overview`… domain home** | sidebar → **sub-domain** | 🏠 › ABC › Overview |
| 5 | **`/projects` (list)** | open a Project resource | 🏠 › Workspace › Organization › Business › Projects |
| 6 | **`/projects/{id}`** | tabs → work view | 🏠 › Workspace › Organization › Business › PRJ-x |
| 7 | **`/projects/{id}/inventory`** | — (Project Inventory read model) | 🏠 › Workspace › Organization › Business › PRJ-x › Inventory |
| 8 | **`/projects/{id}/files`** | — (leaf) | 🏠 › Workspace › Organization › Business › PRJ-x › Files |

- **Accepted FR-044 route contract:** `/` is minimal Landing,
  `/login` is credential Login, `/businesses` is Business Routing, and `/overview` is the
  guarded BusinessShell. Business Routing is shown even for one visible Business; no final
  shell chrome renders before selection. Historical rows above remain for traceability only.
- **Profile-first target (ADR-027):** `/onboarding/profile` completes the Person
  Profile; `/waiting-room` is valid with no Business access; `/workspaces` is the
  top-level collaboration Workspace backed by Portfolio. A Profile or Workspace
  membership never bypasses the Business authorization gate.
- **The context bar is the shell boundary.** To change Workspace, Organization, or Business, return
  to Home. Project navigation stays in Development.
- **Desktop sidebar is always labelled.** It exposes the active domain's sub-domains without hover;
  icon-only presentation is reserved for the mobile breakpoint. Below 768px there is no
  rail at all (ADR-125, section 2.1).
- **Adaptive (FR-020).** A single visible context level may be shown as static identity, but the
  Base Context Bar never gains a fourth Space or Project level.
- Single-business owners effectively land on their Business Overview; multi-business owners pass
  through Home each time they switch — the ERP "pick your company" gesture. Overview never
  substitutes a portfolio/group roll-up for the selected Business.

### Project ownership versus Space context

Inside Development, a Project is owned directly by its Business. The schema
`Workspace` entity is displayed as **Space** and is only a grouping context:

```text
Business
  └─ Development
      └─ Space (schema Workspace)
          └─ Project
```

Project detail pages show `Business > Development > Project` as the primary
context and `Space: <code>` as secondary metadata. Portfolio/tenant shared
Projects may remain ownerless and are never included in a Business Overview.

## 3. Domain → sub-domain map (V2)

Legend: **lift** = reuse V1 UI per ADR-003 · **rebuild** = V1 defect, rebuild in V2 ·
**new** = V2-only (V1 never had workspace/business/project/product/B2B).

### Commerce — การค้า/ขาย  *(V1: commerce)*
1. **Dashboard** — ยอดขายวันนี้ · ออเดอร์ค้าง · สต็อกต่ำ *(new dashboard over lifted data)*
2. หน้าร้าน / POS — cashier *(lift)*
3. สินค้า / Products — catalog *(new)*
4. คลังสินค้า / Inventory — stock · lots · movements *(lift)*
5. วัตถุดิบ / Ingredients *(lift)*
6. ใบเสร็จ·ใบแจ้งหนี้ / Invoices *(lift)*
7. จัดส่ง / Delivery — zones · drivers *(lift, later)*
8. จัดซื้อ·รับของ / Procurement — GRN *(lift)*
9. B2B / ขายส่ง — quotes → orders *(new; B2B_SALES execution mode feeds here)*

### Customer — ลูกค้า  *(V1: customer — deepest PII surface)*
1. **Dashboard** — ลูกค้าใหม่ · active · สถานะ PDPA
2. CRM 360 *(lift)*
3. Leads *(lift)*
4. Segments *(lift)*
5. Inbox — LINE · Facebook *(rebuild — per-tenant routing; runs through the P3 identity gate)*
6. Consent · PDPA — the only consent writer *(lift; erase-revoke wired to FR-022)*
7. Notifications *(lift)*

### Market Intelligence — ข่าวกรองตลาด *(new — route key `market`, DOM-MARKET-INTELLIGENCE)*
1. **Dashboard** — translated external market state and derived intelligence, with source
   lineage and confidence, for another domain or a Human to act on

Market Intelligence owns no raw provider ingestion (Integration's job) and no canonical
Product/Brand/Category identity (Knowledge/GKS's job); it consumes eligible raw-record
references through a translation contract and surfaces the result here. Only the Dashboard
sub-domain is implemented today; further sub-domains remain declared information
architecture until their own FR lands.

### Marketing — การตลาด (DOM-MARKETING, existing route/RBAC key growth)

The user-approved [Marketing design](change-requests/CR-018-MARKETING-DOMAIN-DESIGN.md)
replaces this section's retired lifting proposal (ADR-024).

1. **Dashboard** — `/growth`: real Strategy plan summaries; provider measurements remain unavailable until source-reader activation.
2. **Strategy** — `/growth/strategy`: Situation, Objectives, Plans and Scenarios tabs; immutable revisions, independent reviews, decisions and PM preview/receipt sections (FR-159, FR-158).

The full approved target additionally includes Campaigns, Paid Media, Content,
Social, Partners, Live, Website, SEO, Analytics, Operations and Team. Their
[view/tab inventory](change-requests/marketing/MARKETING-NAVIGATION-VIEWS.md) stays
planned until each owner contract and functional UI exists. Meta Ads, TikTok Ads,
Instagram, GA4 and SEO in a draft are channel intent, not connected accounts.

### Operations — ปฏิบัติการ (reserved)

Current reservation: hidden from the domain bar by the amendment above. The
historical culinary-school lift list below is provenance, not an implementation
scope under ADR-024. A future standalone Operations workflow remains undecided.

1. **Dashboard** — คิวครัว · คลาสวันนี้ · พนักงานเข้ากะ
2. ครัว / Kitchen *(lift)*
3. จอครัว / Runner — tablet display *(lift)*
4. คอร์ส / Courses — list · enrollments *(lift; core, must-have)*
5. เช็คชื่อ / Attendance — QR class check-in *(lift)*
6. ใบรับรอง / Certificates — BASIC_30H · PRO_111H · MASTER_201H *(lift)*
7. ทีมงาน / Team — employees · roles · schedule *(lift)*

### Business Home — cross-domain aggregation  *(FR-060, route key `business-home`)*
1. **Dashboard** — `/overview`: briefing, KPI tiles, per-domain health, attention queue

Reserved domains render as reserved here, never as zero — a slot with no module has
no number to report, and a zero would read as "measured and bad".

### Projects & Work — six logical modules *(existing `projects` route key, FR-250)*

| Sidebar module | Business-local views | Authorized Project-local views |
|---|---|---|
| Project Management | Projects at `/projects` | Project, Inventory; execution modes retain Project as parent |
| Work Management | All Work, Execution, Timeline, Dependencies, Milestones & Gates | Execution Roadmap, Structure Plan (entry), Board, Work Items, Schedule, Milestones, Dependency Map |
| Delivery Design | Planned: Domains, Features, Requirements, Architecture, API, Docs & Decisions | Same named planned capabilities; no route |
| Resource Coordination | Files, Repositories; Resources and Connections Used planned | Team, Files, Repositories; Resources and Connections Used planned |
| Delivery Governance | Planned: Risks, Reviews, Test & Release Evidence, Activity | Same named planned capabilities; no route |
| Agent Delivery | Planned: Command Center, Agents, Fleets, Workflows | Same named planned capabilities; no route |

The eight existing Business destinations remain in the flat route registry for
route ownership and search. Six sidebar modules are a presentation projection,
not new grant keys or API owners. A planned module opens a readable disclosure,
not a nonexistent route. `/overview` remains Business Home.

### HR / People — workforce directory *(new — route key `people`, FR-042)*
1. **Dashboard** — Business workforce summary
2. People Directory — Person/Membership records visible in the selected Business

Project Team remains a Project-local Development view. Attendance, leave, payroll,
and performance are future HR slices.

### Asset Management — physical asset lifecycle *(route key `assets`, FR-133..140)*

1. **Dashboard** — validation workload, asset health and gated-adapter state
2. Receiving & Inspection — evidence-backed intake and human review
3. Asset Register — stable Asset ID, search and physical lifecycle
4. Assignment & Transfer — accountable/custodian/user intervals
5. Locations & Projects — physical location and Asset-owned Project allocations
6. Lots & Expiry — controlled lots and expiry attention
7. Depreciation Preview — Finance-review candidate, never journal posting
8. Reports — scoped operational projections

The foundation implements the Dashboard and preview validation contract. FR-137..140
also implement Receiving & Inspection through private evidence upload, candidate
OCR/Vision, human review, Excel/Sheet snapshot preview/export and trusted LINE
FileAsset handoff. Asset Register and later lifecycle routes remain declared but not
implemented; `READY_FOR_REGISTRATION` does not issue an Asset ID.
The remaining entries are stable information architecture, not a claim that every
surface is live. Project Inventory consumes Asset allocation as a read projection and
does not appear as an Asset writer.

### LINE OA Studio — multi-account command center for LINE Official Accounts *(implemented locally — route key `line-oa`, ADR-060)*

1. **Dashboard** — the selected Business's accounts with computed health and sourced KPIs
2. Accounts — connect, pause, archive; Business-scoped Group/User registry; per-account overview, Design Studio (Rich Menu · Flex · Flows · LIFF), Dispatches, Analytics
3. Templates — flow / Flex / rich menu / LIFF library at `SYSTEM` · `BUSINESS` scope (`TENANT` reserved for a later release)
4. Analytics — translated LINE Insight facts across the Business's accounts
5. Command Center — health, transport jobs, dispatch console, links to the CRM Inbox
6. Media — projection of Files (`FileAsset`); owns no bytes
7. Team — projection of identity's grants and roles; owns no membership
8. Settings — account status projection and links to Edge transport/Platform model metadata; no duplicate credential or webhook editor

The Studio routes and APIs are live locally. The prototype's "Project" is an
**Account** here — `Project` stays Development's model. Rich Menu has one owner:
`/line-oa/design-studio?tool=rich-menu` renders the canonical versioned workspace;
`/line-oa/rich-menus` remains a compatibility URL and is not a second navigation
entry. Account identity, webhook and transport settings live in Studio, while
Platform Integrations keeps model metadata and a read-only LINE status projection.
Publishing and dispatching reach LINE only as transport jobs (ADR-060 D5): an EDGE
account's Zuri Edge Device claims them, a CLOUD account's worker executes them
through the integration lane's Vault-resolved LINE port; the console shows no LINE
secret in either mode.

### Platform — ระบบ/ตั้งค่า  *(V1: platform + gaps)*
1. **Dashboard** — สุขภาพระบบ · integrations status
2. Integrations — Phase 1 model metadata, redacted Supabase Vault status and read-only LINE projection *(FR-080, implemented locally; `/platform/integrations`; raw secrets never shown; `/line-oa/integrations` redirects here)*
3. ธุรกิจ·องค์กร / Business & Tenant config *(rebuild — V1 PATCH is 403 for all roles)*
4. ผู้ใช้·สิทธิ์ / Users & Roles — Membership *(rebuild — V1 auth is per-tenant Employee)*
5. Identity / LINE linking *(new — the P3 gate: account linking, staff/customer split)*
6. Audit log *(lift/new — append-only)*
7. Backup — snapshot export/import *(new — already shipped)*
8. API keys *(lift)*
9. Settings *(lift)*

## 4. Business-binding rules (which domains appear)

| Business kind | Commerce | CRM | Market Intelligence | Marketing | Operations | HR / People | Asset Management | LINE OA Studio | Development | Platform |
|---|---|---|---|---|---|---|---|---|---|---|
| Culinary school (TVS) | ✓ | ✓ | ✓ | ✓ | ✓ (Courses) | ✓ | ✓ | ✓ (when an OA is connected) | ✓ |
| Retail / F&B (no courses) | ✓ | ✓ | ✓ | ✓ | ✓ (no Courses) | ✓ | ✓ | ✓ (when an OA is connected) | ✓ |
| Services / B2B only | ✓ (B2B) | ✓ | ✓ | ✓ | – | ✓ | ✓ | ✓ (when an OA is connected) | ✓ |
| Internal / holding | – | – | – | – | – | ✓ | – | – | ✓ |

- The enabled set is a per-Business module registry (Platform → Business config edits it).
- A domain with zero enabled sub-domains is hidden from the bar entirely.
- **No-business state** (no business selected) shows a Business-required Home action. It does
  not render a portfolio/group card grid. Portfolio progress remains a reporting API only.

## 5. URL scheme (scope-free, ADR-006)

```
/                         → Home: the entry — pick / create Company → Business (RBAC-gated; the picker)
/overview                 → Business Overview (cross-domain) for the selected Business; Business-required state otherwise
 /people                  → HR / People Dashboard
 /people/directory        → Business-scoped People Directory
/assets                   → Asset Management Dashboard
/assets/receiving         → evidence upload, extraction candidate, human review and readiness (FR-137..139)
/assets/register          → physical Asset register (foundation information architecture)
/line-oa                  → LINE OA Studio Dashboard (implemented locally; account API `/api/line-oa/accounts` and Business-scoped shell are wired)
/line-oa/accounts/{id}/…  → one LINE Official Account as a resource: studio · dispatches · analytics (reserved)
/{domain}                 → 302 /{domain}/dashboard        (first sub is always the dashboard)
/{domain}/{subdomain}     → e.g. /projects (Project resource list), /commerce/inventory
/platform/integrations    → owner-scoped Phase 1 Integration metadata and redacted Vault status (FR-080; local implementation)
/projects/{id}/...        → existing Project routes stay verbatim (Development work views)
```

Workspace, Organization, and Business are the only ambient context; schema Workspace is a
module-local Space/filter, never a shell context level.
Deep-linking a sub-domain resolves it inside the currently-selected business; if that business
lacks the domain, land on its Business Overview with a notice.

### 5.1 Project-local Work views

`/projects/{id}` opens an authorized resource within Projects & Work. Module
switches preserve that Project where supported; an explicit All projects action
returns to Business context. Only the selected module's local navigation appears:

```text
Project Management: Project | Inventory
Work Management: Execution Roadmap | Structure Plan | Board | Work Items |
                 Schedule | Milestones | Dependency Map
Resource Coordination: Team | Files | Repositories
Shared Project action: Import plan (one action, current-page cue, return path)
```

- **Structure Plan** is the WBS hierarchy for the opened Project only.
- **Dependency Map** is the graph of dependency edges whose source and target are both owned by
  that Project.
- **Work Management in Business context > Dependencies** remains the Business-wide
  register for cross-project and cross-workstream dependency analysis. Project
  Dependency Map retains its existing Project-filtered route.
- Inventory is a read-only operational projection. Team retains Business Membership
  semantics. Neither surface is workforce allocation or a new source of authority.

## 6. Mapping onto today's app (what changes)

> Historical mapping proposal retained for provenance. ADR-024 supersedes the
> ADR-003 lift/cutover program below; it is not the current implementation plan.
> Operations remains reserved and hidden under the 2026-10-29 amendment.

- Today's single left rail becomes the **Development** sidebar. Workspace is removed because it
  is a resource, not a Development capability.
- The Base Context Bar is the Tier-1 binder; the Business binds the domain bar.
- Commerce / Customer / Growth / Operations / Platform domains are **lifted per module at
  that module's cutover** (ADR-003) — the sitemap reserves their slots now; each lands when
  its parity items (PARITY-INVENTORY) are met. Until a domain is lifted, its tab is hidden
  (business-binding), so the shell degrades cleanly to just Development + Platform today.

## 7. Decisions (resolved — [ADR-008](decisions/ADR-008-BUSINESS-CENTRIC-SHELL-AND-SCOPE-LENS.md) §D6)

1. **Domain order & labels** — ✅ Business Overview root; Commerce · CRM · Market Intelligence · Marketing · HR / People · Asset Management · LINE OA Studio (local Phase 1 slices are wired; remaining charter capabilities stay separately bounded) · Development · Platform. Operations remains reserved in the registry and hidden from the bar by the 2026-10-29 amendment.
2. **Development — peer domain or folded into Platform?** — ✅ a **peer domain** (cross-cutting
   delivery view), never the app root.
3. **B2B & Products** — ✅ under Commerce for now; may split out if they grow.
4. **Per-business module registry storage** — ✅ a small **`BusinessModule` table** (toggles
   without a migration). Deferred to the Platform → Business-config build.
5. **AI Copilot & Campaigns placement** — ✅ under **Growth** (marketing lens).

Version diff 0.7.0 → 0.8.0b: replace the retired Growth sketch with approved native Marketing navigation and explicit first-slice boundaries.

Version diff 0.8.0b → 0.8.1b: reconcile LINE OA Studio from a reserved slot to the locally implemented dashboard, account shell, Design Studio Rich Menu owner, and Platform Integrations compatibility redirect.

Version diff 0.9.0b → 0.9.1b: hide the reserved Operations domain-bar slot at the
owner's request while preserving its registry identity and future reservation.

Version diff 0.9.1b → 0.10.0b (2026-12-22): record the owner-approved mobile shell
below 768px (FR-299, ADR-125). Documentation only; desktop navigation is unchanged.

Version diff 0.10.0b → 0.10.1b (2026-12-23): the mobile shell is implemented on
`main`; drop the "not yet implemented" wording. No navigation rule changes.

Version diff 0.10.1b → 0.11.0b (2026-12-25): tablet POS chrome on `/commerce/pos`
between 768px and 1279px (FR-300, ADR-125 D8). Domain map, URLs and grants are unchanged.
