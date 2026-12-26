---
doc_type: implementation-plan
status: candidate
source_of_truth: false
domain: project-manager
checked_at: "2026-12-25"
checked_base_revision: "1727b56ea31face384b6a12f583af7ffe8f20a97"
---

# Project Manager domain — review and implementation plan (2026-12-25)

This is a candidate plan for owner review. It decides nothing, allocates no
ids, registers no requirement and changes no code. `PMR-*` keys below are
proposal-local candidates, not FRs. Paths are relative to the repository root
and line numbers are valid at `1727b56e` (`main` after PR #940 merged).

## 1. What was reviewed, and what was not

| Reviewed from source | Not done |
|---|---|
| `apps/server/src/modules/project-manager/navigation.js`, every page under `src/app/(pm)/projects/**` and the PM Business pages, every route under `src/app/api/projects/**` and `src/app/api/teams/**`, the PM `application/` services named below, `prisma/schema.prisma` model list, the 33 PMR candidates, the PM charter, the 2026-10-23 PM plan | No test, build or browser run. Every "tests exist" statement means the file exists, not that it passed today |
| PR #940 full server diff (`git diff 1727b56e^1 1727b56e -- apps/server`) | Live modules (Project Management, Work Management) were checked for reachable page + route + test file only, not re-audited clause by clause |
| | Production state, migrations applied, `.env`, Docker |

PR #940 merged on 2026-12-25 07:19 UTC as `1727b56e`; all required checks
passed, `e2e` and `desktop` were skipped by workflow. This plan was written
against that merged state.

## 2. Findings, ranked

### 2.1 Defects in merged PR #940

No critical or high defect, and no cross-Business or cross-Tenant read hole was
found: all three new routes resolve the viewer and go through
`loadAuthorizedProject` (the gate the sibling execution-run routes use) or
`seesBusiness`; `governance-overview` is a static segment and is not shadowed
by `[id]`; the activity query selects no audit payload. An independent reviewer
agent read the diff; P1–P4 and P6 were then re-read and confirmed by the plan
author. P5 and P7–P10 are the reviewer's reading, not re-verified.

`G` below is `apps/server/src/modules/project-manager/application/delivery-governance-read.js`.

| # | Severity | Finding | Evidence |
|---|---|---|---|
| P1 | Medium | **Activity read is unbounded.** Every page or filter change loads the id of every workstream, container, work item, milestone, gate, file, run and approval of the Project, then sends them as `IN (...)` lists in three audit queries plus a dependency query. A large Project risks the PostgreSQL bind-parameter limit and a 500. The same call first scans all `PROJECT_FILE` audit rows of the installation with an unindexed `payloadJson contains` match that depends on exact JSON spacing | `G:78-93`, `G:109-113`, `G:123-138` |
| P2 | Medium | **Shared Projects are scoped two different ways.** The review queue hides approval requests of Businesses the viewer cannot see (`G:31-33`); the activity feed loads all approvals of the Project with no Business filter (`G:92`), so the same viewer sees the `PM_APPROVAL_*` events, action class and requester / reviewer names of requests the queue hides | `G:29-35` vs `G:92`, `G:108` |
| P3 | Medium | **The Business picker omits Tenant- and Portfolio-shared Projects.** It lists only `project.businessId === businessId`, while FR-305 says "per readable Project". Their governance tabs are reachable only by opening the Project another way | `G:166-170` |
| P4 | Medium | **`/governance` shows a loading card forever when no Business is active.** With `businessId` null the fetch never starts, `data` stays null and the page renders `LoadingCard`; there is no "select a Business" state. Whether the `(pm)` layout always guarantees an active Business here was not verified | `apps/server/src/app/(pm)/governance/page.jsx:13-21` |
| P5 | Medium | **The activity feed's dependency branch can never match.** No code writes an audit event with entity type `DEPENDENCY`; dependency changes are audited as a `PROJECT` event `PLAN_DELTA_COMMITTED`, and that action has no Thai label, so it renders as raw English. FR-304 promises dependency events | `G:110-114`; `apps/server/src/modules/project-manager/import/plan-delta-service.js:248`; label map `apps/server/src/modules/project-manager/views/governance/GovernanceViews.jsx:53-71` |
| P6 | Low | **`pendingCount` is counted after the 200-row cut**, so it undercounts when `truncated` is true | `G:37-39`, `G:68` |
| P7 | Low | **History of hard-deleted records disappears.** Scoping is by ids that exist now; plan-delta undo hard-deletes workstreams, containers, items and dependencies, so their earlier events drop out. The comment claims only files are deleted outright | `G:74-77`; `apps/server/src/modules/project-manager/import/plan-delta-service.js:194` |
| P8 | Low | **Runs spanning several Projects appear on one.** Matched by `projectId` only, ignoring `projectIdsJson` | `G:91` |
| P9 | Low | **Module lookup by array index.** `PM_MODULES[4]` follows the existing `[2]` / `[3]` pattern and breaks silently if the list is reordered | `apps/server/src/modules/project-manager/navigation.js:222` |
| P10 | Low | **Tests cover one outsider only.** Missing: a same-Tenant other-Business viewer, the negative shared-Project case, any route-level test, and the decide flow in the reviews page (UI test is static markup). The "never another Project" assertion checks two ids only | `apps/server/tests/integration/delivery-governance-read.test.js:74-75`; `apps/server/tests/unit/delivery-governance-ui.test.js` |
| P11 | Low | **Canonical rows still say `planned`** after the implementing merge | `docs/requirements/FR-302.md:26` (and FR-303..305) |
| P12 | Info | `apps/server/runtime/domain-state.json` changed by 444 lines in this PR; not inspected | — |

### 2.2 Findings in the rest of the domain

| # | Severity | Finding | Evidence |
|---|---|---|---|
| F1 | High | **The review queue can never show a row in the product.** `requestApproval` is the only code that creates a `ProjectApprovalRequest`, and nothing in `src/` calls it — only two test files do. FR-272's gateway and FR-302's queue are both complete on the decision side and have no producer | `apps/server/src/modules/project-manager/application/approval-gateway.js:485` (export), `:436` (the only `projectApprovalRequest.create`); callers: `tests/integration/project-approval-gateway.test.js`, `tests/integration/delivery-governance-read.test.js` |
| F2 | Medium | **Execution runs have an API and no way to find one.** Runs are written by plan import, plan delta and bundle commit. The API can read or replay one run by id, but there is no list route and no page, so a user cannot reach a run unless an approval row links to it (and per F1 none exists) | Writers: `apps/server/src/modules/project-manager/application/execution-trace.js:155`. Routes: only `apps/server/src/app/api/projects/[id]/execution-runs/[executionRunId]/{route,replay/route}.js`. The only UI reference is the decision call at `apps/server/src/app/(pm)/projects/[projectId]/reviews/page.jsx:24` |
| F3 | Medium | **Team grouping (FR-089) has four routes and no UI.** `/api/teams`, `/api/teams/{id}`, `/api/teams/{id}/members` and `/api/projects/{id}/teams` are consumed by no page. The Project "ทีม" tab manages memberships through `/api/projects/{id}/team` (singular), a different resource. The Projects dashboard shows a team count that users cannot act on | Routes: `apps/server/src/app/api/teams/**`, `apps/server/src/app/api/projects/[id]/teams/route.js`. Team tab: `apps/server/src/app/(pm)/projects/[projectId]/team/page.jsx:60`. Count: `apps/server/src/app/(pm)/projects/page.jsx:244` |
| F4 | Low | **`WorkItemModal.jsx` is dead code** (118 lines, no importer in `src/` or `tests/`) | `apps/server/src/modules/project-manager/components/WorkItemModal.jsx` |
| F5 | Low | **The Features tab is labelled read-only but is not.** Navigation marks `dd.features` `readOnly: true`, which renders "อ่านอย่างเดียว" on the tab, while the view mounts the FR-252 create/edit forms for an owner. The file header repeats the stale "read-only" wording | `apps/server/src/modules/project-manager/navigation.js:22-23,91`; `apps/server/src/modules/project-manager/components/ProjectTabs.jsx:87,93`; `apps/server/src/modules/project-manager/components/ProjectFeatureView.jsx:679,791` |
| F6 | Low | **Roadmap wording is behind the code.** Revision 2.180.0b still says FR-302..305 are "not merged"; the summary list still calls FEAT-007 "design-only" while the task row records C1–C4 merged | `docs/roadmap/ROADMAP.md:22`, `:1637` vs `:738` |
| F7 | Info | **PM status document 28 is a stale snapshot** (PR #454 era: "17 tasks, 2 done"). It says so itself, but it is the first status page a reader finds. Do not plan from it | `docs/architecture/project-manager-system/28-CURRENT-IMPLEMENTATION-AND-DELIVERY-STATUS.md:22-32` |

## 3. Status per menu item

Legend: **Done** = page, route and a test file exist and the tab is reachable.
**Partial** = works but with a named gap. **Missing** = shown as "วางแผนไว้"
(planned) with no route.

### Project Management — live

| Menu item | Status | Note |
|---|---|---|
| Business: โปรเจกต์ (`/projects`) | Done | |
| Project: ภาพรวมโปรเจกต์ | Done | |
| Project: สินค้าคงคลัง (read-only) | Done | |
| Shared action: นำเข้าแผนงาน | Done | Writes execution runs nobody can browse (F2) |

### Work Management — live

| Menu item | Status | Note |
|---|---|---|
| Business: งานทั้งหมด, การดำเนินงาน, ไทม์ไลน์, ความเชื่อมโยง, หมุดหมายและเกต | Done | |
| Project: seven work views (roadmap, structure, board, work items, schedule, milestones, dependency map) | Done | Pipeline Builder C1–C4 recorded merged; production excluded |

### Delivery Design — module still `PLANNED_MODULE`

| Menu item | Business level | Project level | Backing data today |
|---|---|---|---|
| โดเมน | Missing | Done (read-only, FR-251) | Project projection exists; no cross-Project aggregate |
| ฟีเจอร์ | Missing | Done, mislabelled read-only (F5) | `ProjectFeature` family (FR-252) |
| ข้อกำหนด | Missing | Missing | `RequirementBinding` rows exist, shown only inside a Feature drawer |
| สถาปัตยกรรม | Missing | Missing | Nothing. No model (PMR-004, PMR-014) |
| API | Missing | Missing | `/api/docs` and `/api/docs/reference` already serve OpenAPI; no PM page embeds them |
| เอกสารและการตัดสินใจ | Missing | Missing | Doc graph exists for Knowledge Studio / `platform/sot-pipeline/graph`; no Project link |

### Resource Coordination — live with planned workforce

| Menu item | Status | Note |
|---|---|---|
| Business + Project: ไฟล์, คลังซอร์สโค้ด | Done | |
| Project: ทีม | Partial | Membership management works; Team grouping has no UI (F3) |
| ทรัพยากร | Missing | No capacity, allocation or cost model (PMR-017, PMR-033) |
| การเชื่อมต่อที่ใช้ | Missing | `IntegrationConnection` exists in the integration domain; PM has no read port to it |

### Delivery Governance — live since PR #940, Risks planned

| Menu item | Status | Note |
|---|---|---|
| Business: Project picker (`/governance`) | Done | See §2.1 |
| Project: การตรวจทาน | Partial | Decision UI works; queue is always empty in the product (F1) |
| Project: หลักฐานทดสอบและปล่อยงาน | Partial | Reads Gates only. No build, SHA, environment or deploy evidence (PMR-015, PMR-018) |
| Project: กิจกรรม | Done | See §2.1 |
| ความเสี่ยง | Missing | No Risk / Issue / Decision model |

### Agent Delivery — module `PLANNED_MODULE`, nothing built in PM

| Menu item | Status | Existing material in other domains |
|---|---|---|
| ศูนย์บัญชาการ | Missing | `PipelineRun`, `AgentMissionDraft`, `AgentApprovalRequest` (agent domain); agent approvals surface only in `/notifications` |
| เอเจนต์ | Missing | No versioned agent inventory model (PMR-006) |
| กลุ่มเอเจนต์ | Missing | No fleet model (PMR-007) |
| ขั้นตอนอัตโนมัติ | Missing | No trigger / schedule model (PMR-030) |

### Backend with no menu item at all

| Capability | State |
|---|---|
| Execution runs: read + replay | API only (F2) |
| Team grouping | API only (F3) |
| Approval request creation | Service only, no route, no caller (F1) |

## 4. PMR candidates against the code

Only what this review could establish. "Not audited" means no claim either way.

| State | PMR keys |
|---|---|
| Built under a registered FR | PMR-001 (FR-003/069/108), PMR-002 project level (FR-251), PMR-003 project level (FR-252), PMR-013 (FR-272; no producer, F1) |
| Partly built | PMR-005 (OpenAPI served, no explorer page), PMR-015 (Gate evidence only), PMR-019 (AuditEvent + FR-304 activity feed; before/after hashes not audited), PMR-027 (Product Readiness dashboard exists; state set not audited) |
| No code found | PMR-004, 006, 007, 008, 014, 017, 018, 023, 028, 030, 033 |
| Owned by another domain; PM needs a port, not a model | PMR-009, 010, 011, 020, 021, 024, 029, 031 (integration), PMR-012, 019, 026 (identity), PMR-022 (knowledge) |
| Not audited | PMR-016, 025, 032 |

## 5. Ordered slices

Each slice is one PR. "FR" means a canonical requirement must be declared first
(`AGENTS.md` §16, §18); this plan allocates none.

| # | Slice | Depends on | Schema change | Needs owner decision | Needs new FR |
|---|---|---|---|---|---|
| S0 | Fix the PR #940 defects in §2.1 | — | No | No | No (FR-302..305) |
| S1 | Hygiene: delete `WorkItemModal.jsx`, correct the Features tab label and header (F5), correct roadmap wording (F6) | — | No | No | No |
| S2 | Execution runs list + Project "Runs" view: paginated list route, run detail with steps, replay button for owners, link from a review row to its run | — | No | D2 (where it sits in the menu) | Yes |
| S3 | Approval producer: the first real caller of `requestApproval` | S2 (a reviewer must be able to open the run) | No | **D1** | Yes, or an amendment to FR-272 |
| S4 | Team grouping UI: Business team list/create/members, Project "assign teams" panel on the existing ทีม tab | — | No | No | Check FR-089 wording; a UI FR if it covers API only |
| S5 | Delivery Design read projections: Project ข้อกำหนด tab from `RequirementBinding`; Business โดเมน / ฟีเจอร์ / ข้อกำหนด as cross-Project aggregates over readable Projects | S1 | No | D3 | Yes |
| S6 | API tab: read-only page over the existing OpenAPI reference, filtered to the Project's domains. No "try it out" | — | No | D3 | Yes |
| S7 | Documents and decisions tab: read-only list of doc-graph nodes bound to the Project's requirements | S5 | No | D3 | Yes |
| S8 | Used connections: read-only list through a new narrow read port owned by the integration charter (same pattern as `branch-reference-reader`) | Integration lane agrees the port | No | D4 | Yes |
| S9 | Risk register: Risk (and optionally Issue / Decision) with owner, severity, status, linked WorkItem or Gate; audited writes; Business roll-up | — | **Yes** + Supabase migration | **D5** | Yes |
| S10 | Release evidence beyond Gates: build SHA, environment, status, time on a Gate or Milestone | S9 optional | **Yes** | **D6** | Yes |
| S11 | Resources and capacity (PMR-017, PMR-033, design doc 15) | S4 | **Yes** | **D7** — still proposal-only under the approved SRS exclusions | Yes + ADR |
| S12 | Architecture canvas (PMR-004, PMR-014) | S5 | **Yes** | **D8** | Yes + ADR |
| S13 | Agent Delivery, read-only command centre first: queues, runs, pending approvals through agent-domain read ports | S2, S3 | No for the first cut | **D9** | Yes + ADR |
| S14 | Agent / fleet inventory and automation triggers (PMR-006, 007, 028, 030) | S13 | **Yes**, across agent and integration domains | **D9** | Yes + ADR |

### What can run in parallel

- **Now, no decision needed:** S0, S1, S4. They touch different files, except
  that S0 and S1 both edit `navigation.js` — give both to one writer or land S0
  first.
- **After D2/D3:** S2, S5 and S6 in parallel. All three add a tab, so they
  collide in `navigation.js`, `ProjectTabs.jsx`, `tests/unit/fr250-navigation.test.js`,
  `tests/e2e/navigation-reachability.spec.js`, `api-docs/openapi.js`,
  `tests/integration/openapi-docs.test.js` and the count lines in
  `docs/appendices/A-api-spec.md` and `docs/INTERFACE-INVENTORY.md`. Either one
  writer does all three in sequence, or one "navigation" PR lands the tab
  entries first and the three views follow.
- **Serial:** every schema slice (S9, S10, S11, S12, S14) — one migration lane
  at a time, and not while `feat/pos-screen-lock` holds an unmerged migration.
- **Shared-registry rule for every slice:** `docs/PRD-SDD-v1.0.md`,
  `docs/FEATURES.md`, `docs/.id-ledger.json`, `registry/document-registry/index.json`
  and `docs/roadmap/ROADMAP.md` are edited by every lane. Whoever merges second
  recomputes counts and reruns the registry writers.

### Recommended order

S0 → S1 → S4 → S2 → S3 → S5 → S6 → S9 → the rest by owner priority. S0–S3 make
what is already merged usable end to end before anything new is added; S9 is
the cheapest slice that removes a "planned" label by adding real behaviour.

## 6. Acceptance checks per slice

Every slice also runs `npm run govern`, the relevant Vitest files, `npm run build`
and is opened in a browser (repository rule: UI is checked, not assumed).
Viewers in tests come from `tests/factories/viewer.js`.

| Slice | Acceptance |
|---|---|
| S0 | One failing test first per defect P1–P6, then green: activity for a Project with more records than one `IN` list allows returns 200 (P1); a Business-B reader of a shared Project sees no event of a Business-A request (P2); a shared readable Project appears in the picker (P3); `/governance` with no active Business shows a prompt, not a spinner (P4); a dependency change shows in the feed with a Thai label (P5); `pendingCount` is right past 200 rows (P6). P7–P11 fixed or recorded as accepted limits in FR-304 |
| S1 | `git grep WorkItemModal` returns nothing; Features tab shows no "อ่านอย่างเดียว" for an owner; `fr250-navigation` unit and e2e pass; roadmap text matches merged state |
| S2 | List returns only the Project's runs, newest first, bounded page size; a viewer of another Business or Tenant gets the same not-found as for a missing Project; a non-owner sees no replay control and the route refuses; a run written by a real plan import appears without seeding |
| S3 | Performing the chosen action as a non-reviewer creates exactly one pending request (repeat is idempotent); it appears in การตรวจทาน and in the Business picker count; approve lets the step proceed, reject blocks it; changing the input after approval requires a new approval; requester cannot approve their own request |
| S4 | Create team → add member → assign to Project → visible on the Project ทีม tab; removing a Team changes no `Membership` and no access (BR-018 test); cross-Business team id is refused |
| S5 | Totals equal the sum of the Project views for the same viewer; a Project the viewer cannot read contributes nothing, including to counts; a WorkItem linked to two Features is counted once (PMR-003); renaming a domain label changes no count (PMR-002) |
| S6 | Page lists the same operations as `/api/docs` for the filtered domains; shows the source version; no control can send a request |
| S7 | Every row links to a real document path; a binding to a missing document shows as broken, not hidden |
| S8 | Shows connection name, provider and status only; no credential field reaches the DTO (asserted on the JSON); other Tenant's connections never appear |
| S9 | CRUD through an `application/` service with one AuditEvent per write; Business roll-up equals per-Project counts; migration file ships in the same PR and `schema-migration-drift` is clean; the ความเสี่ยง tab loses its planned label |
| S10 | Evidence row cannot be saved without SHA and environment; gate "satisfied" with no evidence is displayed as such, not as verified |
| S11–S14 | Written when their ADR is adopted |

## 7. Decisions needed from the owner

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | What sends an approval request? | (a) a "ขอการตรวจทาน" button on an execution-run step; (b) automatic on plan import when the plan contains a destructive or externally visible step; (c) agent mission intake | (a) first: smallest, proves the loop end to end, no policy to design. (b) next |
| D2 | Where do execution runs live in the menu? | A new "การรันแผน" tab under Delivery Governance; or inside กิจกรรม | New tab under Delivery Governance, next to การตรวจทาน |
| D3 | Should Business-level Delivery Design be built as read-only roll-ups of what Projects already hold (S5–S7)? | Yes; or wait for the full design-spine version | Yes. It removes four planned labels with no schema |
| D4 | May PM show a Business's integration connections (names and status only)? | Yes via an integration-owned read port; no | Yes, names and status only |
| D5 | Risk register scope | Risk only; or Risk + Issue + Decision | Risk only first |
| D6 | Is manual entry of release evidence acceptable until CI integration exists (PMR-031)? | Manual now; wait for CI adapter | Manual now, clearly marked as self-reported |
| D7 | Adopt the workforce / capacity design (doc 15, PMR-033)? | Adopt; defer | Defer until S4 is in use |
| D8 | Architecture canvas | Build; defer | Defer. Highest cost, no data today |
| D9 | Agent Delivery ownership | PM owns the screens and reads agent data through ports; or the agent domain owns the screens and PM links to them | PM owns screens, agent domain owns data and writes. Needs an ADR before any code |
| D10 | Rename or keep the stale status document 28? | Mark superseded by the roadmap; refresh it | Mark superseded |

## 8. Limits of this plan

- No tests were run for this review; live-module status rests on enumeration.
- Slices S11–S14 are outlines. Each needs an adopted ADR and its own plan.
- Nothing here is approved. The 2026-10-23 PM plan
  (`docs/plans/PROJECT-MANAGER-IMPLEMENTATION-20261023.md`) remains the approved
  record for Tracks A–C; this document covers what that plan listed as excluded
  plus what PR #940 changed.
- This file is not yet listed in `docs/plans/README.md` and is uncommitted.
