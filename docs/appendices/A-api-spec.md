# Appendix A — API Specification

Version diff 1.140.0b to 1.141.0b (2027-01-01; author Claude): add the FR-318 public surface `/api/v1` (business read, its OpenAPI document and a not-found fallback), closed by default, and the scope `businesses:read`. Inventory moves from 429 to 432 runtime operations in the `api-spec-counts` marker. No migration; not deployed.

Version diff 1.139.0b to 1.140.0b (2027-01-01; author Claude): add `POST /api/platform/api-access-keys/[id]/rotate` and the FR-317 grant fields on the mint and list operations. No route accepts a service credential yet. Inventory moves from 428 to 429 runtime operations in the `api-spec-counts` marker. Migration written, not applied; not deployed.

Version diff 1.138.0b to 1.139.0b (2026-12-26; author Claude): add the eight restaurant floor route handlers (FR-311 to FR-314). Inventory moves from 420 to 428 runtime operations in the `api-spec-counts` marker.

Version diff 1.136.0b to 1.137.0b (2026-12-26; author Claude): add the twelve FR-315 / FR-316 staff shift route handlers under `/api/shifts` (ADR-132). Inventory moves from 389 to 401 Next route handlers. Source only; migration not applied, not deployed.

Version diff 1.135.0b to 1.136.0b (2026-12-25; author Claude): add the six FR-301 POS screen-lock route handlers, `423 SESSION_LOCKED` and `403 PIN_SESSION_RESTRICTED` on authenticated routes, and `409 POS_ACTOR_MISMATCH` on POS checkout. Inventory: 386 Next route handlers.

Version diff 1.134.0b to 1.135.0b (2026-12-25; author Claude): add the Delivery Governance reads `GET /api/projects/[id]/approvals` (FR-302), `GET /api/projects/[id]/activity` (FR-304) and `GET /api/projects/governance-overview` (FR-305). Read-only; no schema change. Inventory moves from 380 to 383 Next route handlers.

Version diff 1.133.0b to 1.134.0b (2026-12-23; author Claude): document merged behaviour of existing operations. `GET /api/platform/users` and `GET /api/projects/[id]/team` state `accessState` per Membership, and `PATCH /api/platform/users` answers `409 MEMBERSHIP_NOT_ACTIVE` for a row that gives no access. No route or `api-spec-counts` marker change.

Version diff 1.132.0b to 1.133.0b (2026-12-17; author Claude): narrow three existing operations without adding or removing any route or schema. `POST /api/platform/users/memberships` and the project team add now require the Person to already be related to the Business's Tenant, and answer `404 PERSON_NOT_FOUND` otherwise; `POST /api/platform/users/password-resets` refuses a non-operator owner unless the target's whole standing lies inside that owner's scope; `POST /api/scope` `businessInGroup` places a new Tenant only in a Portfolio the caller owns (`404 Portfolio not found`, `400 PORTFOLIO_REQUIRED`, `400 WORKSPACE_REQUIRED`). Inventory stays at 380 Next route handlers.

Version diff 1.131.0b to 1.132.0b (2026-12-13; author Claude): add `GET /api/tenant/export` (FR-298), the OWNER-only read-only Tenant data export. Inventory moves from 379 to 380 Next route handlers.

Version diff 1.130.0b to 1.131.0b (2026-12-03; author Claude): add `GET /api/docs/reference`, a dependency-free HTML rendering of the `/api/docs` OpenAPI document (`?lang=th` for Thai), behind the same access rule (loopback, session or Enterprise API key). `/api/docs` now carries real request/response contracts for 32 customer-facing operations (health, auth, viewer/profile, onboarding, workspaces, projects, workstreams and work items, product SKUs, customer consent, LINE OA accounts) generated from the handlers' Zod schemas and `enums.js`; the other operations stay route-inventory entries. Inventory moves from 376 to 377 Next route handlers and from 380 paths / 496 operations to 381 / 497 in this appendix's counting; the OpenAPI test counts 378 paths and 494 operations.

Version diff 1.129.0b to 1.130.0b (2026-11-13; author Codex): expose the FR-195 AccessInvite service through four session-bound, CSRF-protected HTTP operations. Inventory moves from 375 to 379 Next route handlers and from 376 paths / 492 operations to 380 paths / 496 operations. The existing `/api/workspace-invites` routes remain unchanged.

Version diff 1.128.0b to 1.129.0b (2026-11-13; author Codex): add strict count-only `dry_run` handling to the CRM message-retention and archive-expiry routes and enable all four retention calls in the worker's `--dry-run` sequence. Dry-run responses omit archive manifest identifiers; the real CRM response may include manifest metadata in `countsByClass`. No route or `api-spec-counts` marker change; no schedule or production run is evidenced.

Version diff 1.127.0b to 1.128.0b (2026-11-13): document the same-origin write guard that now fronts every API write route (`src/middleware.js`; refusal `403 CSRF_INVALID`), and that the credential routes resolve the viewer before reading a body that is capped at 16 KiB on actual bytes. No route or `api-spec-counts` marker change.

Version diff 1.126.0b to 1.127.0b (2026-11-13; author Codex): serialize the three Tenant archive-chain appenders, add the atomic daily archive-expiry claim and in-progress response, and document the Tenant-start deadline, crash resumption and already-absent retirement count. No route or `api-spec-counts` marker change.

Version diff 1.125.0b to 1.126.0b (2026-11-13; author Codex): harden FR-230 override reads/restores and add count-only `dry_run` for the Integration and Agent retention routes plus the worker's `--dry-run` mode. Dry-run skips CRM and archive expiry; route inventory is unchanged at 375 handlers and the `api-spec-counts` marker is unchanged. No schedule or production run is evidenced.

Version diff 1.124.0b to 1.125.0b (2026-11-13; author Codex): wire the FR-245 / SEC-034 archive-expiry trigger (ADR-093 D5 P1–P7), add its deployment-authenticated counts-only route, and place it after the CRM chain writer in the four-call retention worker. Inventory: 375 Next route handlers; the OpenAPI test counts 376 paths and 492 operations. Implementation source only; no production schedule or run is evidenced.

Version diff 1.123.0b to 1.124.0b (2026-11-12; author Codex): add the Integration raw LINE and Agent trace retention triggers to FR-230 and extend the shared worker to call CRM, Integration, then Agent. Inventory: 374 Next route handlers; the OpenAPI test counts 375 paths because the composition adds one explicit OAuth callback. Source implementation only; no deployment schedule or production run is evidenced.

Version diff 1.122.0b to 1.123.0b (2026-11-09; author Codex): add a Business-scoped, bounded ready-intake listing for the Asset Register. Receiving still stops at READY_FOR_REGISTRATION; the Register page uses the existing promotion route to issue an Asset ID.

Version diff 1.121.0b to 1.122.0b (2026-11-02): inventory eight PM-owned FR-293 managed-blob transfer routes (372 total), including actor-bound job recovery after a lost response. Export and confirm return 202 after durable job/attempt admission; replace-all remains limited to source-bound disposable TEST admission and leaves the generation NEEDS_ADMISSION. Ordinary recovery and installed/operator, provider and production qualification remain open.

Version diff 1.119.0b to 1.120.0b (2026-11-01): inventory the three OR3 recovery route handlers (364 total). FR-292 recovery routes remain uncomposed and return NOT_QUALIFIED; this does not enable ordinary recovery or confer operator, provider, installation, AI or production qualification.

Version diff 1.118.0b to 1.119.0b (2026-10-31): adds FR-295 session-scoped Office handoff destination discovery and a same-origin Zuri transfer page. Inventory: 361 route handlers. Deployment and real Business import are separate from local qualification.

Version diff 1.117.0b to 1.118.0b (2026-10-31): adds the FR-294 scoped visual-design receiver and GLB readback. Inventory: 360 route handlers. Registration stores design identities only; no Agent, approval, permission or deployment is created.

## Office design registration

The [FR-294](../requirements/FR-294.md) receiver is owned by Project Manager's
Business module. It pins the Visual Office producer/verifier at
`b4e2d8edec9d8dbad32573d860cff3a6a27efbbd`; supplied schema/code never becomes
executable authority. Asset Management's physical-asset register is separate.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/office-design-targets` | A persisted session receives only active BUSINESS Workspaces in currently owned active Businesses and Tenants, with scoped Business/Workspace IDs, labels and current design version. No session returns `401`; a principal without eligible destinations receives an empty list. Private/no-store. |
| POST | `/api/businesses/[id]/office-designs` | `workspaceId` query selects an existing active BUSINESS Workspace in this active Business/Tenant. Persisted session plus current per-Business OWNER; exact `PUBLIC_BASE_URL` Origin and live-session-bound `x-csrf-token` from `/api/auth/csrf` are mandatory. ZIP body, `If-Match: "0"` for first registration or the committed integer version, and `Idempotency-Key` (1–128 safe characters). `dryRun=1` verifies and previews without registration. `201` means committed; identical retry returns the original `200` receipt; `409` means stale version/key conflict. UUID mappings identify visual designs, never runtime Agents. A revision that omits an identity an earlier revision had keeps that identity (same UUID and code) and does not list it in `mapping`; the dry run and every new `201` receipt carry `omittedIdentityCount` and, when it is above zero, a `warnings` entry `OFFICE_IDENTITY_OMITTED` (receipts written earlier lack both fields and are replayed unchanged). |
| GET | `/api/businesses/[id]/office-designs` | Same current OWNER and Workspace fence. Optional positive `version`; returns immutable manifest and committed external-to-internal mapping with revision ETag. Unknown/unauthorized targets share `404`. The body is the stored receipt, so a revision written before the omission rule has no `omittedIdentityCount` or `warnings`. |
| GET | `/api/businesses/[id]/office-designs/assets/[sha256]` | Same session/OWNER/Workspace fence. Returns exact hash-checked `model/gltf-binary` bytes as attachment; corruption returns `503`. |

Responses are private/no-store. Mutations reject missing sessions (`401`), invalid
CSRF (`403`), missing expected version (`428`), invalid packages (`422`), byte
limits (`413`), verifier saturation (`503`) and validation timeout (`408`). Two
intake slots per server process are reserved before buffering and retained through commit;
input/expanded ZIP limits are 100 MB, entry limit 20 MB, worker deadline 30 s,
V8 old/young heaps 384/64 MB. These heap limits are not an RSS guarantee. The
fixed catalog has at most 15 workflows and 63 steps; a linear preflight checks
that before producer traversal. Actor rig bytes are pinned to the reviewed
factory digest; custom static GLBs are remeasured and cannot fetch resources.

All identity, revision, blob, receipt and scoped actor audit writes are atomic.
Changed content needs the current expected version; identical delivery retries
return existing IDs. Blob bytes are stored once per registry/content hash in the
DB-backed design store. Generic JSON backup/export/restore refuses with
`OFFICE_DESIGN_RECOVERY_UNAVAILABLE` while this custody exists; consistent
whole-database backup is required until portable recovery is qualified. The
Office UI can open `/office-handoff` on Zuri and transfer a ZIP by a
source-window, origin and nonce-checked message. Office selects from its configured
trusted Zuri origins; Zuri permits only Office origins in
`OFFICE_HANDOFF_ALLOWED_ORIGINS` (comma-separated exact origins). Both lists
default to empty. Zuri's popup uses the existing same-origin session and CSRF
checks, lets the owner select an eligible Workspace and explicitly submit, then
reads back the specific committed revision. No CORS or credential delegation is
introduced. The Zuri browser retains a bounded retry key and original version
per session principal, Workspace and exact ZIP hash; the same browser profile
can retry after a popup closes. Web Locks serialize those commands; unavailable
locking or storage refuses submission. A different principal, changed ZIP or
cleared browser data cannot recover the old command. Local
testing does not establish live Business import, migration application or rollout.

Version diff 1.116.0b to 1.117.0b (2026-10-29): add the read-only CRM Inbox analysis detail and authenticated PM Agent Mission submission endpoints. Inventory: 358 route handlers. Mission submission creates one human-accountable PLANNED WorkItem and binds verified Agent draft evidence in the same transaction; it grants no execution or release authority. No live LINE activation, production migration or deployment is claimed.

Version diff 1.115.0b to 1.116.0b (2026-10-24): FR-173/FR-071 add the session OWNER-only exact-source Knowledge replay command. Inventory: 356 route handlers. Retry queues a new full-run child, not a publication or disclosure grant.

Version diff 1.114.0b to 1.115.0b (2026-10-24): FR-230 adds deployment-authenticated MSP session retention. Inventory: 355 route handlers. Scheduler qualification and production memory activation are separate.

## MSP session retention maintenance

| Method | Path | Behavior | Errors |
|---|---|---|---|
| POST | `/api/agent/memory-retention` | FR-230: separate timing-safe deployment bearer `ZURI_MSP_RETENTION_SWEEP_TOKEN`, minimum 32 characters; no viewer/model-selected scope. Bodyless sweep permits exact `dry_run=true` or `false` query only. Uses the protected single Tenant/Workspace/key matching normal LINE composition and signed API-011 operator grants. Downward-only windows, live-job fence, bounded counts and durable pending-access guard. COMPLETE/DRY_RUN are success; DEFERRED/PARTIAL/UNKNOWN/FAILED are incomplete. Dry-run journals/audits. Recovery instead accepts exactly `{reconcileRunId, stoppedContainerId, proof}` with no query: an expiring host-only Ed25519 stopped-container attestation, validated against exact environment/run/old+current IDs and persisted STARTED origin before an idempotent reconciliation audit. Only its public key exists on web. | `400 MSP_RETENTION_REQUEST_INVALID`; `401 MSP_RETENTION_CREDENTIAL_REQUIRED`; `503` incomplete results, invalid recovery proof or `MSP_RETENTION_UNAVAILABLE` |

Version diff 1.113.0b to 1.114.0b (2026-10-24): FR-235 adds owner-only customer product disclosure listing, preview, approve and withdraw. Inventory: 354 route handlers. No product grant or deployment is implied.

Version diff 1.112.0b to 1.113.0b (2026-10-23): FR-079/FR-080 add default-off main-dev-only installed Ollama model discovery and selection. Inventory: 353 route handlers. These owner-scoped test endpoints do not change public provider, credential, or production activation policy.

Version diff 1.111.0b to 1.112.0b (2026-10-23): FR-291 adds the paired Runtime v2 Core operation route and authenticated stock disclosure policy route. Inventory: 351 route handlers. No deployment or live activation is claimed.

Version diff 1.110.0b → 1.111.0b (2026-10-22): retire the developer-only worker-observability endpoint with ADR-113. Inventory: 349 route handlers, 350 OpenAPI paths and 459 operations. This removes local DDC observation only; normal application APIs and hosted CI remain separate.

Version diff 1.109.0b → 1.110.0b (2026-10-19): add FR-289's installation-operator-only document graph and exact-source Markdown GET routes. Inventory: 350 route handlers, 351 OpenAPI paths and 465 operations. The viewer is read-only and has no Business scope or production-hosted captured component.

Version diff 1.108.0b → 1.109.0b (2026-10-18): add TASK-ZAI-011 recipient-scoped approval notification inbox and idempotent acknowledgement. Inventory: 348 route handlers, 349 OpenAPI paths, 463 operations. The additive schema migrations are local source only; no production or Supabase migration apply is claimed.

Version diff 1.106.0b → 1.107.0b (2026-10-16): add FR-260's installation-operator-only read-only Worker observations and explicit refusal methods. Inventory: 344 route handlers, 345 OpenAPI paths, 459 operations. No provider/live-agent activation, hosted deployment, or external migration apply is claimed.

Version diff 1.107.0b → 1.108.0b (2026-10-16): add the authenticated FR-026 Agent approval queue and decision paths, with explicit 400/401/403/404/409 responses. Inventory: 346 route handlers, 347 OpenAPI paths, 461 operations. Source migrations are not applied to Supabase or production.

### Agent-owned approval gateway (FR-026)

Approval is a prerequisite to selected Agent writes. Identity resolves the authenticated human; Agent owns the request, decision, queue, and transition state. Every reviewer must be a distinct active direct OWNER Membership for the request's exact Tenant and Business. The requester cannot vote. One person may record one decision per request, and any accepted rejection is terminal. Requests expire after 24 hours. Vote transitions use a pending-status and expected-version compare-and-set in the same transaction as the unique decision row.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/agent/approval-requests?businessId=` | Session-authenticated queue for an active direct same-Business OWNER. Returns pending requests and safe input summaries, never the raw input digest. |
| POST | `/api/agent/approval-requests/[id]/decision` | The session-authenticated OWNER submits APPROVE or REJECT. Actor identity is derived from the session. The request must include the session-bound `X-CSRF-Token` issued by `GET /api/auth/csrf` and a matching `Origin`. Duplicate, terminal, expired or stale decisions return 409. |

Tier quorum is L1=1, L2=2, L3=3 and L4=4. Only the original requester may resubmit the same request ID with its exact action, concrete target, target version and canonical input. An under-quorum retry returns `ACTION_PENDING` with that request ID and performs no business write. Execution rechecks requester authorization, current OWNER quorum, target version, and a fresh single-use HIGH step-up where required. Gate F, canonical writers and their audit transaction remain mandatory. Invalid input is 400, missing records 404, ineligible viewers or invalid CSRF/Origin are 403, stale/non-open conflicts 409, and unavailable session or CSRF configuration is 503.

### Agent approval notifications (TASK-ZAI-011 / FR-026)

The in-app inbox exposes only the authenticated person's notices. A recorded human vote creates requester outcome and remaining eligible direct Business Owner notices in the same approval transaction. This slice covers vote decisions only: expiry, stale-request and post-approval execution lifecycle events are outside its scope. Responses are no-store; no email, LINE or provider delivery is added.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/agent/approval-notifications` | Reject query parameters; return `{ notifications, unreadCount }` for the signed-in recipient, newest first, capped at 100. Each item contains safe approval/request/decision references, decision/status, timestamps and read state. |
| POST | `/api/agent/approval-notifications/[id]` | Require the signed-in recipient and valid write-CSRF token; idempotently mark that recipient's notice read and return `{ notification }`. Replays preserve the first `readAt`; another recipient receives the same not-found result as an absent row. |

The source migrations and portable-backup support are authored locally. Runtime database migration, production deployment and live Supabase behavior remain unverified and are not claimed.

### Business Agent Factory v1 (FR-285)

GET and POST `/api/businesses/[id]/agent-template` resolve the principal from the signed server session and require active, unexpired, non-suspended/non-revoked persisted OWNER Membership for the actual Business or its Tenant. Unknown/inactive and unauthorized targets share `404 BUSINESS_NOT_FOUND`. Payload roles/actor/Tenant never grant access. The [adopted contract](../change-requests/agent-factory/AGENT-FACTORY-V1.md) owns the eight acceptance criteria.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/businesses/[id]/agent-template` | Read-only preview: `200 {status: READY_TO_APPLY, template, snapshotDigest}` or `{status: ALREADY_APPLIED, config}`. Missing persisted config is never implicitly written. |
| POST | `/api/businesses/[id]/agent-template` | Required strict empty JSON object `{}`. `200 {status: APPLIED or ALREADY_APPLIED, config}`. One config and scoped attributed APPLIED audit commit together; identical replay preserves identity/content/timestamps and adds no audit. |
| PATCH, PUT, DELETE | `/api/businesses/[id]/agent-template` | `409 AGENT_FACTORY_CUSTOMIZE_UNSUPPORTED`, `AGENT_FACTORY_UPGRADE_UNSUPPORTED` or `AGENT_FACTORY_ROLLBACK_UNSUPPORTED` respectively, before reads/writes/provider effects. These refusal handlers do not resolve a session or accept a body. |

Supported verbs can return `401 AUTH_REQUIRED`, `404 BUSINESS_NOT_FOUND`, `409 BUSINESS_AGENT_CONFIG_VERSION_CONFLICT`, `500 BUSINESS_AGENT_CONFIG_CORRUPT` or `503` session resolution unavailable. Non-empty/invalid POST object returns `400`; malformed JSON falls through the shared handler's unexpected-error response. Config includes schema/template/config versions, DENY delegation, exact Tenant/Business scope, the five role/tool/policy snapshots, digest, applying Person and apply time. This is persisted configuration, not live-agent activation or a Gate F action grant.

Version diff 1.104.0b → 1.105.0b (2026-10-12): add the FR-270 Business WIG weekly-execution read/write contract and seven OWNER-scoped mutation handlers. Inventory: 342 route handlers, 343 OpenAPI paths, 448 operations. Local SQLite/PostgreSQL schemas, routes and migrations are implementation evidence; migrations are not production-applied and deployment is not claimed.

Version diff 1.102.0b → 1.103.0b (2026-10-05): add the approved FR-281/FR-282 report-only receiver candidate, POST `/api/growth/external-marketing-reports`. Inventory: 332 route handlers, 333 OpenAPI paths, 438 operations. Only dedicated report bearer authentication is accepted; no session/Enterprise fallback. PostgreSQL receiver runtime, live migration, credentials and deployment remain unqualified/unperformed.

| Method | Path | Contract |
|---|---|---|
| POST | `/api/growth/external-marketing-reports` | Exact canonical `zuri-marketing-report/0.1` UTF-8 JSON bytes, at most 256 KiB, no content encoding. Current active dedicated binding, deny-default Business machine policy and same-scope live initiative/plan are rechecked inside each native SQLite transaction/retry. 201 only after atomic evidence/audit commit, 200 identical authorized replay with the original strict receipt, 409 changed bytes under the same identity; generic 401 invalid/revoked report credential, 404 crossed scope, 413 oversized, 415 media/encoding, 422 invalid wire, 503 unavailable/contention. Every response is no-store. Receipt fields, whitelist/hash/retention and remaining acceptance gates are in the [approved physical design](../change-requests/marketing/ZURI-GO-REPORT-PHYSICAL-DESIGN.md) and [bounded verification](../change-requests/marketing/ZURI-GO-REPORT-IMPLEMENTATION-VERIFICATION.md). No native plan/review/decision or verified revenue write. |

Version diff 1.101.0b → 1.102.0b (2026-10-05): add GET `/api/growth/line-sales` for the read-only FR-278 executive dashboard and register it in OpenAPI. Inventory: 331 route handlers, 332 OpenAPI paths, 437 operations; local route only, no production activation claimed.

Version diff 1.100.0b → 1.101.0b (2026-09-27): add the two FR-022 retention-consent routes (ADR-093 1.2.0, "consent to retain = keep"): record and revoke, POST each. Inventory: 330 route handlers, 331 OpenAPI paths, 436 operations.

Version diff 1.99.0b → 1.100.0b (2026-09-27): add the SCM service's private core façade (ADR-111 D5, the ADR-108 D4 pattern), one dynamic path with POST only; 328 API route handlers, 329 OpenAPI paths and 434 operations. Not reachable with a browser session; no production route switch is claimed.

Version diff 1.98.0b → 1.99.0b (2026-09-27): add the `memory` operation (ADR-106 D2 Memory/Knowledge `read`/`append`/`receipt`) to the Conversation Runtime Core v1 enum. No route is added or removed; inventory unchanged.

Version diff 1.97.0b → 1.98.0b (2026-09-27): add the five FR-275 Marketing Insights GET routes (brands, summary, metric series, CSV export, content); they answer 503 INSIGHTS_NOT_CONFIGURED until a reporting source exists. Inventory: 327 route handlers, 328 OpenAPI paths, 433 operations.

Version diff 1.96.0b → 1.97.0b (2026-09-27): document the catalog-upload response as a separate stored-file and Knowledge-admission outcome (`fileStatus`, `knowledgeStatus`, optional `knowledgeCode`, `admission` omitted on a typed admission failure, HTTP 200 partial outcome). No route is added or removed.

Version diff 1.95.0b → 1.96.0b (2026-09-27): ADR-110 retires 20 Edge Device, harness and legacy executor paths (23 operations) from the 342-path / 449-operation Notion baseline. ADR-106 / SDD-110 adds one Conversation Runtime Core path with GET + POST; the composed inventory is 322 API route handlers, 323 OpenAPI paths and 428 operations. Native signed LINE ingress, PRP model-provider credentials, historical records and Knowledge/RAG remain; no migration or deployment is included.

Version diff 1.94.0b → 1.95.0b (2026-09-26): add the Business-scoped Notion OAuth connect/callback and signed receipt-only webhook endpoints (ADR-109); 341 API route handlers, 342 OpenAPI paths and 449 operations. Local implementation and migrations are not production-applied; provider setup remains an operator gate.

Version diff 1.93.0b → 1.94.0b (2026-09-24): DRAFT for the integrator — add the Market Intelligence service's private core façade (ADR-108 D4), one dynamic path; current inventory is 337 route-handler paths. Not reachable with a browser session; no production route switch is claimed.

Version diff 1.92.0b → 1.93.0b (2026-09-23): compose the three FR-268 Business Key Result paths with the two FR-272 PM approval gateway paths; current inventory is 336 route-handler paths. Executor admission remains an internal service boundary and production migration/deployment are not claimed.

Version diff 1.90.0b → 1.91.0b (2026-09-22): add the PM-owned execution trace
read/replay route for bounded PlanEnvelope, bundle and meeting-action evidence;
current inventory is 331 route-handler paths. Replay remains a local PM operation
and does not add producer changes to FUNG or Lalin AI.
Version diff 1.89.0b → 1.90.0b (2026-09-22): add the FUNG/Lalin AI meeting
recording-to-PM action handoff preview/commit routes and the owner-attested
meeting identity binding route; current inventory is 329 route-handler paths.

Version diff 1.88.0b → 1.89.0b (2026-09-20): add the six TASK-ZAI-053 supplier cost-sheet paths to the Procurement contract; current inventory is 328 route-handler paths. The migration is written locally and production application remains an ADR-057 operator gate.

Version diff 1.87.0b → 1.88.0b: add FR-254 Knowledge Console routes to the composed FR-252/TaskUsageLedger baseline; target 315 paths and 419 operations. Final composed verification and production delivery remain pending.

Version diff 1.86.0b → 1.87.0b: retain the composed FR-252 Feature operations and add the deployment-authenticated TaskUsageLedger read projection. Composition target is 309 paths and 412 operations; TaskUsageLedger is a pure projection with no database model or migration. Final composed verification and production delivery remain pending.

Version diff 1.85.0b -> 1.86.0b: preserve FR-254 Console and add the approved LINE local execution v2 context/tool routes to the running pricing and CRM baseline; inventory 304 paths and 404 operations. No baseline route is removed.

Version diff 1.83.0b → 1.84.0b: compose FR-253 pricing (six paths/seven operations) with the exact already-deployed CRM legal-hold path. Current inventory is 296 paths and 395 operations; no live CRM route is removed.

| Field | Value |
|-------|-------|
| **Version** | 1.113.0b |
| **Status** | Candidate — current route inventory with explicit deferred contracts |
| **Last Updated** | 2026-10-23 |

### Knowledge Studio document reads (FR-289)

Both routes resolve the current signed session and require installation-operator
authority on every request. They have no Business scope and perform no database
reads or writes. Responses use `Cache-Control: private, no-store` and `Vary: Cookie`.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/control/knowledge-studio/graph` | Returns `{ dataset, nodeIds, counts }` from the generated document graph and canonical document registry. The projection is bounded to 2,048 nodes, 8,192 edges and 32 sections; only indexed Markdown paths under `docs/` that exist on disk are included. `401` requires authentication, `403` requires installation-operator authority, and `503` means the generated graph is unavailable. |
| GET | `/api/control/knowledge-studio/document?nodeId=` | Returns `{ nodeId, path, markdown }` for a node ID from the current projection, resolving the exact indexed Markdown source under `docs/` (maximum 512 KiB). Unknown, stale or unsafe sources return `404`; authentication/authority refusals are `401`/`403`, and unavailable graph/source data is `503`. |

ทุก endpoint เป็น local route handler โดย protected routes ใช้ trusted request-session
seam; credential login ออก signed HttpOnly session cookie และไม่มี demo bypass. Six
endpoints — the two SoT decision verbs and, since ADR-067, the four knowledge
ingestion reporter verbs under `/api/pipelines/knowledge/[executionRunId]` —
additionally accept a non-interactive `Authorization: Bearer sdpk_...` FR-102
data-plane key, checked before the session seam and scoped to exactly one tenantId —
`POST /api/platform/sot/decisions` and `GET /api/platform/sot/decisions/export`. The
FR-019 Enterprise API surface (`POST /api/import/dry-run`, `POST /api/import/commit`,
`POST /api/import/bundle/dry-run`, `POST /api/import/bundle/commit`,
`GET /api/resolve`, and non-loopback `GET /api/docs`) likewise accepts a Tenant-bound
`Authorization: Bearer apik_...` FR-106 `ApiAccessKey`, checked before the session seam
and scoped on every request to the key's own Tenant; an invalid, revoked or missing key
answers identically to no credential. The FR-173 knowledge routes also accept an apik credential only when the runtime explicitly grants that service account the exact Tenant/Business read or write action; session access uses existing Business/Project authority. Other routes do not acquire those grants.
Error shape คือ
`{ error, issues? }` — 400 validation/domain, 401 auth, 404 not found,
503 session unavailable และ 500 unexpected failure

### Internal Conversation Runtime Core adapter (ADR-106 / SDD-110)

Private, versioned service boundary for the independent Conversation Runtime process.
GET is health-only; POST accepts the fixed operation enum in
`services/conversation-runtime/contracts/v1/operation.schema.json`. The service
bearer authenticates the process, not a caller-selected actor or Business. Core
derives and revalidates identity, Tenant/Business, account binding, consent and
erasure, transport epoch, lease and claim from authoritative state. There is no
generic execute endpoint. Both sides validate the v1 envelope and operation
results; request and response bodies are each capped at 64 KiB. The route inventory's
OpenAPI entry documents the bearer and envelope while the JSON Schema above owns
operation-specific payload fields.

The `memory` operation carries memory-sync opt-in turns (ADR-106 D2
Memory/Knowledge). `read` returns the Core-composed MSP thread context for the
claimed turn, `append` queues the completed exchange's answer, and `receipt`
either looks up the durable read/append receipt or records one MSP injection
receipt state around the runtime's model call. Every operation id is the job's
stable `${jobId}:memory-read`, `${jobId}:memory-append` or
`${jobId}:memory-injection`; Core remains the only MSP caller, applies the
legacy job, erasure and private-memory policy fences, and refuses `complete` for
a memory turn whose appended text differs from the committed answer.

| Method | Path | Contract |
|---|---|---|
| GET, POST | `/api/internal/conversation-runtime/v1/[operation]` | GET allows only `health`; POST allows only the fixed v1 operations. Strict bounded request/response envelopes, service bearer, deadline and idempotency/correlation fields. Core owns queue claim/lease/fencing, canonical Work writes and receipts, LINE sender and durable trace. Runtime owns turn orchestration and delivery coordination. |

### Retired Edge Device and harness API surfaces (ADR-110)

The active route inventory removes `/api/agent/heartbeat`, `/api/agent/line-asset-handoff`, `/api/agent/line-delivery`, `/api/agent/line-webhook`, `/api/assets/evidence/{id}/extraction-job`, all `/api/edge/pairing/*` and `/api/edge/extraction-jobs/*` paths, `/api/platform/edge-devices/credentials*`, `/api/platform/harness-pairing/*`, `/api/platform/harness-devices*`, and `/api/platform/programme-usage-reports/whoami`. These are 20 paths and 23 operations. Any later endpoint details for these routes are historical contract records only, not current handlers. Existing device, pairing, extraction-job, harness and usage-report rows remain stored; no migration or cleanup is included. The native signed `/api/line-oa/accounts/[id]/webhook` ingress and write-only PRP model-provider key flow remain active.

### Unknown API paths (FR-044)

| Method | Path | Success | Failure |
|---|---|---|---|
| GET, POST, PUT, PATCH, DELETE, OPTIONS | `/api/unknown-route` | none — internal fallback target | `404 { error: 'Not found', code: 'NOT_FOUND' }`, `Cache-Control: no-store`. `next.config.js` rewrites any `/api/*` request that no handler claims to this route; not a client-facing endpoint |

<!-- api-spec-counts: route_handlers=432 -->
### Public API v1 (FR-318 / ADR-133)

A separate surface for outside services. It is closed unless
`ZURI_PUBLIC_API_ENABLED="true"`; closed, every path answers `404`. Its typed
contract is `GET /api/v1/openapi.json`. Every refusal has the shape
`{ code, message, requestId, retryable, retryAfterSeconds? }`. Database
isolation for this surface (plan slice ESI-03) is not built, so it must stay
closed on any real deployment.

| Method | Path | Contract | Refusals |
|---|---|---|---|
| GET | `/api/v1/businesses` | service credential with scope `businesses:read` → `{ data: [{ id, code, name }], nextCursor }`: the ACTIVE Businesses the credential is bound to, ordered by id. Query `limit` (1 to 200, default 50) and `cursor` | `401 UNAUTHENTICATED` (also when the Tenant is not ACTIVE); `403 SCOPE_DENIED`; `400 VALIDATION_FAILED` / `INVALID_CURSOR`; `429 API_RATE_LIMITED`; `500 INTERNAL_ERROR` |
| GET | `/api/v1/openapi.json` | the OpenAPI 3.0.3 document of this surface; no credential, no Tenant data | `404 NOT_FOUND` while closed |
| GET, POST, PUT, PATCH, DELETE, OPTIONS | `/api/v1/[...path]` | not-found fallback for unknown v1 paths. A method a real v1 route does not export gets the framework's empty `405` | `404 NOT_FOUND` |

### Restaurant floor (FR-311 to FR-314 / ADR-130, ADR-131)

All need Business scope, a restaurant permission and the `tableService` switch
(`404` out of scope, `409 MODULE_DISABLED`). Writes are same-origin only.

| Method | Path | Contract | Refusals |
|---|---|---|---|
| GET | `/api/restaurant/floor` | `businessId`: Branches to open; with `branchId`: published plan, resources, table states, today's arrivals and queue, staff on duty | `404`; `409`; `422 BRANCH_NOT_FOUND` |
| GET | `/api/restaurant/floor-plan` | versions, the open draft and its checks | `404`; `409` |
| POST, PUT, DELETE | `/api/restaurant/floor-plan/draft` | start a draft (optionally `fromVersionId`), save the whole document with its `version`, discard it | `409 FLOOR_DRAFT_EXISTS \| FLOOR_DRAFT_CHANGED`; `422`; `400` |
| POST | `/api/restaurant/floor-plan/publish` | publish the draft; registers and archives booking resources in one audited transaction | `409 FLOOR_PLAN_INVALID \| FLOOR_DRAFT_CHANGED \| RESOURCE_HAS_ALLOCATIONS` |
| POST | `/api/restaurant/sessions` | seat a walk-in, a queue ticket or a reservation | `409 TABLE_OCCUPIED \| RESOURCE_UNAVAILABLE`; `422` |
| PATCH | `/api/restaurant/sessions/[id]` | `move`, `extend`, `close` or `clear` with the session `version` | `404`; `409 SESSION_CHANGED \| SESSION_NOT_OPEN` |
| GET, POST | `/api/restaurant/staff` | assignable staff and assignments; assign one shift | `409 ASSIGNMENT_OVERLAPS`; `422 PERSON_NOT_ASSIGNABLE` |
| DELETE | `/api/restaurant/staff/[id]` | remove an assignment | `404` |
### POS screen lock (FR-301 / ADR-127)

A locked Session answers `423 SESSION_LOCKED`; a PIN Session outside its allowed
routes answers `403 PIN_SESSION_RESTRICTED`.

| Method | Path | Contract | Refusals |
|---|---|---|---|
| GET | `/api/auth/pos-lock/status` | armed, locked, idle time, current user; staff names only while locked | `401` |
| POST | `/api/auth/pos-lock/heartbeat` | real input at the counter; cannot revive a locked Session | `401`; `423` |
| POST | `/api/auth/pos-lock/lock` | lock this counter | `401`; `409 POS_LOCK_NOT_ARMED` |
| POST | `/api/auth/pos-lock/unlock` | `{ personId, pin }`; new PIN Session and cookie | `401 PIN_INVALID`; `409 POS_NOT_LOCKED`; `429 PIN_BLOCKED`; `503 PIN_UNAVAILABLE` |
| GET, PUT | `/api/auth/pos-lock/settings` | OWNER: per-Business `{ enabled, idleSeconds, lockAfterSale }` | `404` |
| GET, PUT | `/api/auth/pos-lock/pins` | own PINs, or OWNER staff table; PUT `{ businessId, personId, pin, currentPassword? }` | `400 PIN_TOO_SIMPLE`; `403`; `429` |

### Booking, walk-in queue and queue displays (FR-308, FR-309, FR-310 / ADR-130)

Staff routes need the module switched on (`409 MODULE_DISABLED`) and a booking
permission (`404` otherwise; today only a Business OWNER holds one).

| Method | Path | Contract | Refusals |
|---|---|---|---|
| POST | `/api/businesses/[id]/preset` | `{version, preset: 'restaurant'}`; OWNER turns the restaurant modules on in one change | `409 MODULE_NOT_BUILT` while any of them is unbuilt |
| GET | `/api/booking/branches` | `?businessId`; active Branches | `404` |
| GET, POST | `/api/booking/resources` | list by `businessId`, `branchId`; create a zone, room, table or pool | `409 RESOURCE_CODE_TAKEN`; `422` |
| PATCH | `/api/booking/resources/[id]` | versioned change or archive | `409 RESOURCE_CHANGED`, `RESOURCE_HAS_ALLOCATIONS`, `RESOURCE_HAS_CHILDREN` |
| POST | `/api/booking/resources/[id]/blocks` | `{quantity?, reason, startAt, endAt?}` | `422` |
| GET | `/api/booking/blocks` | blocks in force or yet to start | `404` |
| POST | `/api/booking/blocks/[id]/end` | `{version}` | `409 BLOCK_CHANGED` |
| GET, PUT | `/api/booking/service-hours` | read, or replace the Branch's opening windows | `400`; `422` |
| GET | `/api/booking/availability` | free units and seats over `[startAt, endAt)` | `422 INTERVAL_INVALID` |
| GET, POST | `/api/booking/reservations` | list by interval; create with `items[]` | `409 RESOURCE_UNAVAILABLE`; `422 OUTSIDE_SERVICE_HOURS` |
| GET, PATCH | `/api/booking/reservations/[id]` | read or change before seating | `409 RESERVATION_CHANGED` |
| POST | `/api/booking/reservations/[id]/status` | `{version, status}` | `409 RESERVATION_TRANSITION_REFUSED` |
| GET, POST | `/api/booking/queue-tickets` | list today's and still-open tickets; issue one (`publicToken` returned once) | `422 BRANCH_NOT_FOUND` |
| PATCH | `/api/booking/queue-tickets/[id]` | `{version, status}`: call, skip, seat, cancel | `409 TICKET_CHANGED`, `TICKET_TRANSITION_REFUSED` |
| GET, POST | `/api/booking/displays` | list displays; create one and get its eight-digit pairing code | `404` |
| POST | `/api/booking/displays/[id]/revoke` | `{version}` | `409 DISPLAY_CHANGED` |

The three routes below take no browser session. Each answers `no-store`.

| Method | Path | Contract | Refusals |
|---|---|---|---|
| POST | `/api/display/pair` | `{code}` once within ten minutes; returns the display token; rate limited per address and overall | `401 PAIRING_CODE_INVALID`; `429` |
| GET | `/api/display/queue` | `Authorization: Bearer <display token>`; `{current, recent, updatedAt}`, numbers only | `401`; `409 MODULE_DISABLED`; `429` |
| GET | `/api/display/ticket` | `Authorization: Bearer <ticket token>`; the holder's `{number, status, ahead, current, updatedAt}` | `404` |

### CRM legal-hold compatibility (FR-245 / ADR-093 D6)

POST `/api/crm/customers/[customerId]/legal-hold` preserves the approved CRM
peer release while Phase B is composed. Body: `{ businessId, reason, endDate }`,
with a future calendar date `YYYY-MM-DD`. The caller needs CRM visibility and
Business ownership; Customer scope is bounded by that Business's Tenant.
Success returns `{ customerId, legalHoldId, reason, endDate, recordedAt }` and
records `LEGAL_HOLD_RECORDED`. Identity erasure retains the archive key while
an active hold exists and reports that pending state independently of PM text
erasure. This is source compatibility, not a new production verification claim.

Version diff 1.83.0b → 1.84.0b: preserve the peer CRM legal-hold route alongside
the CSRF issuer; 291 handler paths and 389 runtime operations.

### API-write CSRF issuer (FR-252-P2)

GET `/api/auth/csrf` returns the strict `{ token, expiresAt }` DTO for a live
persisted session. The API-write audience is `zuri_api_write.v1`; expiry is the
earlier of 15 minutes and the live session expiry. Responses are `no-store`,
provide no CORS token, and clients keep the token only in memory. Issuance
requires the configured `PUBLIC_BASE_URL` Origin; an absent Origin is accepted
only with `Sec-Fetch-Site: same-origin` or a same-origin Referer. The token grants
no Business capability and cannot be replaced by plugin-consent tokens.

Refusals use `{ code, message, requestId, retryable }` with matching
`X-Request-ID`: 401 `AUTH_REQUIRED`, 403 `CSRF_INVALID`, or 503
`SESSION_UNAVAILABLE`. The published Swagger uses the issuer's runtime Zod
schemas.

### Same-origin guard for API writes (FR-252, ADR-097)

Every `POST`, `PUT`, `PATCH` and `DELETE` under `/api/**` passes through `src/middleware.js` before its route handler. A present `Origin` must equal the `PUBLIC_BASE_URL` origin (when configured) or the request host (first `X-Forwarded-Host` value, else `Host`) with the same scheme (the configured origin's, else the first `X-Forwarded-Proto` value, else any); `Origin: null`, an empty or an unparsable value is refused. With no `Origin`, `Sec-Fetch-Site: cross-site` or `same-site` is refused. Bearer, signature and service callers send neither header and pass. A refusal is `403 { code: "CSRF_INVALID", message, requestId, retryable: false }` with `Cache-Control: no-store` and a matching `X-Request-ID`, returned before authentication, so it applies equally to sign-in, signup, password reset and sign-out. The session-bound `X-CSRF-Token` routes keep their own, stricter check on top. `GET`, `HEAD` and `OPTIONS` are not guarded, and no route sets CORS headers. The Identity diagram, section 7, records the coverage test and the empty cross-origin allowlist. No route is added; the inventory is unchanged.

### Phase B Feature reads (FR-252 W3)

| Method | Route | Response |
|---|---|---|
| GET | `/api/projects/[id]/feature-view` | FeatureView: each eligible Project WorkItem counted once, including unlinked work |
| GET | `/api/projects/[id]/features` | FeatureRecordPage: lifecycle filter and owner-only deleted tombstones |
| GET | `/api/projects/[id]/features/[featureId]` | FeatureRecord: current scoped Feature and explicit relationships |
| GET | `/api/projects/[id]/governance-snapshots` | GovernanceSnapshotPage: owner-only minimal metadata |

The detail GET supplies the strong Feature ETag. The aggregate GET supplies
Business owners an ETag over all Feature ids/versions/deletion instants,
including tombstones in the same read transaction; shared readers receive no
graph token. Public DTO bodies remain unchanged. Per-record AVAILABLE/PINNED
evidence requires Doc27's bound-commit verifier. Missing checkout, invalid
proof, wrong key or revision preserves historical references with UNAVAILABLE
and null canonicalSubject; snapshot metadata alone is never key proof.

These reads use the actual strict FeatureView, FeatureRecord,
FeatureRecordPage and GovernanceSnapshotPage schemas. The hierarchy is proved
before child reads. Results are no-store. List cursors are signed and scoped;
Feature aggregates stop at 200 rows and pages at 50. Tombstones and snapshot
metadata retain their owner-capability rules. Reads do not update progress,
audit or receipts. Swagger includes aggregate 413, bounded-query 400 and
snapshot-capability 403 refusals.

### Phase B Feature writes and provenance (FR-252 W4/W5)

| Method | Route | Contract |
|---|---|---|
| POST | `/api/projects/[id]/features` | FeatureCreateInput; 201 MutationReceipt on first creation, 200 on same-intent replay |
| PATCH | `/api/projects/[id]/features/[featureId]` | FeaturePatchInput; base fields/lifecycle with Feature CAS |
| DELETE | `/api/projects/[id]/features/[featureId]` | Feature CAS; soft-delete the active relationship cohort |
| PUT | `/api/projects/[id]/features/[featureId]/contributions` | ContributionsReplaceInput; complete supporting Domain set |
| PUT | `/api/projects/[id]/features/[featureId]/work-links` | WorkLinksReplaceInput; per-WorkItem allocation validation |
| PUT | `/api/projects/[id]/feature-work-links` | FeatureWorkGraphInput; exact affected membership under graph CAS |
| PUT | `/api/projects/[id]/features/[featureId]/requirement-bindings` | RequirementBindingsReplaceInput; verified canonical revision membership |
| POST | `/api/projects/[id]/features/[featureId]/restore` | Feature CAS; matching deletion cohort, atomic allocation conflict refusal |
| POST | `/api/projects/[id]/governance-snapshots` | CaptureSnapshotInput; 201 SnapshotCaptureResult `{snapshot,receipt}`, 200 replay |

Every write requires live session authority, exact configured Origin,
X-CSRF-Token and Idempotency-Key. Existing-target writes additionally require
If-Match. Session/CSRF and complete Project scope precede body normalization;
the locked transaction re-proves live authority before receipt replay/effects.
One effect, receipt and AuditEvent commit atomically. Responses are no-store
with matching ETag and X-Request-ID. Errors use the strict
`{code,message,requestId,retryable,currentVersion?,currentEtag?,fields?}` shape:
400 malformed input, 401 authentication, 403 CSRF/capability, redacted 404,
409 conflict, 412 stale CAS, 422 invariant, 428 missing CAS and retryable 503.

Capture accepts only repositoryId, commitSha, manifestHash and SourceManifest
version 1.0.0. The server verifies bounded raw blobs from the exact commit and
operator-registered checkout. Only VALID evidence is persisted; refusal adds
no snapshot, receipt or audit. No public request or response carries an
absolute checkout root. The source verifier and actual runtime Zod schemas
are documented by Swagger; explicit oneOf refinements retain pair and receipt
discriminator rules that cannot be inferred from Zod superRefine alone.

### Local model residency by business hours (FR-244, 2026-09-16)

ADR-094 D6 option A. The compute-owned edge worker polls this to decide whether to keep the local model pinned (`keep_alive: -1`) or release it (`keep_alive: 0`). ADR-061 keeps every LINE identity off this wire, so the answer is one aggregate boolean across every server-enabled `LineOaAccount` — never an account id, a schedule, or which account is currently open.

| Method | Route | Contract | Failure |
|---|---|---|---|
| POST | `/api/edge/model-residency` | **withdrawn (FR-265, ADR-100 D2; ADR-110 D1)** the residency poll existed so a compute-owned edge worker could decide whether to hold a local model in VRAM. No Edge Device worker remains in the current product path; FR-244's declared business hours are unchanged and still shed the model answer for the out-of-hours reply. |

### Programme usage reports (FR-218, 2026-09-13)

ADR-086 D5. An agent without local session logs reports one session's usage for one programme task. Deployment-authenticated like the LINE worker: the bearer is compared in constant time before the body is read, and no browser viewer is resolved.

| Method | Route | Contract | Failure |
|---|---|---|---|
| POST | `/api/platform/programme-usage-reports` | implemented (FR-218): under `Authorization: Bearer $ZURI_PROGRAMME_USAGE_TOKEN` (at least 32 characters), `{ source, sessionId, taskCode, model?, inputTokens, cacheWriteTokens, cacheReadTokens, outputTokens, requestCount, activeMinutes, startedAt, endedAt }` (strict — no other field, so no prompt or response content) is stored once per `(source, sessionId)` in `ProgrammeUsageReport`; `201 { report, replayed: false }` on create (audited `PROGRAMME_USAGE_REPORT` / `REPORTED`), `200 { report, replayed: true }` when the same payload arrives again. `/control/roadmap` merges the rows with the meter's figures, skipping a session the meter already counted | `401 USAGE_REPORT_CREDENTIAL_REQUIRED`; `400 USAGE_REPORT_INVALID` with `issues`; `404 PROGRAMME_TASK_UNKNOWN`; `409 USAGE_REPORT_CONFLICT` (same session, different payload); `503 USAGE_REPORT_UNAVAILABLE` (database, including a migration not yet applied) |

### Platform telemetry; harness attribution retired (ADR-110)

ADR-110 retires the FR-220/FR-221 harness pairing, device-management and `whoami` routes. Harness credentials are no longer accepted for usage reports. Existing credentials and reports remain stored; no data cleanup occurs here. The unrelated Platform telemetry endpoints below remain active.

| Method | Route | Contract | Failure |
|---|---|---|---|
| GET | `/api/platform/error-events` | implemented (FR-247): installation operator only, audited `ERROR_EVENTS_READ`; `{ events: [{ id, fingerprint, name, message, frames, occurrenceCount, firstSeenAt, lastSeenAt, correlationId, route, resolvedAt, resolvedByPersonId }] }`, active rows before resolved ones, newest active first — never request/response content | `404` for any non-operator |
| PATCH | `/api/platform/error-events/[id]` | implemented (FR-247): operator only, audited `ERROR_EVENT_RESOLVED`; sets `resolvedAt`/`resolvedByPersonId`, stops the fingerprint counting as active | `404` for any non-operator |
| POST | `/api/platform/usage-events` | implemented (FR-248, FR-249): any signed-in person records their own `{ kind: PAGE_VIEW \| ACTION, route?, actionName? }` — a PAGE_VIEW never carries `actionName`, an ACTION never carries `route`; `actionName` is a static label matching `^[\w.:@/-]{1,120}$`, never free text | `400 USAGE_EVENT_KIND_INVALID \| USAGE_EVENT_ROUTE_INVALID \| USAGE_EVENT_ACTION_NAME_INVALID \| USAGE_EVENT_ROUTE_CARRIES_NO_ACTION_NAME \| USAGE_EVENT_ACTION_CARRIES_NO_ROUTE` |
| GET | `/api/platform/usage-events` | implemented (FR-248, FR-249): installation operator only, audited `USAGE_EVENTS_READ`; `{ pageViews: [...], actions: [...] }`, each row `{ target, recentCount, rolledUpCount, totalCount, byPerson }` — `byPerson` reflects only the last 90 days, the only window this carries a person for (ADR-095 D3) | `404` for any non-operator |
| POST | `/api/platform/usage-events/rollup` | implemented (FR-249, NFR-023): deployment-bearer-authenticated (`ZURI_USAGE_ROLLUP_TOKEN`), once-a-day idempotency guard; moves every `UsageEvent` row past its 90-day window into a person-free daily rollup and deletes the rows moved, one audit event per run (same shape as `/api/crm/retention-sweep`) | `401` missing/wrong bearer; `503` on an unhandled failure |
| GET | `/api/platform/task-usage-ledger?taskCode=` | implemented locally (TaskUsageLedger v1): deployment-bearer-authenticated, read-only redacted projection over explicit taskCode reports; plan prediction and measured actual remain separate, lane-only usage is never allocated, optional taskCode filters one known programme task | `401 TASK_USAGE_LEDGER_CREDENTIAL_REQUIRED`; `404 PROGRAMME_TASK_UNKNOWN`; `503 TASK_USAGE_LEDGER_UNAVAILABLE` |

`POST /api/platform/programme-usage-reports` accepts only the deployment bearer after ADR-110; the old harness attribution path is retired. Existing report rows retain their historical person/installation attribution and are not rewritten.

FR-239 (ADR-086 D7): the active report body may carry an optional, strict `detail` object — `reasoningTokens`, `cacheWrite5mTokens`, `cacheWrite1hTokens`, `webSearchRequests`, `webFetchRequests`, `prompts`, `toolCalls`, `toolErrors`, `toolDenials`, `compactions`, `apiErrors` (integers), `tools` (≤ 300 names matching `^[\w.:@/-]{1,120}$`, each `{ calls, errors }`) and `models` (≤ 30 names, each a request count); any other key is `400 USAGE_REPORT_INVALID`, so no text can be stored. The detail is part of the replay digest; the former plugin parser contract remains in [retired Zuri harness plugin specification](../ZURI-HARNESS-PLUGIN-SPEC.md) §6–7 as historical detail.


### Historical Edge Device browser/QR pairing (FR-144; retired by ADR-110)

The `/api/edge/pairing/*` handlers and pairing page are retired. Historical credentials and pairing records remain stored; no automatic revocation or production data operation is included.

### Enterprise IAM MFA & WebAuthn Passkeys (FR-094, FR-095, FR-096, 2026-09-12)

| Method | Route | Contract | Failure |
|---|---|---|---|
| POST | `/api/auth/mfa/totp/enroll` | Authenticated viewer initiates RFC 6238 TOTP enrollment; returns secret and provisioning URI. | 401 auth; 400 validation; 404 person |
| POST | `/api/auth/mfa/totp/verify` | Confirms pending factor with initial 6-digit code; elevates session to AAL2. | 401 auth; 400 invalid code; 404 factor |
| GET | `/api/auth/mfa/factors` | Lists registered MFA factors (secrets redacted). | 401 auth |
| DELETE | `/api/auth/mfa/factors` | Revokes registered MFA factor. | 401 auth; 400 validation; 404 factor |
| POST | `/api/auth/step-up` | Re-verifies MFA factor to elevate session assurance to AAL2. | 401 auth; 400 invalid code |
| POST | `/api/auth/webauthn/register/options` | Authenticated viewer requests WebAuthn creation options and challenge. | 401 auth |
| POST | `/api/auth/webauthn/register/verify` | Completes passkey registration, verifies attestation, stores PasskeyCredential, elevates session. | 401 auth; 400 invalid response/challenge; 409 already registered |
| POST | `/api/auth/webauthn/login/options` | Requests passkey assertion options and challenge (optionally filtered by email). Rate limited per client address (60 per 15 min, one bucket shared with verify) and per email (20 per 15 min). | 400 validation; 429 `{ success: false, error: "PASSKEY_LOGIN_RATE_LIMITED", retryAfterSeconds }` with `Retry-After` |
| POST | `/api/auth/webauthn/login/verify` | Verifies passkey assertion signature, creates new AAL2 session, and sets cookie. Rate limited per client address (the bucket shared with options) and per credential id (20 per 15 min). | 400 invalid response; 401 invalid credentials; 429 `PASSKEY_LOGIN_RATE_LIMITED` as above |
| GET | `/api/auth/webauthn/credentials` | Lists active passkeys for authenticated Person. | 401 auth |
| DELETE | `/api/auth/webauthn/credentials` | Revokes registered passkey credential. | 401 auth; 400 validation; 404 passkey |
| POST | `/api/auth/webauthn/step-up` | Re-asserts passkey to elevate existing session assurance to AAL2. | 401 auth; 400 verification failure; 403 forbidden |

Pending capabilities are process-local and capacity bounded; restart/replica change
requires a fresh request. No database migration or production activation is claimed.

This appendix is the human-readable API inventory. The exact machine-readable
request/response schemas are generated by `GET /api/docs` from the live Zod
contracts. A row marked **implemented** must have a corresponding `src/app/api/**/route.js`
handler; a row marked **deferred** is a planned lifecycle contract and is not a
production capability or current route.

## Contract standard for every current endpoint

Each current endpoint is complete only when its owning feature note and live
OpenAPI contract answer all of the following:

| Contract field | Required rule |
|---|---|
| Method and path | exact method/path, including dynamic parameter names |
| Authentication and scope | trusted server viewer/session; Business/Project scope is resolved server-side |
| Request | query, path and body validation; client cannot choose authority or hidden scope |
| Success DTO | stable JSON shape or documented stream/download; no raw Prisma graph |
| Failure matrix | at least validation, auth, not-found/forbidden, unavailable and unexpected failure as applicable |
| Side effects | transaction, audit, external port and cache behavior are named; read routes declare no mutation |
| Limits | pagination/window, hard maximum and truncation semantics are explicit for collections |
| Idempotency/concurrency | retry behavior, unique constraints or version/CAS rule is explicit for mutations |
| Evidence | feature/ADR/SDD reference plus unit, integration or E2E proof where the contract is security-sensitive |

This appendix groups related routes to avoid a second hand-maintained schema
registry. The generated OpenAPI document is the exact request/response authority;
the tables below are the human contract and status authority.

## Scope

| Method | Path | ทำอะไร |
|---|---|---|
| GET | `/api/scope` | รายการ portfolio/tenant/business/workspace/project ทั้งหมด |
| POST | `/api/scope` | สร้าง scope entity: `{entity: portfolio\|tenant\|business\|workspace\|legalEntity\|branch, data}` · `businessInGroup` (FR-074 c) วาง Tenant ใหม่ได้เฉพาะใน Portfolio ที่ผู้เรียกเป็น OWNER ของ Workspace เท่านั้น: `portfolioId` ของผู้อื่นตอบ `404 Portfolio not found` เหมือนไม่มีอยู่; ไม่ระบุและเป็นเจ้าของหลาย Workspace ตอบ `400 PORTFOLIO_REQUIRED`; ไม่มี Workspace ของตัวเองตอบ `400 WORKSPACE_REQUIRED` (installation operator ไม่เปลี่ยน) |
| GET | `/api/viewer` | viewer gate สำหรับ Home: role + ธุรกิจ/โดเมนที่เห็นได้จาก `resolveViewer()` |
| GET | `/api/profile` | resolved local account, linked identity state, and local session boundary |
| PATCH/DELETE | `/api/workspaces/[id]` | แก้ไข / archive workspace |
| GET | `/api/business/strategy?businessId=` | Business-scoped Roadmap, two/three ordered goal horizons, and goal progress read model (FR-041) |
| GET | `/api/people?businessId=` | viewer-filtered Business People Directory over Employment, with system access derived from Membership (FR-042, FR-193) |
| POST | `/api/people/employment` | create an Employment record — an HR fact that grants no access of its own (FR-193, BR-034) |
| PATCH | `/api/people/employment/[employmentId]` | one named `action`: `on_leave`, `reinstate`, or `end` (which requires a `reason`). ENDED is terminal — a re-hire is a new row, never a reopened one (FR-193, ADR-078 D1) |

## Business Strategy mutation (FR-059)

OWNER-only writes. `src/modules/business` stays a read slice (SDD-032) — every
handler here delegates to `src/modules/project-manager/application/business-strategy-mutation-service.js`,
which records one `AuditEvent` per mutation and returns the same serialized
Roadmap/Goal shape the FR-041 GET already produces. A `BusinessRoadmap` always
has 2–3 `horizons`; a Goal↔Project link is rejected when the Project's owning
Business differs from the Goal's (FR-043 isolation, extended to writes).

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/business/roadmaps` | `{businessId, title, description?, status?, startAt?, targetAt?, horizons: [{key, label, position, description?, targetAt?}, ...]}` (2–3 entries) | serialized Roadmap |
| PATCH | `/api/business/roadmaps/[id]` | partial of the same fields; `horizons` present ⇒ reconciled by `key` (2–3 entries); removing a key that still has goals attached is refused, not silently orphaned | serialized Roadmap |
| POST | `/api/business/goals` | `{businessId, roadmapId?, horizonId, title, description?, status?, priority?, progress?, startAt?, targetAt?}` — `horizonId` is required | serialized Goal |
| PATCH | `/api/business/goals/[id]` | partial of the same fields; `horizonId`/`roadmapId` may move a Goal but never explicitly clear it | serialized Goal |
| POST | `/api/business/goals/[id]/projects` | `{projectId}` | serialized Goal (with the link); re-linking an already-linked Project is `409` |
| DELETE | `/api/business/goals/[id]/projects/[projectId]` | — | serialized Goal (without the link) |
| PATCH | `/api/businesses/[id]/capabilities` | `{version, capability: 'physicalStock', enabled}` — OWNER-scoped, expected-version CAS (FR-169) | `{id, version, capabilities: {physicalStock: boolean}}`; `409` on a stale `version`, `404` on an unknown Business, `400` if the viewer does not own it |
| PATCH | `/api/businesses/[id]/knowledge-candidates-toggle` | `{version, enabled, requestedBy, reason?}` — OWNER-scoped, expected-version CAS (FR-236, ADR-090 D6, TASK-ZAI-099); `requestedBy` records who asked, distinct from the acting principal | `{id, version, knowledgeCandidatesEnabled: boolean}`; `409` on a stale `version`, `404` on an unknown Business, `400` if the viewer does not own it or omits `requestedBy` |

Isolation failures (`Roadmap does not belong to Business`, `Horizon does not
belong to Business`, `Project does not belong to Business`, a mismatched
`horizonId`/`roadmapId` pair, or a duplicate horizon `key`/`position`) return
`400`. All six mutations also require the target Business to be in the
viewer's `visibleBusinessIds` (not just `role === 'OWNER'`, which is a global
grant) — see FR-059-business-strategy-mutation.md §1.

## Business Key Results (FR-268, ADR-101 D6 Phase 1)

OWNER-only writes, same authority as the Business Strategy mutations above
(D4 — narrower per-assignee check-in authority is a later FR). Every handler
delegates to `business-strategy-mutation-service.js`'s Key Result functions,
which record one `AuditEvent` per mutation and recompute the parent Goal's
`progress` in the same transaction once it holds a non-archived Key Result
(SDD-107, BR-044) — see FR-268's own feature note for the full contract.

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/business/goals/[id]/key-results` | `{title, metric, unit, baseline, target, direction?, dueAt?, ownerPersonId?, confidence?}` — `target` must differ from `baseline` (FR-271 Measurable) | serialized Key Result |
| PATCH | `/api/business/key-results/[id]` | partial of the create fields, plus `status` (`ACTIVE`\|`ARCHIVED`) — archiving is this patch, there is no separate archive verb | serialized Key Result |
| POST | `/api/business/key-results/[id]/check-ins` | `{value, confidence, note?}` — `weekStartAt` is never a client field; the server buckets by `weekStartFor(now)` (Monday 00:00 Asia/Bangkok) and a second check-in the same week upserts rather than duplicating | serialized Key Result (current value, recomputed `progress`/`expectedProgress`, full `checkIns` history) |

A Key Result's `progress`/`expectedProgress`/`status` are never stored columns
— both are recomputed on every read from `(baseline, target, direction,
latest check-in)` (SDD-107), the same pure calculators the Key Result
list/modal UI uses for its live preview.

## Business KPI scorecard (FR-269, ADR-101 D1)

Business Strategy reads add exactly four KPI perspective groups, including empty
groups. KPI result status is derived from the latest observation, direction,
target and OWNER-defined warning threshold; it is separate from the FR-060
composite health score. Cadence is descriptive only.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/business/strategy?businessId=...` | Existing Strategy response plus `kpis: [{perspective, kpis: [...]}, ...]` in the fixed order `FINANCIAL`, `CUSTOMER`, `INTERNAL_PROCESS`, `LEARNING_GROWTH`. Each KPI includes `id`, `businessId`, `name`, `perspective`, `unit`, finite `target` and `warningThreshold`, `direction`, `cadence`, lifecycle `status`, timestamps, `latestObservation` (nullable), and derived `resultStatus` (`NO_SIGNAL`, `OK`, `WARN`, `BAD`). Only ACTIVE KPIs are included. No KPI value contributes to composite health. |
| POST | `/api/business/kpis` | OWNER-only `{businessId, name, perspective, unit, target, warningThreshold, direction?, cadence?}`. `perspective` is one of the four above; target/threshold are finite numbers; direction defaults to `UP`, cadence to `MONTHLY`; `UP` requires `warningThreshold < target`, `DOWN` requires `warningThreshold > target`. Returns the serialized KPI with `NO_SIGNAL` until an observation exists. |
| PATCH | `/api/business/kpis/[id]` | OWNER-only partial KPI fields; optional `businessId` is a scope assertion and cannot move the KPI. `{status: 'ARCHIVED'}` archives it; there is no DELETE handler. Expected-version compare-and-swap returns `409` on a concurrent change. Returns the serialized KPI. |
| POST | `/api/business/kpis/[id]/observations` | OWNER-only `{value, observedAt?, note?, businessId?}`; value must be finite, optional `businessId` must match the stored Business, omitted `observedAt` uses server acceptance time, and future times are rejected. Each call appends an immutable observation and records an audit event; there is no observation edit/delete handler. Returns the updated serialized KPI. |

Invalid values, thresholds, future timestamps and crossed Business assertions
return `400`; non-OWNER writes return `403`; archived observations and stale
compare-and-swap writes return `409`. Observation ordering is `observedAt DESC`,
`createdAt DESC`, then `id DESC`. The additive migration files are artifacts;
no production migration or deployment is implied.

## Business WIG weekly execution (FR-270)

Strategy adds `wigExecution` to the existing response: active WIGs with their
lead measures and five weeks of values, current/next-week commitments, the
current-week session, and persisted sessions more than seven days overdue. The
projection is additive and does not change Goal, Key Result, KPI, or composite
health calculations. A Business may have at most two non-archived WIG Goals;
each WIG's optional lag Key Result must be active and belong to that same Goal.
Writes are OWNER-only, Business-scoped, audited and serialized on the Business
row. Week keys are Mondays at 00:00 Asia/Bangkok.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/business/strategy?businessId=...` | Existing Strategy fields plus `wigExecution`: active WIGs, five weeks of lead-measure values, current/next-week commitments, current session, and persisted overdue sessions. |
| PATCH | `/api/business/goals/[id]/wig` | `{isWig, lagKeyResultId?}` — toggles a Goal as a WIG or assigns/clears its same-Goal active lag Key Result; clearing WIG status also clears the lag reference. |
| POST | `/api/business/goals/[id]/lead-measures` | `{name, unit, weeklyTarget, direction?}` — creates a lead measure under an active WIG. |
| PATCH | `/api/business/lead-measures/[id]` | Partial `{name?, unit?, weeklyTarget?, direction?, status?}`; archival retains historical values. |
| POST | `/api/business/lead-measures/[id]/values` | `{weekStartAt, value, note?}` — finite value for the current or a past Bangkok week; corrections append immutable history. |
| POST | `/api/business/weekly-commitments` | `{businessId, weekStartAt, ownerPersonId, leadMeasureId?, title}` — current or next week; assignee must be a direct active member of the Business. |
| PATCH | `/api/business/weekly-commitments/[id]` | `{done: boolean}` — explicit completion state; replaying the same state is idempotent. |
| PUT | `/api/business/wig-sessions/steps` | `{businessId, weekStartAt, step, completed}` where `step` is `REPORT`, `SCOREBOARD`, or `PLAN`; current or past week, explicit idempotent state update. |

Weekly values are append-only; commitments and session steps are mutable audited
state. Backup export/restore includes the four execution models in dependency
order. These local migrations are not applied to production.

## Entry and Business Routing (FR-044 and FR-046 implemented beta)

`/login` authenticates an email or account code and password through
`PersonCredential`; successful login issues a signed expiring HttpOnly session and
Business Routing consumes the resulting viewer-scoped entry response. No local-demo
session capability or seeded-owner authentication fallback exists.

| Interface | Contract |
|---|---|
| `GET /api/viewer` | Compatibility endpoint resolved from the same trusted request session; not used by Business Routing. |
| `GET /api/scope` | Internal broad scope-management compatibility interface; entry surfaces do not request it. Production hardening remains separately gated. |
| `BusinessShell guard` | Not an API route: `/overview` and Business domain routes require an authorized `activeBusinessId`; missing selection resolves to `/businesses`, and missing viewer resolves to `/login`. |

The historical FR-044 routing slice did not choose an auth provider; its current
credential implementation is governed by FR-046 and ADR-017. Hosted OIDC, LINE Login,
account recovery, MFA and device management remain separate identity work.

## Verified channel onboarding and identity binding (FR-097 / ADR-045)

Verified channel onboarding and link token lifecycle binding external channel users
(such as LINE OA accounts) to canonical Tenant Person identities. Until an identity is
verified, channel users remain in `PENDING` status and sensitive agent tool executions
fail-closed (`IDENTITY_PENDING`).

| Method | Path | Contract |
|---|---|---|
| POST | `/api/identity/link-tokens` | Issues a single-use time-bounded (`ttlSeconds`, default 900) link token for a tenant/person. Requires authenticated viewer session (`401 AUTHENTICATION_REQUIRED`). Returns `{ token, tokenId, expiresAt }`. |
| POST | `/api/identity/link-tokens/redeem` | Single-use bearer token redemption binding channel account (LINE user) to canonical Person identity (`merge: true` re-points existing unlinked principal). Activates `ChannelIdentity` (`ACTIVE`, sets `verifiedAt` and `linkedAt`). Returns 400 if expired, already consumed, or invalid. |
| GET | `/api/identity/channel-identities` | Query verification status of a channel identity for given `tenantId` and `providerSubject` (optional `channelAccountId`, `channel='LINE'`). Returns `{ found, id, personId, status, verified, verifiedAt, linkedAt, revokedAt }`. |

## Meeting identity binding and action intake (FR-069 / ADR-025)

FUNG and Lalin AI publish meeting events with their own user identifiers. These
routes resolve those identifiers to the canonical Tenant `Person` before PM
work is created. The source application supplies only its provider and subject;
it never supplies a canonical `personId` for an action. Binding is an
owner-attested operation, and action intake is workspace-scoped, idempotent and
single-writer through the PlanEnvelope importer. Unresolved assignees remain
visible as PM review warnings rather than becoming an unverified assignment.

| Method | Path | Contract |
|---|---|---|
| POST | `/api/identity/meeting-bindings` | Owner/operator-attested `{ tenantId?, personId?, sourceApp: FUNG\|LALIN_AI, sourceUserId }` binding. Creates or reactivates a verified `ExternalIdentity` for the canonical Person; refuses an active subject already bound to another Person. |

## Project execution trace and replay (FR-069 / FR-070 / ADR-102)

Project Manager owns the durable run, ordered step and attempt evidence for
PlanEnvelope, bundle and meeting-action commits. The response is scope-filtered
to the requested Project and exposes bounded hashes, failure evidence, audit links
and replay lineage; it never exposes transcript/audio/provider secrets.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/projects/[id]/execution-runs/[executionRunId]` | Returns the authorized PM execution run with ordered steps and attempts; a missing or out-of-scope run is indistinguishable from not found. |
| POST | `/api/projects/[id]/execution-runs/[executionRunId]/replay` | `{ mode: "full"\|"partial", stepKeys? }` replays the retained bounded PlanEnvelope snapshot into a new run with new execution IDs and source lineage; partial replay must include the commit step. |

## Project Manager approval gateway (FR-272 / ADR-103)

Effectful Agent/Fleet steps are admitted only through a PM-owned exact-hash
approval request. The browser can read the scoped reviewer projection and
submit a decision; request creation and executor admission remain application
service boundaries. The response never includes transcript, audio, provider
credentials, executable imported code or the short-lived executor receipt.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/projects/[id]/approvals` | FR-302: authorized Project reader. Returns `{ approvals[], pendingCount, truncated, limit }` for every approval request of the Project (newest 200), with requester and decider names, `ownRequest` and `canDecide`; a PENDING row past expiry reads as `EXPIRED`. Writes nothing; decisions use the route below. `404` for an unreadable Project |
| GET | `/api/projects/[id]/activity` | FR-304: authorized Project reader. Query `page`, `limit` (1-100, default 50), `entityType`. Returns `{ events[], entityTypes[], page, limit, total, hasMore }`; each event carries time, action, record type, id and title, and actor name, never payloads or before/after snapshots. `404` for an unreadable Project |
| GET | `/api/projects/governance-overview` | FR-305: query `businessId`. Returns `{ projects[] }` with `pendingReviews`, `requiredGates`, `openRequiredGates`. `404` for a Business the viewer cannot see |
| GET | `/api/projects/[id]/execution-runs/[executionRunId]/approvals` | Returns `{ executionRunId, approvals[] }` for the authorized Project/run. Each row carries the immutable action/scope/effect/hash/expiry digest and bounded redacted summaries. |
| POST | `/api/projects/[id]/execution-runs/[executionRunId]/approvals/[approvalRequestId]/decision` | Body `{ decision: "APPROVE"\|"REJECT", reason? }`; re-resolves the reviewer capability in the Business scope, refuses requester self-approval, expiry and stale PM input, then records the CAS decision and AuditEvent. |

## Multi-Factor Authentication (TOTP) and Session Assurance (FR-094, FR-095, FR-096 / ADR-045)

P2 Enterprise IAM capabilities: RFC 6238 TOTP enrollment and challenge verification,
session assurance levels (AAL1 standard single-factor, AAL2 multi-factor), and time-bounded
step-up authentication elevation for sensitive administrative operations.

| Method | Path | Contract |
|---|---|---|
| POST | `/api/auth/mfa/totp/enroll` | Starts TOTP factor enrollment for current user. Generates 160-bit cryptographically secure Base32 secret and `otpauth://` URI. Requires active viewer session. Returns `{ factorId, secret, uri }`. |
| POST | `/api/auth/mfa/totp/verify` | Confirms enrollment with initial 6-digit TOTP code, activates factor (`ACTIVE`), and elevates current session to `AAL2`. Requires active viewer session. |
| GET | `/api/auth/mfa/factors` | Lists registered MFA factors for current user with secrets redacted. Requires active viewer session. Returns `{ factors: [{ id, type, label, status, verifiedAt, createdAt }] }`. |
| DELETE | `/api/auth/mfa/factors` | Revokes an MFA factor (`status: 'REVOKED'`). Body: `{ factorId }`. Requires active viewer session. |
| POST | `/api/auth/step-up` | Re-verifies user via active MFA challenge code and elevates current session to `AAL2` for a 15-minute window (`elevatedUntil`). Returns `{ elevated: true, assuranceLevel: 'AAL2', elevatedUntil }`. |

The factor secret is sealed at rest (SEC-029, ADR-088): the enrollment reply is the only response that ever carries it, and the stored column holds an AES-256-GCM envelope. No request or response shape changes. A production deployment without `ZURI_MFA_SECRET_KEY` answers the enroll, verify and step-up operations with 503 `MFA_SECRET_KEY_REQUIRED`; a factor whose stored value cannot be opened answers verify with 503 `MFA_SECRET_UNAVAILABLE` and cannot satisfy step-up (401).

## Plugin authentication and capability discovery (FR-123 / ADR-052)

The canonical public-client boundary for first-party Codex/Claude Code plugins.
Authorization starts from the existing trusted browser session; the plugin never
submits a password, copies `zuri_session` or treats `Mcp-Session-Id` as a grant.
Client id and redirect URI allowlists are environment configuration, matched
**exactly** — `localhost` and `127.0.0.1` are two registrations, not one — and
missing configuration fails closed with `503 PLUGIN_AUTH_CONFIG_MISSING`.

This is not FR-106's `ApiAccessKey`. That credential is a long-lived Tenant-bound
service key for the Enterprise API; a `PluginSession` is a 15-minute delegation
from one signed-in Person to one installation on their own machine.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/plugin/auth/authorize` | renders, never acts (ADR-052 D4). A `302` to `/plugin/authorize` on this request's own origin, carrying the query string unchanged. Reads no session, touches no database, mints nothing — so a top-level GET navigation carrying the `SameSite=Lax` session cookie can no longer issue a code |
| POST | `/api/plugin/auth/authorize` | the consent screen's own form submission, and the only path that mints. Requires a trusted browser session, a session-bound anti-CSRF token, and an HMAC-signed request token (TTL 5 minutes) that is the **sole** source of the authorization parameters — the form carries no `client_id`, `redirect_uri`, challenge or state for the handler to trust. Every signed field is re-validated against live configuration before minting. `decision=approve` issues one hashed 60-second code and `303`s to the exact registered URI with the original `state`; `decision=deny` `303`s there with `error=access_denied` and the original `state`. `401 AUTH_REQUIRED` without a session; `400 INVALID_REQUEST` for a missing, foreign, tampered or expired token; `503 AUTH_UNAVAILABLE` when the session seam is down |
| POST | `/api/plugin/auth/token` | exchanges `{grant_type: authorization_code, code, client_id, redirect_uri, code_verifier, installation_id}`; atomically consumes the code and returns a 15-minute opaque bearer session with no refresh token and no Tenant/Business authority. Replaying a consumed code returns `400 INVALID_GRANT` **and** revokes the session that code already minted |
| GET | `/api/plugin/auth/capabilities` | requires the opaque bearer; resolves the Person through `resolveViewer` (without `platformGrant`); returns a bounded policy snapshot and server-derived capabilities only — never a mutation grant |
| POST | `/api/plugin/auth/revoke` | accepts `{token, token_type_hint?: access_token}`; hash-bound idempotent revoke answering identically whether or not the token existed |

Every response in the family carries `Cache-Control: no-store`, and no error echoes a
raw code, token or internal message. The consent screen at `/plugin/authorize` is a
page rather than an API route; it is `force-dynamic` and its response is no-store too,
because its markup carries the two consent tokens. `POST /token` and `POST /revoke` are structurally exempt
from preflight's route-viewer ratchet for the same reason `/api/auth/login` is:
their only credential is the one presented, and requiring a browser session there
would be the broken boundary.

Local implementation is verified by route/unit tests. Production client registration,
the Supabase migration, device proof-of-possession, live revocation/cross-tenant
evidence and a consent step on `GET /authorize` all remain gated.

## Platform Integrations management surface (FR-080 / ADR-032)

The metadata-only first slice is live in the local route tree. It is owner-only,
Business-scoped and never returns secret material:

### Current implemented endpoints

| Method | Path | Contract |
|---|---|---|
| GET | `/api/knowledge/sources` | FR-254: Business/optional Project, title/status, limit 1–100 and scope-bound cursor; current-authorized source metadata and runtime capabilities. No payload or hidden totals. |
| GET | `/api/knowledge/sources/[sourceId]` | FR-254: current-authorized immutable admission versions with cursor pagination; no source content. Existing DELETE unchanged. |
| GET | `/api/knowledge/console/runs` | FR-254: scoped FR-071 ledger runs, terminal statuses included; unlinked legacy runs remain Business-only. |
| GET | `/api/knowledge/console/runs/[executionRunId]` | FR-254: every reported attempt, gate metadata and verified publication identity; missing/inconsistent publication evidence is explicitly unavailable. |
| GET | `/api/knowledge/corpora` | FR-254: all authorized Business/Project corpora with current generation and cursor pagination. |
| GET | `/api/knowledge/corpora/[corpusId]/generations` | FR-254: validated immutable manifests projected to current-authorized source entries, current/historical generation and cursor. |
| GET | `/api/knowledge/citations/[citationId]/artifact` | FR-254: citation-bound kind=chunk/parsed/raw, exact retained lineage/hash verification and post-read authority recheck. Preview capped at 65,536 characters; download=true returns complete text/plain attachment with fixed filename, nosniff and private/no-store. No arbitrary artifact/path lookup. |
| GET | `/api/platform/integrations` | implemented: trusted Business-scoped provider/connection metadata and redacted Vault status |
| POST | `/api/platform/integrations` | implemented: create draft metadata with fixed `purpose=PHASE1_LINE_LLM`; accepts only `supabase-vault:<uuid>`; working tree implementation is local-only |
| GET | `/api/platform/integrations/line-registry` | implemented: trusted Business-scoped LINE Groups and Users registry with automation jobs |
| POST | `/api/platform/integrations/line-registry` | implemented: register or update LINE Group or User with automation schedules |

### Deferred lifecycle endpoints — not current routes

| Method | Path | Status and required boundary |
|---|---|---|
| PATCH | `/api/platform/integrations/[id]` | deferred: version/CAS guarded non-secret metadata update |
| POST | `/api/platform/integrations/[id]/secret` | deferred: write-only value to an approved external SecretManagerProvisionPort; returns version/expiry only |
| POST | `/api/platform/integrations/[id]/rotate` | deferred: audited rotation command; never returns old/new material |
| POST | `/api/platform/integrations/[id]/revoke` | deferred: external-manager revoke plus runtime-cache purge |
| POST | `/api/platform/integrations/[id]/promote` | deferred: audited connection CAS promotion; cannot enable LINE routing |

These five lifecycle paths are **deferred** and intentionally do not exist under
`src/app/api` yet. They must not be called, linked or counted as live endpoints
until their separate CAS/provisioner contracts, tests and production manager
evidence exist. There is intentionally no read-secret endpoint. The UI is owner-only under the
trusted viewer/Business ownership boundary and cannot activate a LINE binding or
replace FR-053/054/055 canary evidence.

## Notion OAuth and webhook ingress (FR-273 / FR-274 / ADR-109)

The Business OWNER starts OAuth at AAL2. The callback consumes one actor-bound
state and exchanges the authorization code server-to-server; the token remains in
SecretStorePort. Notion event delivery is signature-checked over bounded raw bytes
and stores only an idempotent receipt. The app-level verification token can be
revealed once by an installation operator at AAL2; reset is also AAL2-gated.
Webhook ciphertext and OAuth state are not exported in snapshots; event receipts
are retained for idempotency.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/integrations/notion/connect` | FR-273: authenticated Business OWNER at AAL2; `businessId` selects only a Business they own; redirects to Notion with short-lived one-use state. |
| GET | `/oauth/notion/callback` | FR-273: same actor and Business scope; consumes state once, exchanges `code` at Notion's fixed token endpoint, stores the token through SecretStorePort, and redirects without returning code or token. |
| POST | `/api/integrations/notion/webhook` | FR-274: public bounded JSON challenge or `X-Notion-Signature` HMAC over exact raw bytes; stores challenge ciphertext or a minimal event receipt only. |
| POST | `/api/platform/integrations/notion/webhook-verification/reveal` | FR-274: installation operator at AAL2; atomically returns the challenge token once, with no-store response. |
| POST | `/api/platform/integrations/notion/webhook-verification/reset` | FR-274: installation operator at AAL2; audited removal allows a new challenge to be captured. |

## CRM conversation reader (FR-091 / SDD-049)

The read side of the LINE ingress. Both endpoints are `GET` and the module
behind them exports no writer: the reply owner is the edge runtime (BR-011) and
the only writer of these models is the ingest seam. `businessId` is required
rather than inferred — the question is whether THIS viewer, working in THIS
Business, may read, and a scope taken from the row being read is not a check.
The scope resolved is the **Tenant** of that Business (BR-001), narrowed to
conversations owned by no Business or by one already in the viewer's scope.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/crm/conversations` | implemented: authorized conversation list for the Business's tenant — customer, channel, message count, last-message preview, owning-Business label, plus counts by direction and channel. `limit` is capped server-side at 200 and the response says whether it truncated |
| GET | `/api/crm/conversations/[id]` | implemented: one thread, messages oldest-first, with the customer behind it. A conversation outside the resolved scope answers **404**, never 403 — a "denied" would confirm the row exists |
| GET | `/api/crm/conversations/[id]/analysis` | FR-127 bounded read-only analysis detail for an Inbox thread. Requires explicit `businessId`; only reads conversations returned by the existing Inbox scope, applies the same customer visibility and current consent/erasure gates, and returns the existing sanitized analysis DTO (never raw output). No persistence, audit or cache side effect; unavailable analysis returns a typed refusal |
| POST | `/api/crm/conversations/[id]/reply` | implemented: FR-246 — a Business **owner** sends a reply from the Inbox composer, pushed through the account's LINE transport (never the Reply API) and recorded OUTBOUND with reply source `STAFF`, idempotent on a caller-supplied `clientRequestId` (never the inbound message, so several staff messages may follow one inbound). Refused before any push for a viewer without owner authority, the legacy channel, or an account that is not server-enabled — nothing is recorded on a push LINE does not accept |
| GET | `/api/crm/conversations/search` | implemented: FR-233 third read-only reader — full-text search over `Message.body` (`pg_trgm` on Postgres, `LIKE` on SQLite), scoped to the viewer's visible Businesses within the Tenant `businessId` anchors, optionally to one LINE OA account (`channelAccountId`). A literal path segment ahead of `[id]/route.js`, so it never collides with a conversation id |
| GET | `/api/crm/conversations/event-counts` | implemented: FR-233 per-account follow/unfollow counts from `ConversationEvent`, same scope as search and the inbox |
| POST | `/api/crm/customers/[customerId]/consent` | implemented: FR-103 / SEC-005 PDPA consent attestation — a Business **owner** (not merely a Member) records `GRANTED`/`DECLINED` for a Customer reached through their own Business's tenant (BR-001). Writes only `Customer.consent*`; never touches Conversation or Message |
| POST | `/api/crm/customers/[customerId]/erasure` | implemented: FR-022 PDPA erasure — the production trigger for `erasePrincipal`, which until now had no route, UI or script. Same authority as the consent row above (per-Business **owner** over a Business in the Customer's tenant, BR-001) or the installation operator. Body `{ businessId, confirmation: 'ERASE' }`; any other confirmation is **400** and is checked before any lookup. Every authority refusal is **404**, indistinguishable from a fabricated id (FR-072) — an irreversible action must not double as an existence oracle. Revokes identities/sessions/link tokens, soft-deletes and redacts the Customer, deletes ConversationAnalysis, tombstones `Message.body` and the matching `RawExternalRecord` payloads in one transaction. The response carries counts only, never personal data |
| POST | `/api/crm/customers/[customerId]/chat-evidence/retrieve` | implemented: FR-245 chat evidence archive retrieval (ADR-093 D7, TASK-ZAI-112) — a per-Business **owner** over a Business in the Customer's tenant (BR-001), stepped up to **AAL2** through the same FR-224 gate credential rotation uses. Body `{ businessId, startDate, endDate, caseReference }` (both dates `YYYY-MM-DD`, `caseReference` required and free text). Recovers exactly the Customer's already-**archived** (retention-swept) messages in range, grouped by the `sessionId` `chat-evidence-archive-service.js` already writes into every archived line. Every manifest is re-checked against its own `manifestHash` and its file re-hashed against `fileSha256` before any line is trusted; a missing, unreadable or hash-mismatched manifest or file is reported in `missingMessageIds` rather than failing the whole retrieval. Every call — including an empty result — writes one `ARCHIVE_RETRIEVED` audit event naming the Customer, the range and the case reference. `403 ASSURANCE_LEVEL_INSUFFICIENT` below AAL2; `403` for a Business seen but not owned; `404` for an unknown Business or a Customer outside its tenant |
| POST | `/api/crm/customers/[customerId]/legal-hold` | implemented: SEC-034 legal hold on a Customer's chat evidence archive (ADR-093 D6, TASK-ZAI-113) — a per-Business **owner** over a Business in the Customer's tenant (BR-001); no AAL2 step-up, unlike retrieval above, because this writes a reason and a date rather than reading any archived content, and the erasure it defers has never required one either. Body `{ businessId, reason, endDate }` (`reason` non-empty free text, `endDate` a future `YYYY-MM-DD`); a past or same-day `endDate` is **400** before any lookup. Appends one new `CustomerLegalHold` row — a history, never an update — and writes one `LEGAL_HOLD_RECORDED` audit event. While unexpired (`now < endDate`), a later PDPA erasure of this Customer leaves their archive data key alone instead of destroying it, and the erasure's own response and audit event name the hold. `404` for a Business seen but not owned or for an unknown Business/Customer, same shape as the erasure and retrieval rows above |
| POST | `/api/crm/customers/[customerId]/retention-consent` | implemented: FR-022 retention consent (ADR-093 1.2.0, "consent to retain = keep"). A sales user records that a Customer agreed in advance to have their chat evidence retained. Callers are a Business **owner** or a member holding the `SALES_REP` binding (`crm.retention-consent.write`) over a Business in the Customer's tenant (BR-001). The `customer` domain gate runs first (404), then authority (403). Body `{ businessId, note? }`. The route appends one `CustomerRetentionConsent` row and writes one `CUSTOMER_RETENTION_CONSENT_GRANTED` audit event. An already-active consent is returned unchanged (`alreadyActive: true`). An erased Customer is **409** |
| POST | `/api/crm/customers/[customerId]/retention-consent/revoke` | implemented: FR-022, same authority as recording, body `{ businessId, reason? }`. While the Customer is held (an unexpired legal hold or any `LegalHoldArchiveKey`), revoking needs Business **owner** authority and a non-empty `reason`: a SALES_REP gets **403** `RETENTION_CONSENT_REVOKE_REQUIRES_OWNER`, and an owner without a reason gets **400** `RETENTION_CONSENT_REVOKE_REASON_REQUIRED`. The route stamps `revokedAt` on the active consent and, in the same transaction, destroys every `LegalHoldArchiveKey` held for that Customer, which makes evidence re-sealed on the strength of that consent unreadable. It writes one `CUSTOMER_RETENTION_CONSENT_REVOKED` audit event |

### CRM retention sweep worker (FR-230, ADR-091 D1/D2, 2026-09-15)

The scheduled entry point for the nightly retention sweep (`retention-sweep-service.js`,
built by TASK-ZAI-089): until this route existed nothing in the running system ever
called it. Deployment-authenticated like the LINE worker and the programme usage
reports endpoint — the bearer is compared in constant time before any work happens,
and no browser viewer is resolved. Invoked once a day by
`scripts/server-retention-sweep-worker.mjs`, itself invoked by the host's own
scheduler (see `scripts/register-retention-sweep-task.ps1`) — not by an always-on
container.

| Method | Route | Contract | Failure |
|---|---|---|---|
| POST | `/api/crm/retention-sweep` | implemented (FR-230): under `Authorization: Bearer $ZURI_RETENTION_SWEEP_TOKEN` (at least 32 characters), runs the CRM-owned nightly retention sweep across every Tenant. A real call returns `{ auditEventId, countsByClass, alreadyRanToday }`; `countsByClass.MESSAGE_BODY_AND_ATTACHMENTS` carries aggregate message, attachment and skipped-job counts, with optional `archiveFailures`, `manifests`, `deferredErasedKey`, `blankedWithoutArchive` and `settleFailures` when present. Each real-run `manifests` entry contains `{ tenantId, manifestId, runId, manifestHash }`; no message or Customer content is returned. A second real call inside the same UTC day answers from the existing audit event (`alreadyRanToday: true`) instead of running or writing another audit event. One strict optional `dry_run` query (`true` or `false`) is accepted; `true` bypasses the same-day audit lookup, uses ordinary eligibility and skip rules, reads no message body, writes no tombstone/archive/key/attribution/audit data and refreshes no conversation preview, then returns `{ dryRun: true, countsByClass, tenants }` with per-Tenant counts and status/failure fields (`archiveFailed`, `archiveFailureReason`, `settleFailed`, `settleFailureReason`, `invalidOverrideIgnored`). A dry-run response contains no Customer or manifest ids, message or Customer content, or archive paths. `false` follows the real path | `400 RETENTION_SWEEP_REQUEST_INVALID`; `401 RETENTION_SWEEP_CREDENTIAL_REQUIRED`; `503 RETENTION_SWEEP_UNAVAILABLE` (database, or the sweep exceeded its own 10-minute bound) |

### CRM chat evidence archive expiry trigger (FR-245, SEC-034; ADR-093 D5 P7)

The same one-shot deployment worker normally calls this route immediately after
the CRM retention sweep. All three archive-chain appenders—the retention
sweep's archive writer, hold re-seal, and retirement—take the same per-Tenant
row lock and read the unique chain tail inside the manifest-create transaction.
The worker's call order is therefore an efficiency choice, not a safety control.
The trigger selects Tenants with archive or archive-key rows in stable order,
checks production archive storage before claiming the UTC day, and keeps
processing after an individual Tenant fails.

| Method | Route | Contract | Failure |
|---|---|---|---|
| POST | `/api/crm/archive-expiry` | implemented (FR-245, SEC-034): `Authorization: Bearer $ZURI_RETENTION_SWEEP_TOKEN`; no request body. The real path checks production storage, claims the UTC date with deterministic `AuditEvent.id = archive-expiry-claim:<YYYY-MM-DD>` (`ARCHIVE_EXPIRY_RUN_CLAIMED`), and then processes Tenants. A unique-key loser rechecks completion, then returns `409 ARCHIVE_EXPIRY_RUN_IN_PROGRESS` if no completed audit exists; a crash after claim and before completion leaves the claim, so same-day calls return 409 and the next UTC day may retry. The per-Tenant service verifies the manifest chain and appends a format-4 `.zcr` retirement row before deleting expired files. Its default deadline is nine minutes from run start; it stops starting Tenants at that boundary and `counts.tenantsDeferred` reports the remainder. The route awaits the current Tenant; the run audit records `timedOut: true` when Tenants remain. Counts include `retiredFilesAlreadyAbsent`; `filesDeleted` counts only files deleted by that run. One strict optional `dry_run` query (`true` or `false`) is accepted; `true` performs the production storage readiness precheck, reads chain/key/file state, simulates the same in-run key-destruction order and uses read-only `lstat` classification (every non-directory entry is unlinkable; directories and entries whose inspection fails for a reason other than `ENOENT` are reported as still present), but reads no daily claim or completion row and writes no claim, audit, retirement manifest, key change or deletion. It returns `{ dryRun: true, counts, tenants }` with per-Tenant counts, `skippedReason` and `failureCode`; the real-run response remains aggregate. Neither response includes message or customer content, Customer or manifest ids, or archive paths. `false` follows the real path. Tenant failures, broken-chain skips or deferred Tenants make the worker exit non-zero | `400 RETENTION_SWEEP_REQUEST_INVALID`; `401 RETENTION_SWEEP_CREDENTIAL_REQUIRED`; `409 ARCHIVE_EXPIRY_RUN_IN_PROGRESS`; `503 ARCHIVE_EXPIRY_UNAVAILABLE` (storage refusal or run-level failure) |

### Integration and Agent payload retention triggers (FR-230, ADR-091 D2)

All four retention routes use the deployment bearer and accept at most one
strict `dry_run=true|false` query parameter. The CRM, Integration and Agent
triggers read no request body, use a 10-minute route ceiling and have distinct
same-UTC-day guards on real runs. Their dry runs bypass those guards, apply the
ordinary eligibility and skip rules, write no retention changes or audit
events, and return `{ dryRun: true, countsByClass, tenants }` with per-Tenant
counts and CRM status/failure fields (`archiveFailed`, `archiveFailureReason`,
`settleFailed`, `settleFailureReason`, `invalidOverrideIgnored`). Archive expiry returns
`{ dryRun: true, counts, tenants }`; its dry run still performs the production
storage readiness precheck, simulates key-destruction order, and classifies
files with `lstat` (every non-directory entry is unlinkable; directories and
entries whose inspection fails for a reason other than `ENOENT` are reported as
still present), but reads or writes no claim/completion/audit record and writes no
manifest, key or file. The worker prints one JSON line per route containing
the full response body, including aggregate counts and per-Tenant `tenants`
rows with status/failure fields; archive expiry includes `skippedReason` and
`failureCode`. No dry-run response includes message/customer content, Customer or
manifest ids, or archive paths, so the operator can compare results. The real
CRM retention response remains aggregate but may include the `manifests` array
inside its class counts, with `{ tenantId, manifestId, runId, manifestHash }`
per entry.
The one-shot worker calls CRM, CRM archive expiry, Integration, then Agent;
`--dry-run` sends `?dry_run=true` to all four and logs their count/status results.
Non-empty `tenantFailures`, `archiveFailures` or `settleFailures` arrays fail
the worker; archive expiry also fails when `counts.failures`, `counts.skipped`
or `counts.tenantsDeferred` is positive. The worker source is present, but no
deployment schedule or production run is claimed.

The shared retention reader accepts only safe-integer override values of at
least one day and clamps valid values to the installation default. A corrupt
value is ignored in favor of that default and reported without record payloads;
snapshot restore accepts only a known data class, a non-empty Tenant id and a
window from one day through that class's default.

| Method | Route | Contract | Failure |
|---|---|---|---|
| POST | `/api/integration/raw-retention-sweep` | FR-230 Integration-owned sweep of expired `LINE_OA` `RawExternalRecord.payloadJson`; uses `RAW_LINE_PAYLOAD`'s effective Tenant window, skips non-terminal jobs and `ADMITTING` records, keeps envelope columns and reports only counts. Optional strict `dry_run` query (`true` or `false`), at most once; `true` performs the same paginated selection without tombstones, audit or daily-guard access and returns `{ dryRun: true, countsByClass, tenants }`. Audit identity: `INTEGRATION_RAW_LINE_RETENTION_SWEEP` / `RAW_LINE_RETENTION_SWEEP_COMPLETED`. | `400 RETENTION_SWEEP_REQUEST_INVALID`; `401 RETENTION_SWEEP_CREDENTIAL_REQUIRED`; `503 RETENTION_SWEEP_UNAVAILABLE` |
| POST | `/api/agent/trace-retention-sweep` | FR-230 Agent-owned whole-turn sweep of `AgentTraceEvent` payloads by maximum `createdAt`; redacts through `redactTraceTurn`, writes the canonical retention tombstone, and protects non-terminal jobs, pending memory delivery and open MSP erasure requests. Optional strict `dry_run` query (`true` or `false`), at most once; `true` counts eligible event rows using the selected groups without redaction, tombstone, audit or daily-guard access and returns `{ dryRun: true, countsByClass, tenants }`. Audit identity: `AGENT_TRACE_RETENTION_SWEEP` / `AGENT_TRACE_RETENTION_SWEEP_COMPLETED`. | `400 RETENTION_SWEEP_REQUEST_INVALID`; `401 RETENTION_SWEEP_CREDENTIAL_REQUIRED`; `503 RETENTION_SWEEP_UNAVAILABLE` |

## Market Intelligence reader and translation trigger (FR-092 / SDD-049 / ADR-038)

The FR-092 translation seam's two surface-reachable endpoints. A `MarketObservation`
has exactly one writer — translation over Integration-owned raw evidence — and both
routes below respect that: the reader is `GET` only, and the trigger is the sole
route that calls it. `businessId` is required rather than inferred on both, and the
scope is exactly that Business within its Tenant; tenant-shared rows are **not**
folded in, because a MarketObservation inherits the Business of the connection
that produced it.

The trigger is an explicit, owner-initiated run over one Business's already-ingested
`MARKET_INTELLIGENCE` raw backlog — not a scheduler, and not a second acquisition
path. Automated/scheduled acquisition stays out of scope pending a source-specific
legal/ToS review (see the FR-092 feature note's "Decision 2026-09-02").

| Method | Path | Contract |
|---|---|---|
| GET | `/api/market/observations` | implemented: translated market observations for one Business, newest `observedAt` first — provider, source entity/external id, source URI, observation type, resolution status/confidence and the normalized candidate fields (title, price, currency, seller, condition) alongside the raw candidate object. `limit` defaults to 50 and is capped server-side at 200; the response carries `counts` (observations, distinct providers, by resolution status) and says whether it truncated. A Business the viewer cannot see answers **403**, an unknown Business **404** |
| POST | `/api/market/translations` | implemented: the production translation trigger. Body `{ businessId, limit? }` (`limit` defaults to 20, capped at 100); translates this Business's untranslated `MARKET_INTELLIGENCE` raw backlog (rows with no `MarketObservation` yet, by unique lineage key) and returns `{ translated, unchanged, failed: [{ rawRecordId, reason }] }`. Owner-only — a translation run is a write — and gated on `ownsBusiness`, not `seesBusiness`; a Business the viewer only sees, or does not own, answers **404** identically to a nonexistent one (no enumeration oracle). One audit event per run (`MarketObservation` / `MARKET_TRANSLATION_RUN`), never per row, and it never carries raw candidate payloads |
| GET, POST | `/api/internal/market-intelligence/v1/[operation]` | draft (ADR-108 D4): core's private `market-core.v1` façade for the separately running Market service. Bearer `MARKET_CORE_TOKEN` only; the end user is re-resolved from their own session token in `x-zuri-subject`, never from service-sent fields. GET `health` or `execution-ownership`; POST `authorize` (feed read: 403 not visible, 404 domain hidden/unknown; translation: identical 404), `raw-candidates` (re-authorizes the subject for translation and checks the tenant; `scanLimit` ≤ 500) and `audit` (counts-only `MARKET_TRANSLATION_RUN` event). Responses use the `{ contractVersion, ok, data }` envelope |

## Customer duplicate review queue (FR-078 / ADR-033)

The queue is a private, Business-scoped review surface for the 130 held
former-customer rows. It exposes redacted evidence and stable review IDs only; it does
not publish Customers, replay LINE traffic or accept free-text PII notes.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/platform/sot/plan` | SoT pipeline plan with per-phase status derived from FR-071 run evidence + FR-100 pending counts, plus the FR-101 graph projection; viewer must see the Business (FR-099) |
| GET | `/api/platform/sot/decisions` | list SoT decisions (default filterable to PENDING) scoped to the viewer's visible Business (FR-100) |
| POST | `/api/platform/sot/decisions` | data-plane batch submit of pending decisions; installation-operator or an FR-102 data-plane key bound to the submitted tenantId, idempotent by canonical payload hash, changed payloads open a new decisionVersion (FR-100, FR-102) |
| POST | `/api/platform/sot/decisions/[decisionId]/decide` | approve or reject one PENDING decision; owner/operator authority, audited, immutable once decided (FR-100) |
| GET | `/api/platform/sot/decisions/export` | pull decided rows in stable (updatedAt,id) cursor order for the data plane to apply to its own stores; installation-operator or an FR-102 data-plane key bound to the queried tenantId (FR-100, FR-102, ADR-046) |

The decision endpoint is append-only and actor-bound. `CUSTOMER_DATA_REVIEWER`
is a separate Business-scoped role; Product Owner, platform authority and
customer-data contract approval do not imply review authority. The queue's
production target remains explicitly gated behind the reviewed private runtime
connection and the approved metadata-only apply step.

### Production-shaped boundary (FR-046 / ADR-017)

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/entry` | `200 { viewer, businesses[] }`; each Business embeds only its required Tenant/Portfolio ancestry | `401 { error: "AUTH_REQUIRED" }`; `503 { error: "SESSION_UNAVAILABLE" }` |
| POST | `/api/auth/login` | verifies `PersonCredential` and sets a signed HttpOnly SameSite=Lax session cookie | `401 { success: false, error: "INVALID_CREDENTIALS" }`; `503 { success: false, error: "AUTH_UNAVAILABLE" }` |
| POST | `/api/auth/logout` | clears the HttpOnly session cookie | `200 { success: true }` |
| POST | `/api/auth/logout-all` | implemented (ADR-124): requires a live session and the session-bound API-write CSRF token (`x-csrf-token`); revokes every active session of the authenticated Person (`LOGOUT_ALL`) and clears the cookie | `200 { revoked: <count> }`; `401 { error: "AUTHENTICATION_REQUIRED" }`; `403` CSRF; `503 { error: "SESSION_UNAVAILABLE" }` |
| POST | `/api/platform/users/password-resets` | implemented (FR-104): the installation operator — or a Business owner over a Business the target ACTIVELY belongs to, when the target holds no platform grant, no standing in any other Tenant or Portfolio and no OWNER authority outside what the caller owns — mints a single-use one-hour reset token — the raw token appears exactly once, in this authenticated response, for out-of-band handover; stored digest-only | `401 AUTH_REQUIRED`; `403` for a viewer without authority over the target; `404 PERSON_NOT_FOUND` |
| POST | `/api/platform/users/memberships` | implemented (FR-038): the OWNER of a Business attaches an EXISTING Person who already has a relationship with its Tenant (an ACTIVE Workspace membership in the Tenant's Portfolio, or an ACTIVE Membership in the same Tenant; anyone else answers `404 PERSON_NOT_FOUND`, identical to an unknown identifier) — `{ businessId, identifier, domainKeys[] }`, where `identifier` matches `Person.code` or `Person.email` exactly — creating an ACTIVE `MEMBER` Membership with the chosen domain allow-list, audited as `MEMBERSHIP_ADDED`. Never creates a Person (FR-120 / FR-066 own that) and never grants OWNER (that stays the PATCH on `/api/platform/users`) | `404 Business not found` (also for a Business the caller does not own); `409 MEMBERSHIP_EXISTS`; `403` for a caller who owns no Business; `404 PERSON_NOT_FOUND` |
| POST | `/api/platform/users/memberships/[id]/lifecycle` | implemented (FR-191): withdraw or restore one grant — `{ action: SUSPEND / REINSTATE / REVOKE, reason, allowLast? }`. Suspend and revoke cascade to the dependent `RoleBinding` rows (tagged `cascadeOfMembershipId`, so reinstate restores exactly what this grant took down); revoke stamps `revokedAt`, `revokedByPersonId` and `revokeReason` on the row and never deletes it. Authority is `ownsBusiness` for a BUSINESS-scoped grant and `ownsTenant` for a TENANT-scoped one | `404` for a scope the caller does not own AND for a membership that does not exist, byte-identical (SEC-001); `409 LAST_OWNER`; `409 ALREADY_SUSPENDED` / `ALREADY_ACTIVE` / `ALREADY_REVOKED`; `409 REVOKED_IS_TERMINAL`; `400 REASON_REQUIRED`; `400 UNKNOWN_ACTION` |
| POST | `/api/platform/users/offboard` | implemented (FR-191): withdraw every live grant one person holds in a Tenant — `{ personId, tenantId, reason }` — in one transaction, revoking their `Membership` and `RoleBinding` rows and their sessions, and writing both a `PERSON/OFFBOARDED` event and per-grant events. The last-owner guard does not apply: offboarding is deliberate | `404` for a Tenant the caller does not own; `400 REASON_REQUIRED` |
| GET | `/api/platform/access-history?businessId=\|tenantId=\|personId=` | implemented (FR-199): events in the MEMBERSHIP, ROLE_BINDING, ACCESS_INVITE and access-related PERSON families for exactly one scope, newest first, each with `before`/`after` state and the actor joined to `{ id, code, displayName }`. Authority is `ownsBusiness` for a Business, `ownsTenant` for a Tenant, yourself for your own history (`personId` equal to the caller), or the installation operator | `400 EXACTLY_ONE_SCOPE_REQUIRED`; `404` for a scope the caller does not own, byte-identical to one that does not exist (SEC-001) |
| GET | `/api/platform/businesses/[businessId]/grants` | implemented (FR-199): every grant in this Business in every status — current state, not the event stream — with provenance (`grantedBy`, `grantReason`, `grantSource`, `revokedBy`, `revokeReason`). The "who has access right now, and who gave it to them" table no surface produced before this | `404 Business not found` (also for a Business the caller does not own) |
| GET | `/api/platform/api-access-keys` | implemented (FR-106): the installation operator, or an owner in a Tenant, lists the keys of the Tenants they may govern → `{ tenants: [{ id, code, name }], keys: [{ id, label, tenantId, keyPrefix, status, createdAt, revokedAt, lastUsedAt, expiresAt, replacedById }] }`. FR-317 service credentials also carry `scopes` and `businessIds`. Metadata only — `keyHash` is never selected and nothing the secret could be rebuilt from is returned; `keyPrefix` is the 8-character display prefix. Scoped by exactly the authority that mints and revokes | `403 API access keys require operator or Tenant owner authority` |
| POST | `/api/platform/api-access-keys` | implemented (FR-106): the installation operator or an owner in the named Tenant mints a Tenant-bound Enterprise API key — the raw `apik_...` secret appears exactly once, in this authenticated response; stored digest-only, audited without token material, never readable back. FR-317: a body naming `scopes`, `businessIds` or `expiresAt` mints a scoped service credential and needs all three (expiry at most one year); unknown body fields are refused | `401 AUTH_REQUIRED`; `403` for a viewer without operator/Tenant-owner authority; `404 TENANT_NOT_FOUND` (operator only — authority is checked first); `400 API_ACCESS_KEY_SCOPE_INVALID` / `API_ACCESS_KEY_BUSINESS_INVALID` / `API_ACCESS_KEY_EXPIRY_INVALID` |
| DELETE | `/api/platform/api-access-keys/[id]` | implemented (FR-106): same authority as minting, against the key's own Tenant; revocation takes effect on the next request and is audited → `{ id, revoked }` | `401 AUTH_REQUIRED`; `404 API_ACCESS_KEY_NOT_FOUND` for an unknown id and for a key outside the viewer's authority alike (no enumeration oracle) |
| POST | `/api/platform/api-access-keys/[id]/rotate` | implemented (FR-317): same authority as minting; replaces a service credential with a successor holding the same scopes and Businesses. Body `{ overlapHours?, expiresAt? }`; the old secret keeps working for the overlap (default 24, at most 168), never past its own expiry. The new secret appears once | `401 AUTH_REQUIRED`; `404 API_ACCESS_KEY_NOT_FOUND`; `409 API_ACCESS_KEY_NOT_ROTATABLE` (Enterprise key, revoked, expired or already rotated); `400 API_ACCESS_KEY_OVERLAP_INVALID` / `API_ACCESS_KEY_EXPIRY_INVALID` |
| POST | `/api/auth/reset-password` | implemented (FR-104), public: `{ token, newPassword }` sets a new `PersonCredential`, burns the token atomically (concurrent requests with one token: exactly one succeeds) and revokes every active Session | `400 { error: "INVALID_OR_EXPIRED_TOKEN" \| "PASSWORD_INVALID" \| "TOKEN_AND_PASSWORD_REQUIRED" }` — one generic token failure across unknown/used/expired |
| POST | `/api/auth/signup` | implemented (FR-120), public: `{ displayName, email, password }` creates a `Person` + `PersonCredential`, signs the caller in through FR-046's own minting path with a browser-session cookie (no `maxAge`, AC-046-15's default), and returns `redirect: "/onboarding/profile"`. Grants nothing — no `PlatformGrant`, Tenant, Business, Space, Project or `WorkspaceMembership`. A committed account whose session could not be minted still returns `201 { success: true, session: false, redirect: "/login" }` rather than claiming signup failed | `409 { error: "EMAIL_TAKEN" }` — named plainly, since with no mail transport there is no "check your inbox" to hide it behind (FR-120); `400 { error: "EMAIL_INVALID" \| "DISPLAY_NAME_REQUIRED" \| "PASSWORD_INVALID" }`; `429 { error: "RATE_LIMITED" }` with `Retry-After`; `503 { error: "SIGNUP_UNAVAILABLE" }` |

### Profile-first onboarding and Workspace collaboration (FR-066 / FR-067)

All seven handlers resolve a trusted viewer first (SEC-014); the mutation
subject is always the session principal, never a body claim. "Workspace" here is
the top-level collaboration container, schema `Portfolio` (ADR-027 §D2).

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/onboarding/state` | `200 { profile, nextStep, workspaces[], pendingInvites[], hasBusinessAccess }` — the person's own invites and joined Workspaces only (AC-066.3); no scope inventory | `401 AUTH_REQUIRED`; `503 SESSION_UNAVAILABLE` |
| POST | `/api/onboarding/profile` | `{ displayName, email? }` completes/updates the Profile over the session's own Person; first completion stamps `profileCompletedAt` | `400` validation (the strict schema refuses a body principal claim); `401 AUTH_REQUIRED` |
| POST | `/api/onboarding/workspaces` | `{ name }` creates a top-level Workspace (Portfolio) plus an OWNER WorkspaceMembership in one transaction; zero Tenant/Business/Space/Project rows (AC-066.2) | `403 PROFILE_REQUIRED` before Profile completion; `401 AUTH_REQUIRED` |
| POST | `/api/workspace-invites` | Workspace/Tenant-owner authority mints a single-use, expiring invite; the raw token appears exactly once in this response and is stored digest-only (SEC-014) | `404 Workspace not found` for absent and unauthorized alike; `400 INVITE_ROLE_NOT_ALLOWED` — OWNER is never mintable |
| POST | `/api/workspace-invites/accept` | `{ token }` plus the session principal becomes an audited ACTIVE WorkspaceMembership with the server-decided role | `400 { error: "INVALID_OR_EXPIRED_INVITE" }` — one generic refusal across unknown/replayed/revoked/expired/wrong-target |
| DELETE | `/api/workspace-invites/[id]` | revokes a PENDING invite (same authority as mint); the token then fails the next acceptance closed | `404 Invite not found`; `409 INVITE_NOT_PENDING` |
| POST | `/api/access-invites` | Session-bound `X-CSRF-Token` plus strict body `{ scopeType, portfolioId?, tenantId?, businessId?, role?, targetPersonId?, invitedEmail?, invitedLineUserId?, reason?, domainKeys? }`. `scopeType` is `PORTFOLIO`, `TENANT` or `BUSINESS`; role defaults to `MEMBER` and is passed as a string so the service returns `400 INVITE_ROLE_NOT_ALLOWED` for OWNER. `invitedEmail` is trimmed and validated. The raw token appears exactly once in a `Cache-Control: no-store` response; the database stores only its SHA-256 hash. Scope authority refusals are 404, indistinguishable from an absent scope. | `400` invalid body or `INVITE_ROLE_NOT_ALLOWED`; `401 AUTH_REQUIRED`; `403 CSRF_INVALID`; `404` absent or unauthorized scope; `503 SESSION_UNAVAILABLE` |
| POST | `/api/access-invites/accept` | Strict `{ token }`; acceptance always uses the session principal, never the invited email. TENANT/BUSINESS acceptance creates a `Membership` with `grantSource: INVITE`; PORTFOLIO acceptance keeps the service's WorkspaceMembership delegation. | `400 { error: "INVALID_OR_EXPIRED_INVITE" }` for unknown, expired, revoked, replayed or wrong-target token; `401 AUTH_REQUIRED`; `403 CSRF_INVALID`; `503 SESSION_UNAVAILABLE` |
| POST | `/api/access-invites/decline` | Strict `{ token }`; records decline for the session principal through the AccessInvite service. | `400 { error: "INVALID_OR_EXPIRED_INVITE" }` for unknown, expired, revoked or wrong-target token; `401 AUTH_REQUIRED`; `403 CSRF_INVALID`; `503 SESSION_UNAVAILABLE` |
| DELETE | `/api/access-invites/[id]` | Revokes a PENDING AccessInvite using the authority encoded by its stored scope. Requires the session-bound `X-CSRF-Token`; the caller cannot supply a different scope. | `404` unknown or unauthorized invite; `409 INVITE_NOT_PENDING`; `401 AUTH_REQUIRED`; `403 CSRF_INVALID`; `503 SESSION_UNAVAILABLE` |
| GET | `/api/workspace-memberships?portfolioId=…` | Workspace owner roster (FR-067): ACTIVE members (`personId`, `code`, `displayName`, `role`, `joinedAt`, `isSelf` marked by the server) and still-PENDING invites (`id`, `role`, `invitedEmail`, `targetPersonId`, `targetName`, `expiresAt`, `createdAt`); same Workspace-owner authority as mint/revoke/remove; read-only, returns no token material, records no audit event | `404 Workspace not found` — also for a non-owner (ADR-027 D9) |
| DELETE | `/api/workspace-memberships?portfolioId=…&personId=…` | flips the membership to REMOVED, audited; the next protected read re-derives from the row (AC-067.7) | `404 Membership not found`; `404 Workspace not found` without owner authority |

Contract constraints:

- identity is resolved by a trusted server `SessionPort`; client principal, role,
  platform grant, visible IDs and domains are never inputs;
- `/businesses` uses this response alone and stops requesting `/api/viewer` plus
  `/api/scope`;
- authenticated empty scope is `200` with `businesses: []`, not `401`;
- response excludes Membership, Workspace, Project, Branch, LegalEntity, hidden
  Business and unrelated ancestry rows;
- `/api/viewer` remains compatibility-only and must use the same trusted request
  session; `/api/scope` remains outside the pre-shell routing contract;
- no concrete login provider or session persistence model is selected by FR-046.

## LINE OA Studio accounts (FR-146 / ADR-060)

The first runtime surface of the `line-oa-studio` domain: the `LineOaAccount`
aggregate — one LINE Official Account operated by one Business, many per
Business. Reading needs Business visibility plus the `line-oa` domain grant
(FR-061); writing needs Business OWNER or the `LINE_OA_PUBLISHER` role. Every
refusal is `404 Business not found` (FR-072), so the surface enumerates neither
Businesses nor accounts. No operation here reads, returns or creates credential
material, and none activates LINE routing (ADR-020); `health` is computed from
the integration lane's redacted read model and the agent lane's FR-147 binding
contract — `binding.status` is `ACTIVE`, `NOT_ACTIVE`, `NO_BINDING` or
`UNKNOWN` (no LINE runtime database configured in the process), with the reason
in `health.sources.binding`; `effectiveStatus` is `LIVE` only on `ACTIVE`.

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/line-oa/accounts?businessId=&includeArchived=` | implemented (FR-146): `{ businessId, accounts[] }` — the Business's accounts (archived ones only with `includeArchived=true`), default first, each with `status`, derived `effectiveStatus`, `transportMode`, `version` and computed `health` (connection status/secret readiness/last webhook receipt, binding status, `transportJobs: null`, `quota: null`, `sources`) | `404 Business not found` (unknown, invisible, or without the `line-oa` grant); `400 LINE_OA_BUSINESS_REQUIRED` |
| POST | `/api/line-oa/accounts` | implemented (FR-146): `{ businessId, integrationConnectionId, code, displayName, basicId?, bindingCode?, transportMode?, isDefaultForBusiness?, botProfile? }` connects an existing same-Business `LINE_OA` connection as an account — `code` unique per Tenant, one account per connection, one binding code per Tenant; `transportMode` defaults to `EDGE` when the Business holds an ACTIVE `EdgeDeviceCredential` (FR-144) and `CLOUD` otherwise; the Business's first account becomes its default; status `CONNECTED` when a binding code is given, else `DRAFT`. Audited as `LINE_OA_ACCOUNT_CONNECTED` with the transport-mode source | `404 Business not found` (also a viewer without publish authority); `404 Integration connection not found` (unknown, foreign-Tenant or non-LINE connection); `409 LINE_OA_CONNECTION_OUTSIDE_BUSINESS \| LINE_OA_CONNECTION_ALREADY_BOUND \| LINE_OA_ACCOUNT_CODE_TAKEN \| LINE_OA_BINDING_CODE_TAKEN`; `400` validation (strict schema: no status, tenant or unknown field rides in) |
| GET | `/api/line-oa/accounts/[id]` | implemented (FR-146): one account with computed `health`; `effectiveStatus` is `LIVE` only when the stored status is `CONNECTED` and the binding reader reports `ACTIVE` | `404 Business not found` — an unknown id and an account in a Business the viewer may not see answer identically |
| PATCH | `/api/line-oa/accounts/[id]` | implemented (FR-146): `{ action, version, transportMode? }` applies one versioned action under publisher authority — `PAUSE` (CONNECTED → PAUSED), `RESUME` (PAUSED → CONNECTED), `ARCHIVE` (any non-terminal → ARCHIVED, clears the default), `SET_DEFAULT` (moves the Business's single default), `CONFIGURE_EXECUTION` (the delivery policy `allowDelayedPush`; it fences queued work). `SWITCH_TRANSPORT_MODE` is **withdrawn** (FR-265, ADR-100 D1) — CLOUD is the only transport owner, so there is nothing to switch between. The update is a compare-and-swap on `(id, version)`; each action writes one audit row without secrets or customer content. There is no DELETE: archiving keeps the row | `404 Business not found`; `409 LINE_OA_ACCOUNT_VERSION_CONFLICT \| LINE_OA_ACCOUNT_TRANSITION_INVALID \| LINE_OA_ACCOUNT_ARCHIVED \| LINE_OA_ACCOUNT_ALREADY_DEFAULT \| LINE_OA_RUNTIME_GROUNDING_MODE_UNSUPPORTED` (the last: opting into, or switching a runtime-owned account to, a stored grounding mode the Conversation Runtime cannot serve, FR-149); `400` validation (`version` required; `allowDelayedPush` required for `CONFIGURE_EXECUTION`; a withdrawn action is refused by the enum) |
| GET | `/api/line-oa/accounts/[id]/product-disclosure` | FR-235: current Business OWNER plus LINE Studio visibility; bounded product search, published ProductMaster source search/cursor, and selected-product policy summaries. No grant or model call. | `401` unauthenticated; `404` inaccessible/ineligible scope |
| POST | `/api/line-oa/accounts/[id]/product-disclosure` | FR-235: `PREVIEW` returns exact selected fields/example and version-bound previewHash without granting; `APPROVE` commits the matching preview/reason with CAS and audit; `WITHDRAW` disables and clears aliases without needing the source. Shared account send fence; in-flight attempts refuse mutation. Stock/price authority is separate. | `400` invalid input; `404` scope denied; `409` stale version/source or send in progress; `422` selected field unavailable |

## LINE OA Studio rich menus (FR-151 / ADR-060)

The rich menu designer's data for one account: a `LineOaRichMenu` (identity,
alias, default flag) with numbered `LineOaRichMenuVersion` bodies. Reading needs
Business visibility plus the `line-oa` domain (FR-061); writing needs Business
OWNER or `LINE_OA_PUBLISHER`; every refusal is `404 Business not found` (FR-072).
Nothing here talks to LINE: publishing a frozen version, setting the default,
aliases and links are transport jobs of a later slice, and `externalRichMenuId`
stays `null` until that lane writes it.

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/line-oa/rich-menus?accountId=&includeArchived=` | implemented (FR-151): `{ accountId, richMenus[] }` — the account's menus (archived only with `includeArchived=true`), default first, each with `status`, `version`, `latestVersionNumber` and `versions[]` (each version with its body, `status`, `issues[]` — what still blocks a freeze — and `externalRichMenuId`) | `404 Business not found` (unknown or invisible account, or no `line-oa` grant) |
| POST | `/api/line-oa/rich-menus` | implemented (FR-151): `{ accountId, code, name, alias?, draft }` creates a menu with version 1 as DRAFT. `draft = { layout, chatBarText (≤14), selected?, imageFileAssetId?, imageWidth, imageHeight, areas[] (≤20, each { bounds, action }) }`; `action.type` is one of MESSAGE / POSTBACK / URI (https or tel) / LIFF / RICHMENU_SWITCH with only that type's fields. A draft may be saved with issues; the image must be a same-Business, live PNG/JPEG `FileAsset` ≤ 1 MiB. Audited as `LINE_OA_RICH_MENU_CREATED` | `404 Business not found` (also a viewer without publish authority); `404 Image file not found` (unknown, foreign-Business or deleted); `409 LINE_OA_ACCOUNT_ARCHIVED \| LINE_OA_RICH_MENU_CODE_TAKEN \| LINE_OA_RICH_MENU_ALIAS_TAKEN`; `422 LINE_OA_RICH_MENU_IMAGE_MIME_UNSUPPORTED \| LINE_OA_RICH_MENU_IMAGE_TOO_LARGE`; `400` validation (strict schema) |
| GET | `/api/line-oa/rich-menus/[id]` | implemented (FR-151): one menu with all versions | `404 Business not found` — unknown id and invisible Business answer identically |
| PATCH | `/api/line-oa/rich-menus/[id]` | implemented (FR-151): `{ action, version, draft?, name?, alias? }` — `SAVE_DRAFT` (edits the open DRAFT in place, or opens the next numbered version when the latest is FROZEN; may rename or re-alias), `FREEZE` (the open DRAFT becomes FROZEN and immutable; the menu becomes READY), `ARCHIVE` (retires the open draft, keeps frozen versions, clears the default). Compare-and-swap on `(id, version)`; one audit row per action, a second on the frozen version. No DELETE | `404 Business not found`; `409 LINE_OA_RICH_MENU_VERSION_CONFLICT \| LINE_OA_RICH_MENU_ARCHIVED \| LINE_OA_RICH_MENU_NO_DRAFT \| LINE_OA_RICH_MENU_ALIAS_TAKEN`; `422 LINE_OA_RICH_MENU_NOT_FREEZABLE` (with the blocking issues); `400` validation (`draft` required for SAVE_DRAFT) |

## LINE OA Studio rich menu publish jobs (FR-152 / ADR-061)

The server-owned lane that carries a frozen rich menu version to LINE. A
publisher queues a job; the server worker executes it on its own tick through
the Integration lane's rich menu port; the routes here never call LINE and
never return a token. Reading needs Business visibility plus the `line-oa`
domain (FR-061); queueing and acknowledging need Business OWNER or
`LINE_OA_PUBLISHER`; every refusal is `404 Business not found` (FR-072).

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/line-oa/rich-menus/[id]/jobs` | implemented (FR-152): `{ richMenuId, jobs[] }` newest first — each with `kind`, `stage`, `status`, `attempts`, `availableAt`, `expiresAt`, `externalRichMenuId`, `providerRequestId`, `errorCode`, `correlationId`, `version` | `404 Business not found` |
| POST | `/api/line-oa/rich-menus/[id]/jobs` | implemented (FR-152): `{ kind, version }` queues one job — `PUBLISH` (the newest FROZEN version), `SET_DEFAULT` or `SET_ALIAS` (a PUBLISHED version with an external id; alias needs the menu's `alias`) — on an account that is CONNECTED, CLOUD and `serverEnabled`; `version` is the menu's compare-and-swap and moves on success. Audited `LINE_OA_RICH_MENU_JOB_QUEUED` | `404 Business not found`; `409 LINE_OA_RICH_MENU_VERSION_CONFLICT \| LINE_OA_RICH_MENU_ARCHIVED \| LINE_OA_ACCOUNT_SERVER_NOT_ENABLED \| LINE_OA_RICH_MENU_JOB_OPEN \| LINE_OA_RICH_MENU_NO_FROZEN_VERSION \| LINE_OA_RICH_MENU_NOT_PUBLISHED \| LINE_OA_RICH_MENU_NO_ALIAS`; `422 LINE_OA_RICH_MENU_LIFF_UNRESOLVED \| LINE_OA_RICH_MENU_NO_AREAS`; `400` validation |
| PATCH | `/api/line-oa/rich-menus/[id]/jobs` | implemented (FR-152): `{ jobId, version, acknowledgePossibleOutcome: true }` closes an `UNKNOWN` job as `CANCELLED` (`OPERATOR_ACKNOWLEDGED_UNKNOWN`) without claiming the menu exists or does not on LINE; the menu may be queued again | `404 Business not found`; `409 LINE_OA_RICH_MENU_JOB_VERSION_CONFLICT`; `400` validation |
| POST | `/api/line-oa/rich-menu-worker` | implemented (FR-152): one bounded worker tick under `Authorization: Bearer $ZURI_LINE_WORKER_TOKEN` (the FR-149 bearer) — expires and unleases, then claims the oldest due job, fences on the account, resolves the credential, executes one stage set and settles; returns `{ status: IDLE \| ACCEPTED \| QUEUED \| FAILED \| UNKNOWN \| CANCELLED \| FENCED \| CONTENDED, id?, stage? }` | `401 WORKER_CREDENTIAL_REQUIRED`; `503 LINE_WORKER_UNAVAILABLE` (server transport disabled or secret mount unavailable) |

## LINE OA Studio LIFF app registry (FR-153)

The per-account registry of LIFF apps. Reading needs Business visibility plus
the `line-oa` domain (FR-061); writing needs Business OWNER or
`LINE_OA_PUBLISHER`; every refusal is `404 Business not found` (FR-072).
Nothing here calls LINE: the `liffId` is recorded from LINE Developers, and
its only use is resolution — a rich menu `LIFF` action publishes through an
ACTIVE app as `https://liff.line.me/{liffId}{path}`.

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/line-oa/liff-apps?accountId=&includeArchived=` | implemented (FR-153): `{ accountId, liffApps[] }` — each with `code`, `name`, `description`, `viewSize`, `endpointUrl`, `scopes[]`, `botPrompt`, `status` (DRAFT / ACTIVE / ARCHIVED), `liffId`, `liffUrl`, `version` | `404 Business not found` |
| POST | `/api/line-oa/liff-apps` | implemented (FR-153): `{ accountId, code, name, endpointUrl (https), description?, viewSize?, scopes?, botPrompt?, liffId? }` registers an app — DRAFT without a `liffId`, ACTIVE with one. Audited `LINE_OA_LIFF_APP_REGISTERED` | `404 Business not found` (also a viewer without publish authority); `409 LINE_OA_ACCOUNT_ARCHIVED \| LINE_OA_LIFF_APP_CODE_TAKEN \| LINE_OA_LIFF_ID_TAKEN`; `400` validation (strict schema; `liffId` must look like `1234567890-AbCdEfGh`) |
| GET | `/api/line-oa/liff-apps/[id]` | implemented (FR-153): one app | `404 Business not found` |
| PATCH | `/api/line-oa/liff-apps/[id]` | implemented (FR-153): `{ action, version, fields?, liffId? }` — `UPDATE` (any of the registration fields), `RECORD_LIFF_ID` (records the id, activates the app), `ARCHIVE`. Compare-and-swap on `(id, version)`; one audit row per action. No DELETE | `404 Business not found`; `409 LINE_OA_LIFF_APP_VERSION_CONFLICT \| LINE_OA_LIFF_APP_ARCHIVED \| LINE_OA_LIFF_ID_TAKEN`; `400` validation |

## Inventory — catalogue and stock ledger (FR-154, FR-155)

The Inventory domain (คลังสินค้า, `DOM-INVENTORY`). Every route takes the
Business as a selector (`businessId` in the query or body) that the service
validates against the trusted viewer. Reading needs Business visibility plus
the `inventory` domain (FR-061); writing needs Business OWNER or
`INVENTORY_MANAGER`; every refusal of scope is `404 Business not found`
(FR-072); a reference to a row of another Business is `422` by code. Every
write is one transaction with one audit row. Nothing is deleted.

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/inventory/categories?businessId=` | implemented (FR-154): the Business's categories (`code`, `nameTh`, `nameEn`, `slug`, `vibe`, `targetRecipient`, `guardrail`, `status`, `version`) | `404 Business not found` |
| POST | `/api/inventory/categories` | implemented (FR-154): `{ businessId, code, nameTh, nameEn, slug?, vibe?, targetRecipient?, guardrail? }`. Audited `INVENTORY_CATEGORY_CREATED` | `404`; `409 INVENTORY_CATEGORY_CODE_TAKEN \| INVENTORY_CATEGORY_SLUG_TAKEN`; `400` validation |
| GET | `/api/inventory/families?businessId=` | implemented (FR-154): product families | `404` |
| POST | `/api/inventory/families` | implemented (FR-154): `{ businessId, code, name, description? }`. Audited `PRODUCT_FAMILY_CREATED` | `404`; `409 PRODUCT_FAMILY_CODE_TAKEN`; `400` |
| GET | `/api/inventory/factories?businessId=` | implemented (FR-154): factories | `404` |
| POST | `/api/inventory/factories` | implemented (FR-154): `{ businessId, code, name, country?, contact? }`. Audited `FACTORY_CREATED` | `404`; `409 FACTORY_CODE_TAKEN`; `400` |
| GET | `/api/inventory/product-masters?businessId=&categoryId=` | implemented (FR-154): product masters with `specs` parsed | `404` |
| POST | `/api/inventory/product-masters` | implemented (FR-154): `{ businessId, code, categoryId, familyId?, factoryId?, nameTh, nameEn, baseCost?, specs? }`. Audited `PRODUCT_MASTER_CREATED` | `404`; `409 PRODUCT_MASTER_CODE_TAKEN`; `422 INVENTORY_CATEGORY_NOT_FOUND \| PRODUCT_FAMILY_NOT_FOUND \| FACTORY_NOT_FOUND`; `400` |
| GET | `/api/inventory/products?businessId=&productMasterId=&includeArchived=&stockPolicy=&status=&nature=` | implemented (FR-154, FR-201, FR-205): SKUs with `stockPolicy` (TRACKED / UNTRACKED / SERVICE), `trackingMode` (NONE / LOT / SERIAL), `status` (ACTIVE / PHASE_OUT / ARCHIVED), `safetyStock`, `variant` / `variantKey`, `mergedIntoProductId`, `reorderPoint` / `reorderQty` / `leadTimeDays`, `version`; archived rows on request only; `nature` narrows by the master's nature | `404` |
| POST | `/api/inventory/products` | implemented (FR-154, FR-201, FR-202, FR-207): `{ businessId, code, productMasterId, name?, color?, material?, unit?, stockPolicy?, trackingMode?, safetyStock?, variant?, reorderPoint?, reorderQty?, leadTimeDays?, allowLookalike? }` — the policy is derived from the master's nature (a SERVICE master yields SERVICE, a GOOD master refuses it), the variant is keyed against the master's axes, and policy and mode are fixed from here on. Audited `PRODUCT_CREATED` | `404`; `409 PRODUCT_CODE_TAKEN \| PRODUCT_MASTER_ARCHIVED \| INVENTORY_PRODUCT_VARIANT_EXISTS \| INVENTORY_PRODUCT_LOOKALIKE`; `422 PRODUCT_MASTER_NOT_FOUND \| INVENTORY_NATURE_MISMATCH \| INVENTORY_VARIANT_AXES_INCOMPLETE \| INVENTORY_VARIANT_AXIS_UNKNOWN`; `400` |
| GET | `/api/inventory/products/[id]` | implemented (FR-154): one SKU with `onHand` recomputed from the ledger (`null` when UNTRACKED or SERVICE), its `variant` and `mergedIntoProductId` | `404 Business not found` |
| PATCH | `/api/inventory/products/[id]` | implemented (FR-154, FR-205): `{ action, version, fields?, into?, reason? }` — `UPDATE` (`name`, `color`, `material`, `unit`, `safetyStock`, `variant`, `reorderPoint`, `reorderQty`, `leadTimeDays`), `ARCHIVE` (refused while stock or a live reservation remains), `PHASE_OUT` (receipts refused from then on), `REACTIVATE`, or `MERGE { into }` (stock moves through the ledger, references move to the survivor, the duplicate ends ARCHIVED pointing at it). Compare-and-swap on `(id, version)`; one audit row per action, two for a merge. No DELETE | `404`; `409 PRODUCT_VERSION_CONFLICT \| PRODUCT_ARCHIVED \| INVENTORY_PRODUCT_PHASED_OUT \| INVENTORY_PRODUCT_HAS_STOCK \| INVENTORY_PRODUCT_HAS_RESERVATIONS \| INVENTORY_PRODUCT_MERGED \| INVENTORY_PRODUCT_ALREADY_ACTIVE \| INVENTORY_MERGE_* \| INVENTORY_PRODUCT_VARIANT_EXISTS \| INVENTORY_PRODUCT_LOOKALIKE`; `422 INVENTORY_MERGE_TARGET_NOT_FOUND \| INVENTORY_PRODUCT_IS_A_SERVICE`; `400` |
| GET | `/api/inventory/bundles?businessId=` | implemented (FR-154): bundles with `items[]` and `availableSets` — complete sets the ledger allows (`null` when no item is counted) | `404` |
| POST | `/api/inventory/bundles` | implemented (FR-154): `{ businessId, code, name, description?, targetRecipients?, totalPrice?, items: [{ productId, qty }] }`. Audited `PRODUCT_BUNDLE_CREATED` | `404`; `409 PRODUCT_BUNDLE_CODE_TAKEN \| PRODUCT_ARCHIVED`; `422 PRODUCT_NOT_FOUND`; `400` |
| GET | `/api/inventory/lots?businessId=&productId=` | implemented (FR-155): lots (`code`, `factoryId`, `manufacturedAt`, `expiresAt`, `receivedQty`, `status` OPEN / QUARANTINE / CLOSED) | `404` |
| POST | `/api/inventory/lots` | implemented (FR-155): `{ businessId, productId, code, factoryId?, manufacturedAt?, expiresAt?, status? }` for a LOT- or SERIAL-tracked SKU. Audited `PRODUCT_LOT_CREATED` | `404`; `409 PRODUCT_LOT_CODE_TAKEN`; `422 INVENTORY_PRODUCT_NOT_FOUND \| INVENTORY_LOT_NOT_TRACKED \| FACTORY_NOT_FOUND`; `400` |
| GET | `/api/inventory/serial-units?businessId=&productId=&lotId=&status=` | implemented (FR-155): serial units (`serialNo`, `lotId`, `status`). Read-only — units are born and moved by the ledger | `404` |
| GET | `/api/inventory/stock-movements?businessId=&productId=&limit=` | implemented (FR-155): the most recent ledger rows (default 200, max 500), newest first | `404` |
| POST | `/api/inventory/stock-movements` | implemented (FR-155): `{ businessId, productId, kind: RECEIPT \| ISSUE \| ADJUSTMENT, quantity, lotId? \| lotCode?, serialNos?, reason?, reference?, occurredAt?, expiresAt? }` → `{ productId, kind, quantity (signed), onHandBefore, onHandAfter, lotId, movements[] }`. An `ISSUE` that names a `sourceLocationId` takes only what that location's signed ledger sum holds (quantity, each serial and lot); one that names none is bounded Business-wide. Audited `STOCK_<KIND>_RECORDED` (+ `SERIAL_UNIT_RECEIVED` / `SERIAL_UNIT_ISSUED` per serial). `expiresAt` (parsed as `POST /api/inventory/lots` parses it; `YYYY-MM-DD` is UTC midnight) is accepted only on a `RECEIPT` that names a `lotCode` and no `lotId`: a new lot is created with it, an existing undated lot takes it (audited `PRODUCT_LOT_EXPIRY_SET` with the previous value), the same UTC day is accepted unchanged, another day refuses the whole receipt | `404`; `409 INVENTORY_PRODUCT_ARCHIVED \| INVENTORY_INSUFFICIENT_STOCK \| INVENTORY_LOCATION_INSUFFICIENT_STOCK \| PRODUCT_LOT_CLOSED \| PRODUCT_LOT_EXPIRY_CONFLICT \| PRODUCT_LOT_VERSION_CONFLICT \| INVENTORY_SERIAL_ALREADY_IN_STOCK \| INVENTORY_SERIAL_NOT_IN_STOCK`; `422 PRODUCT_LOT_EXPIRY_BEFORE_MANUFACTURE \| INVENTORY_PRODUCT_NOT_FOUND \| INVENTORY_PRODUCT_UNTRACKED \| INVENTORY_LOT_REQUIRED \| INVENTORY_LOT_NOT_TRACKED \| PRODUCT_LOT_NOT_FOUND \| INVENTORY_SERIAL_NOT_TRACKED \| INVENTORY_SERIAL_COUNT_MISMATCH \| INVENTORY_SERIAL_DUPLICATE \| INVENTORY_SERIAL_ADJUSTMENT_NOT_ALLOWED`; `400` |
| GET | `/api/inventory/stock?businessId=&includeArchived=` | implemented (FR-155): `{ businessId, products: [{ productId, code, stockPolicy, trackingMode, unit, safetyStock, onHand (null when UNTRACKED), belowSafetyStock }], counts: { products, tracked, untracked, services, phaseOut, belowSafetyStock, belowReorderPoint } }` — since FR-201 `untracked` excludes services and `services` is its own count; each row also carries `status`, `reorderPoint` and `belowReorderPoint` (FR-205, FR-207) — on-hand recomputed on this read | `404` |
| GET | `/api/inventory/recipes?businessId=&productId=&includeArchived=` | implemented (FR-156): recipes with `lines[]` (`componentProductId`, `qty` per batch, `unit`, `fixed`, `note`), `batchSize`, `yieldQty`, `status`, `version` | `404` |
| POST | `/api/inventory/recipes` | implemented (FR-156): `{ businessId, code, productId, name, batchSize, yieldQty?, unit?, notes?, lines: [{ componentProductId, qty, unit?, fixed?, note? }] }` — one recipe per (product, batchSize). Audited `PRODUCT_RECIPE_CREATED` | `404`; `409 PRODUCT_RECIPE_CODE_TAKEN \| PRODUCT_RECIPE_BATCH_TAKEN \| PRODUCT_ARCHIVED`; `422 PRODUCT_NOT_FOUND \| PRODUCT_RECIPE_SELF_REFERENCE`; `400` |
| GET | `/api/inventory/recipes/[id]?quantity=` | implemented (FR-156): the recipe plus `requirements` exploded to `quantity` (default its batch size) — per line `required`, `issueQty` (whole units), `onHand` (null when uncounted), `shortage` — `canBuild`, `producedQty`, and `maxBuildableQuantity` from on-hand recomputed on this read | `404 Business not found` |
| PATCH | `/api/inventory/recipes/[id]` | implemented (FR-156): `{ action, version, fields? }` — `UPDATE` (`name`, `yieldQty`, `unit`, `notes`, `lines` replaces the whole set) or `ARCHIVE`. Compare-and-swap on `(id, version)`; one audit row per action. No DELETE | `404`; `409 PRODUCT_RECIPE_VERSION_CONFLICT \| PRODUCT_RECIPE_ARCHIVED`; `422 PRODUCT_NOT_FOUND \| PRODUCT_RECIPE_SELF_REFERENCE`; `400` |
| POST | `/api/inventory/recipes/[id]/build` | implemented (FR-156): `{ businessId, quantity, outputLotCode?, reason?, reference?, occurredAt? }` → `{ quantity, factor, producedQty, consumed: [{ componentProductId, quantity, onHandAfter, allocations }], produced: { productId, quantity, onHandAfter, lotId } \| null, reference }` — one transaction: every counted component issued (FEFO for lots), the output received when counted. Audited `PRODUCT_RECIPE_BUILT` plus the ledger's own rows | `404`; `409 INVENTORY_RECIPE_SHORTAGE` (with `details: [{ componentProductId, code, required, onHand, shortage }]`) `\| PRODUCT_RECIPE_ARCHIVED \| PRODUCT_ARCHIVED`; `422 INVENTORY_RECIPE_SERIAL_COMPONENT \| INVENTORY_RECIPE_SERIAL_OUTPUT \| INVENTORY_LOT_REQUIRED`; `400` |

#### FR-182 — SCM operations console (ADR-074)

Thirteen handlers over the services FR-174…FR-181 already shipped. Each is thin: resolve the viewer, call one exported service, return what it returns. Every refusal below is the service's, not the handler's.

| Method | Path | Contract | Refusals |
|---|---|---|---|
| GET | `/api/inventory/locations?businessId=&type=&includeArchived=` | implemented (FR-174): warehouse locations with `code`, `name`, `type` (nine supply-chain buckets), `isVirtual`, `status`, `version` | `404 Business not found` |
| POST | `/api/inventory/locations` | implemented (FR-174): `{ businessId, code, name, type, isVirtual?, address? }`. Audited `WAREHOUSE_LOCATION_CREATED` | `404`; `409 WAREHOUSE_LOCATION_CODE_TAKEN`; `400` |
| GET | `/api/inventory/locations/[id]` | implemented (FR-174): one location | `404` |
| PATCH | `/api/inventory/locations/[id]` | implemented (FR-174): `{ businessId, action: UPDATE \| ARCHIVE, version, fields? }` — compare-and-swap on `version`. No DELETE: ledger rows point at a location | `404`; `409 WAREHOUSE_LOCATION_VERSION_CONFLICT \| WAREHOUSE_LOCATION_NOT_EMPTY \| WAREHOUSE_LOCATION_ARCHIVED`; `400` |
| GET | `/api/inventory/location-stock?businessId=&productId=` | implemented (FR-174): on-hand per location recomputed from the located ledger, always with `unlocated` beside `total` — a movement written before ADR-074 names no location and is never folded into one (BR-026) | `404` |
| POST | `/api/inventory/transfers` | implemented (FR-174): `{ businessId, productId, sourceLocationId, targetLocationId, quantity, lotId? \| lotCode?, serialNos?, costSatang?, reason?, reference? }` — one ISSUE at the source and one RECEIPT at the target in a single transaction, so Business-wide on-hand is unchanged. The source location's own signed ledger sum bounds the quantity, each named serial and each lot picked (FEFO considers only lots held there); unlocated stock and stock held elsewhere do not count. Audited `STOCK_TRANSFER_RECORDED` | `404`; `409 INVENTORY_INSUFFICIENT_STOCK \| INVENTORY_LOCATION_INSUFFICIENT_STOCK \| INVENTORY_LOT_INSUFFICIENT_STOCK \| INVENTORY_SERIAL_NOT_IN_STOCK \| INVENTORY_CUSTOM_COMPONENT_NOT_RETURNABLE \| INVENTORY_LOT_STORAGE_EXPIRED \| INVENTORY_TRANSFER_LOT_UNKNOWN`; `422 WAREHOUSE_LOCATION_NOT_FOUND \| INVENTORY_PRODUCT_NOT_FOUND`; `400` |
| GET | `/api/inventory/customization-work-orders?businessId=&status=&salesOrderId=` | implemented (FR-176): work orders with `grossIssueQty` and the run reconciliation | `404` |
| POST | `/api/inventory/customization-work-orders` | implemented (FR-176): `{ businessId, rawProductId, technique, netQuantity, outputProductId?, scrapAllowanceFactor?, customerId?, salesOrderId?, logoArtworkUrl?, pantoneColors?, setupCostSatang?, runCostSatang?, sourceLocationId?, wipLocationId?, scrapLocationId?, scheduledDate?, notes? }` — creates the branded `CUSTOM_COMPONENT` output SKU when none is named. Audited `CUSTOMIZATION_WORK_ORDER_OPENED` | `404`; `409 INVENTORY_CUSTOM_COMPONENT_ALREADY_BRANDED \| PRODUCT_ARCHIVED`; `422 INVENTORY_CUSTOMIZATION_SERIAL_UNSUPPORTED \| INVENTORY_PRODUCT_UNTRACKED`; `400` |
| GET | `/api/inventory/customization-work-orders/[id]` | implemented (FR-176): one work order | `404` |
| PATCH | `/api/inventory/customization-work-orders/[id]` | implemented (FR-182): `{ businessId, action: RELEASE \| COMPLETE \| CANCEL, version, completedQty?, scrapQty?, outputLotCode?, reason? }` — only COMPLETE carries counts. RELEASE stages the gross quantity; RELEASE of an order naming only one location requires that location to hold the gross quantity. COMPLETE consumes (only what the work location holds, when the order names one), scraps, produces the branded SKU and returns the buffer. A `BLOCKED_SHORTAGE` order takes no second completion | `404`; `409 CUSTOMIZATION_WORK_ORDER_VERSION_CONFLICT \| ..._ALREADY_RELEASED \| ..._NOT_RELEASED \| ..._COMPLETED \| ..._CANCELLED \| ..._OVER_ISSUED \| ..._BLOCKED \| INVENTORY_LOCATION_INSUFFICIENT_STOCK`; `400` |
| GET | `/api/inventory/kitting-work-orders?businessId=&status=&salesOrderId=` | implemented (FR-177): work orders with their frozen `plannedLines` | `404` |
| POST | `/api/inventory/kitting-work-orders` | implemented (FR-177): `{ businessId, recipeId, plannedQty, customerId?, salesOrderId?, laborCostSatang?, sourceLocationId?, wipLocationId?, targetLocationId?, scrapLocationId?, outputLotCode?, notes? }` — explodes with the recipe's scrap allowance, checks ATP not on-hand, freezes the lines. Audited `KITTING_WORK_ORDER_OPENED` | `404`; `409 INVENTORY_KITTING_SHORTAGE \| PRODUCT_RECIPE_ARCHIVED`; `422 INVENTORY_FINISHED_SET_SKU_MISSING \| INVENTORY_FINISHED_SET_SKU_INVALID \| INVENTORY_LOT_REQUIRED`; `400` |
| GET | `/api/inventory/kitting-work-orders/[id]` | implemented (FR-177): one work order | `404` |
| PATCH | `/api/inventory/kitting-work-orders/[id]` | implemented (FR-182): `{ businessId, action: RELEASE \| COMPLETE \| CANCEL, version, assembledQty?, scrapQty?, reason? }` — RELEASE of an order naming only one location requires that location to hold the gross quantity. COMPLETE consumes (only what the assembly location holds, when the order names one) and receives the sets at their blended landed unit cost (FR-175). A `BLOCKED_SHORTAGE` order takes no second completion | `404`; `409 KITTING_WORK_ORDER_VERSION_CONFLICT \| ..._ALREADY_RELEASED \| ..._NOT_RELEASED \| ..._COMPLETED \| ..._CANCELLED \| ..._OVER_ASSEMBLED \| ..._OVER_ISSUED \| ..._BLOCKED \| INVENTORY_LOCATION_INSUFFICIENT_STOCK`; `400` |
| GET | `/api/inventory/reservations?businessId=&productId=&status=` | implemented (FR-180): reservations with a computed `live` — a hold whose clock ran out is already spent though its stored status is still ACTIVE | `404` |
| POST | `/api/inventory/reservations` | implemented (FR-180): `{ businessId, productId, quantity, purpose?, customerId?, salesOrderId?, quoteReference?, customerCompany?, contactHandle?, holdDays?, expiresAt?, notes? }` — refused when the quantity exceeds what is still available. Audited `STOCK_RESERVATION_CREATED` | `404`; `409 STOCK_RESERVATION_INSUFFICIENT_ATP`; `422 INVENTORY_PRODUCT_UNTRACKED \| STOCK_RESERVATION_ORDER_REQUIRES_SALES_ORDER`; `400` |
| PATCH | `/api/inventory/reservations/[id]` | implemented (FR-180): `{ businessId, action: RELEASE \| CONVERT, version, salesOrderId?, reason? }` — CONVERT ends the quote hold and creates the committed one in the same transaction. No DELETE and no single-row GET: a hold is never deleted | `404`; `409 STOCK_RESERVATION_VERSION_CONFLICT \| STOCK_RESERVATION_NOT_ACTIVE \| STOCK_RESERVATION_ALREADY_COMMITTED`; `400` |
| GET | `/api/inventory/atp?businessId=&productId=&recipeId=&quantity=` | implemented (FR-180): with `recipeId`, the sets the bill of materials still allows from ATP (not on-hand); otherwise per product — `onHand`, `committed`, `reservedForQuotes`, `available`, `overCommitted`, with `available: null` for an uncounted product | `404`; `409 PRODUCT_RECIPE_ARCHIVED` |
| GET | `/api/inventory/shelf-life?businessId=&thresholdDays=&includeEmpty=` | implemented (FR-179): every lot of every ageing product as OK / DUE / EXPIRED, with its age, deadline and on-hand | `404` |
| POST | `/api/inventory/shelf-life` | implemented (FR-179): `{ businessId, lotId, note?, maintainedAt? }` — records that a batch was restored, which resets its storage clock. Touches no quantity. Audited `PRODUCT_LOT_MAINTAINED` | `404`; `409 PRODUCT_LOT_CLOSED`; `422 INVENTORY_PRODUCT_DOES_NOT_AGE`; `400` |
| POST | `/api/inventory/de-kitting` | implemented (FR-178): `{ businessId, recipeId, quantity, sourceLocationId?, targetLocationId?, destroyedComponentProductIds?, lotId?, reason?, reference? }` — issues the sets and receives the survivors; named components are written off. Audited `STOCK_DE_KITTED` | `404`; `409 INVENTORY_INSUFFICIENT_STOCK \| INVENTORY_LOCATION_INSUFFICIENT_STOCK \| INVENTORY_CUSTOM_COMPONENT_NOT_RETURNABLE`; `422 PRODUCT_RECIPE_NOT_FOUND \| INVENTORY_DEKIT_LOT_COMPONENT`; `400` |

### Physical stocktake (FR-184)

| Method | Route | Contract | Refusal |
|---|---|---|---|
| POST | `/api/inventory/stocktakes/preview` | Explicit NONE/LOT lines with nullable location/lot and non-negative integer countedQuantity; returns a persisted preview, snapshot token, completeness and missing buckets without changing stock | 400 invalid payload; 404 scope; 422 reference/SERIAL refusal |
| POST | `/api/inventory/stocktakes/commit` | Business, previewId, snapshotToken, idempotencyKey and exact normalized lines; one fenced atomic adjustment/no-op with saved per-line balances | 409 stale, incomplete or conflicting retry; no partial mutation |
| GET | `/api/inventory/stocktakes/[id]` | Business-scoped persisted preview or commit result; reload retains identity and balances | 404 absent or hidden scope |
| GET | `/api/inventory/products/resolve?businessId=&identifier=` | implemented (FR-203): which SKU an identifier names — the `code`, the FlowAccount code or any ACTIVE identifier, in that order — `{ matchedBy: CODE \| FLOWACCOUNT_SKU \| IDENTIFIER \| null, product, matchedIdentifier?: { kind, value, unit, factor }, unitConversions, redirectedFrom }`; a merged duplicate is followed to its survivor; a miss is `{ product: null }` with 200 | `404` unseen Business |
| GET | `/api/inventory/products/[id]/identifiers?includeRetired=` | implemented (FR-203): the SKU's identifiers, ACTIVE unless asked | `404` |
| POST | `/api/inventory/products/[id]/identifiers` | implemented (FR-203): `{ businessId, kind (GTIN / BARCODE / SUPPLIER_CODE / MANUFACTURER_PART / LEGACY_CODE), value, issuer?, unit? }` — a GTIN needs a valid check digit; unique per Tenant per kind, the two scannable kinds sharing one value space; `unit` must be the base unit or a declared conversion. Audited `PRODUCT_IDENTIFIER_ADDED` | `404`; `409 INVENTORY_IDENTIFIER_TAKEN \| PRODUCT_ARCHIVED`; `422 INVENTORY_PRODUCT_NOT_FOUND \| INVENTORY_UNIT_UNKNOWN`; `400` |
| PATCH | `/api/inventory/products/[id]/identifiers` | implemented (FR-203): `{ identifierId, action: RETIRE, version }` — compare-and-swap; the row stays and its value still blocks | `404`; `409 PRODUCT_IDENTIFIER_VERSION_CONFLICT \| PRODUCT_IDENTIFIER_RETIRED`; `400` |
| GET | `/api/inventory/products/[id]/unit-conversions?includeRetired=` | implemented (FR-204): `{ baseUnit, conversions: [{ unit, name, factor, usage, status, version }] }` | `404` |
| POST | `/api/inventory/products/[id]/unit-conversions` | implemented (FR-204): `{ businessId, unit, name?, factor (integer base units per unit), usage? (PURCHASE / SALES / ANY) }`. Audited `PRODUCT_UNIT_CONVERSION_ADDED` | `404`; `409 INVENTORY_UNIT_TAKEN \| PRODUCT_ARCHIVED`; `422 INVENTORY_UNIT_IS_BASE \| INVENTORY_UNIT_NOT_FOR_SERIAL \| INVENTORY_PRODUCT_IS_A_SERVICE`; `400` |
| PATCH | `/api/inventory/products/[id]/unit-conversions` | implemented (FR-204): `{ conversionId, action: UPDATE \| RETIRE, version, fields? (name, factor, usage) }` — compare-and-swap | `404`; `409 PRODUCT_UNIT_CONVERSION_VERSION_CONFLICT \| PRODUCT_UNIT_CONVERSION_RETIRED`; `400` |
| GET | `/api/inventory/catalog-hygiene?businessId=&dormantDays=` | implemented (FR-206): `{ businessId, catalogue: { masters, products, live }, generatedAt, dormantDays, counts (by kind), bySeverity, total, findings: [{ kind, severity, message, suggestion, productIds, codes, masterId?, … }] }` — read-only, computed by a pure function on every read | `404` |
| GET | `/api/inventory/replenishment?businessId=` | implemented (FR-207): `{ businessId, rows: [{ productId, code, name, unit, onHand, threshold, reorderPoint, safetyStock, suggestedQty, leadTimeDays }], counts: { counted, suggested } }` — counted ACTIVE SKUs below `reorderPoint ?? safetyStock`; a suggestion, never a purchase order | `404` |
| GET | `/api/inventory/catalog-intakes?businessId=&limit=` | implemented (FR-208): recent catalogue intakes, newest first, as summaries `{ id, code, sourceChannel, sourceCorrelationId, status (PREVIEWED / COMMITTED / CANCELLED), committable, itemCount, planHash, expiresAt, committedAt, cancelledAt, requestedById, version }` without plans | `404` |
| POST | `/api/inventory/catalog-intakes/preview` | implemented (FR-208): envelope `{ schemaVersion: "1.0", businessId, source: { channel: REST_API \| EXCEL \| LINE_OA \| WEB, correlationId }, items[1..500]: { ref?, sku: { code, name?, color?, material?, unit?, variant?, stockPolicy?, trackingMode?, safetyStock?, reorderPoint?, reorderQty?, leadTimeDays?, allowLookalike? }, master: { code, categoryCode?, nameTh?, nameEn?, nature?, defaultStockPolicy?, variantAxes? }, identifiers?[], unitConversions?[] } }` → `{ replayed, intake: { …summary, plan: { items: [{ index, ref, code, decision: CREATE \| MATCH \| UNCHANGED \| CONFLICT \| INVALID, matchedBy?, product?, master?, actions[], issues[], warnings[] }], counts, committable } } }`. Each item is resolved by active identifiers then SKU code before a create is planned. Idempotent per (Business, channel, correlation). Writes no catalogue row. Audited `INVENTORY_CATALOG_INTAKE_PREVIEWED` / `_REPREVIEWED` | `404`; `409 INVENTORY_CATALOG_INTAKE_CORRELATION_REUSED`; `400` envelope header |
| POST | `/api/inventory/catalog-intakes/commit` | implemented (FR-208): `{ businessId, intakeId, planHash }` — re-plans in one transaction, applies every action through the catalogue writers (each audited) or nothing, marks COMMITTED with `result: { created[], matched[], unchanged[], mastersCreated[] }`. A committed intake replays. Audited `INVENTORY_CATALOG_INTAKE_COMMITTED` | `404`; `409 INVENTORY_CATALOG_INTAKE_PLAN_STALE \| INVENTORY_CATALOG_INTAKE_NOT_COMMITTABLE (details: refs) \| INVENTORY_CATALOG_INTAKE_EXPIRED \| INVENTORY_CATALOG_INTAKE_CANCELLED \| INVENTORY_CATALOG_INTAKE_VERSION_CONFLICT`, or a writer's own refusal; `400` |
| GET | `/api/inventory/catalog-intakes/[id]` | implemented (FR-208): one intake with its `plan` and, once committed, its `result` | `404` |
| PATCH | `/api/inventory/catalog-intakes/[id]` | implemented (FR-208): `{ action: CANCEL, version }` — compare-and-swap; the row stays. Audited `INVENTORY_CATALOG_INTAKE_CANCELLED`. No DELETE | `404`; `409 INVENTORY_CATALOG_INTAKE_VERSION_CONFLICT \| INVENTORY_CATALOG_INTAKE_ALREADY_COMMITTED \| INVENTORY_CATALOG_INTAKE_CANCELLED`; `400` |
| GET | `/api/inventory/catalog-intakes/template?businessId=` | implemented (FR-209): `.xlsx` — `Products` (header row 2 is the contract, dropdowns from `enums.js`), `Lookups` (this Business's categories and masters) and a read-me | `404` as JSON |
| POST | `/api/inventory/catalog-intakes/xlsx` | implemented (FR-209): multipart `businessId` + `file` (`.xlsx`, ≤ 5 MiB); authority before reading; rows become items unjudged and preview under correlation `xlsx:<sha256>` — the preview response above. Never commits | `404`; `400` not multipart / not `.xlsx`; `413`; `422 INVENTORY_CATALOG_WORKBOOK_UNREADABLE \| _SHEET_MISSING \| _HEADER_MISMATCH (details: columns) \| _EMPTY \| _TOO_MANY_ROWS` |
| POST | `/api/internal/scm/v1/[operation]` | proposed (ADR-111 D5, contract `services/scm/contracts/v1/scm-core.v1.json`): core's private `scm-core.v1` façade for the separately running SCM service. Bearer `SCM_CORE_TOKEN` only (unset or shorter than 32 refuses every caller); the end user is re-resolved from their own session token in `x-zuri-subject`, never from service-sent fields. `resolve-scope` `{ businessId }` (the user's active Business, a selector only) → `{ actorId, tenantId, grants: { businessId: { owner, domains, permissions } } }` for the selected Business's Tenant: every Business the subject sees in that Tenant, computed by the legacy `ownsBusiness`, Inventory/Procurement/Commerce `mayView` and `hasPermission` (only `inventory`/`procurement`/`commerce` and the five SCM permission keys); `branch`, `branches`, `customer`, `conversation` (Customer and Conversation through the CRM-exported `scm-reference-reader`) → raw facts, `null` / `[]` without Commerce view of the named Business, for a Business the subject cannot see, another Tenant, a row homed out of sight or a missing row. Responses use the `{ contractVersion, ok, data }` envelope, `cache-control: no-store` | `401 SERVICE_TOKEN_INVALID \| SUBJECT_UNAUTHENTICATED`; `404 NO_VISIBLE_BUSINESS \| BUSINESS_NOT_FOUND` (resolve-scope; not visible, missing or deleted are one code) `\| OPERATION_NOT_FOUND`; `400 VALIDATION_FAILED`; `413 REQUEST_TOO_LARGE` (16 KiB); `409 SCOPE_TOO_LARGE \| BRANCHES_TOO_MANY`; `405` other methods; `503 CORE_UNAVAILABLE` |

## CRM sales tasks (FR-161, ADR-064)

The follow-ups a Business's sales team owes customers — a CRM activity record,
not a Development WorkItem. Reading needs Business visibility plus the
`customer` domain (FR-061; the FR-072 `404 Business not found` without it);
writing needs Business OWNER or `SALES_REP` (`403` for a member who holds the
domain). `businessId` is a selector the service validates against the trusted
viewer. Due state and the summary are computed against the Business calendar
(Asia/Bangkok) on every read.

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/crm/sales-tasks?businessId=&status=&assigneePersonId=&customerId=&conversationId=&due=&includeClosed=&limit=` | implemented (FR-161): `{ businessId, tasks[], summary: { open, inProgress, overdue, dueToday, mine, unassigned } }` — each task with `code` (`TSK-YYYYMMDD-NNN`), `title`, `type`, `priority`, `status`, `scheduleKind`, `dueDate`, `startDate`, `timeStart`, `timeEnd`, `assignee { id, code, displayName }`, `customer { id, code, displayName }`, `conversationId`, `outcome`, `dueState` (OVERDUE / TODAY / UPCOMING / NONE), `version`. Open tasks by default; `assigneePersonId=me` resolves to the caller; `due` filters by due state | `404 Business not found`; `400` validation |
| POST | `/api/crm/sales-tasks` | implemented (FR-161): `{ businessId, title, dueDate, type?, priority?, scheduleKind?, startDate?, timeStart?, timeEnd?, customerId?, conversationId?, assigneePersonId?, description? }` — a Conversation supplies its Customer when none is named. Audited `SALES_TASK_CREATED` | `404`; `403` (no OWNER / SALES_REP); `422 CUSTOMER_NOT_FOUND \| CONVERSATION_NOT_FOUND \| CONVERSATION_CUSTOMER_MISMATCH \| ASSIGNEE_NOT_MEMBER`; `400` validation (schedule rules: a SINGLE task has no `startDate`, a RANGE task needs one no later than `dueDate` and no time window; `timeEnd` after `timeStart`) |
| GET | `/api/crm/sales-tasks/[id]` | implemented (FR-161): one task with its due state | `404 Business not found` |
| PATCH | `/api/crm/sales-tasks/[id]` | implemented (FR-161): `{ action, version, fields?, assigneePersonId?, outcome?, reason? }` — `UPDATE` (the schedule rules apply to the merged row), `ASSIGN` (`null` unassigns), `START`, `COMPLETE` (`outcome`), `CANCEL` (`reason`), `REOPEN`. OPEN → IN_PROGRESS → DONE; cancel from either open state; reopen out of a closed one; UPDATE / ASSIGN refused on a closed task. Compare-and-swap on `(id, version)`; one audit row per action. No DELETE | `404`; `403`; `409 SALES_TASK_VERSION_CONFLICT \| SALES_TASK_STATUS_INVALID`; `422 ASSIGNEE_NOT_MEMBER`; `400` |

## Commerce — orders, payments, revenue (FR-166, FR-163, ADR-065)

What the Business sold and how it settled. Every route takes the Business as a
selector the service validates against the trusted viewer. Reading needs
Business visibility plus the `commerce` domain (FR-061; the FR-072
`404 Business not found` without it). Writing an order and recording a payment
need Business OWNER or `SALES_REP`; verifying or rejecting a payment needs
Business OWNER or `PAYMENT_VERIFIER`. Money is baht with at most two decimals
in every request and response (integer satang in storage). Total, paid,
balance due and payment state are computed on every read from the lines and
the VERIFIED payments.

| Method | Path | Success | Failure |
|---|---|---|---|
| GET, POST | `/api/commerce/pricing-rules` | FR-253: OWNER-scoped list/template and create draft; businessId plus name/rules for POST | 404 scope; 422 rule schema |
| PATCH | `/api/commerce/pricing-rules/[id]` | FR-253: version/name/rules/reason; draft-only optimistic update | 404 scope; 409 revision/immutable; 422 formula |
| POST | `/api/commerce/pricing-rules/[id]/actions` | FR-253: APPROVE with effectiveFrom/expiresAt or REVOKE; version/reason required | 404 scope; 409 state/revision; 422 dates |
| POST | `/api/commerce/pricing-rules/preview` | FR-253: server evaluator, rules/input and optional compareRuleSetId; simulation only | 404 scope; 422 formula/input |
| POST | `/api/commerce/pricing-rules/calculate` | FR-253: active rule, input and idempotencyKey; immutable USER_ENTERED result, not publishable | 404 scope; 409 inactive/idempotency; 422 input |
| POST | `/api/commerce/pricing-rules/catalog` | FR-253: OWNER scoped product/expected rule/quantities/reason/idempotencyKey; previewOnly returns exact ledger prices and previewHash without writes; confirmation requires previewHash and uses existing Knowledge admission, never publication success | 404 scope; 409 stale preview/policy; 422 missing cost; runtime/storage/admission errors |
| GET | `/api/commerce/orders?businessId=&status=&origin=&customerId=&conversationId=&includeClosed=&limit=` | implemented (FR-166): `{ businessId, orders[], summary: { open, unpaid, pendingPayments } }` — each order with `code` (`ORD-YYYYMMDD-NNN`), `origin` (CHAT / WALK_IN / ONLINE), `attributed`, `status`, `lines[]` (`productId`, `description`, `qty`, `unitPrice`, `discount`, `lineTotal`), `subtotal`, `discount`, `total`, `paid`, `refunded`, `net`, `pending`, `balanceDue`, `paymentState` (UNPAID / PARTIAL / PAID / OVERPAID / REFUNDED), `payments[]`, `customer`, `version`. Open orders by default | `404 Business not found`; `400` validation |
| POST | `/api/commerce/orders` | implemented (FR-166): `{ businessId, lines: [{ productId?, description?, qty, unitPrice, discount? }], customerId?, conversationId?, origin?, discount?, notes?, orderedAt?, currency? }` — a Conversation supplies its Customer and makes the origin CHAT; a product must be an ACTIVE SKU of the same Business. Audited `SALES_ORDER_CREATED` | `404` (also a viewer without OWNER / SALES_REP); `409 PRODUCT_ARCHIVED`; `422 CUSTOMER_NOT_FOUND \| CONVERSATION_NOT_FOUND \| CONVERSATION_CUSTOMER_MISMATCH \| PRODUCT_NOT_FOUND`; `400` validation (a line needs a product or a description; a discount within its line; two-decimal amounts) |
| GET | `/api/commerce/orders/[id]` | implemented (FR-166): one order with its lines, payments and money | `404 Business not found` |
| PATCH | `/api/commerce/orders/[id]` | implemented (FR-166): `{ action, version, fields?, issueStock?, reason? }` — `UPDATE` (`lines` only while DRAFT; `customerId`, `discount`, `notes`, `orderedAt` while open), `CONFIRM`, `COMPLETE` (with `issueStock: true` every counted line is issued through the Inventory ledger, reference `ORDER:<code>`, or nothing), `CANCEL` (`reason`). Compare-and-swap on `(id, version)`; one audit row per action. No DELETE | `404`; `403 COMMERCE_STOCK_ISSUE_REQUIRES_INVENTORY_AUTHORITY`; `409 SALES_ORDER_VERSION_CONFLICT \| SALES_ORDER_STATUS_INVALID \| SALES_ORDER_LINES_LOCKED \| COMMERCE_SETTLEMENT_NOT_VERIFIED` (COMPLETE needs verified settlement, ADR-120; `details: [{ settled, total, verified, pending, shortfall }]`) `\| COMMERCE_STOCK_SHORTAGE` (with `details: [{ productId, code, required, onHand, shortage }]`) `\| PRODUCT_ARCHIVED`; `422 COMMERCE_SERIAL_LINE_UNSUPPORTED \| CUSTOMER_NOT_FOUND \| PRODUCT_NOT_FOUND`; `400` |
| GET | `/api/commerce/orders/[id]/payments` | implemented (FR-163): `{ orderId, payments[], summary: { paid, refunded, net, pending } }` | `404` |
| POST | `/api/commerce/orders/[id]/payments` | implemented (FR-163): `{ method, amount, kind?, bankReference?, slipFileAssetId?, note?, paidAt? }` records a PENDING payment (default) or refund. Audited `PAYMENT_RECORDED` | `404`; `409 PAYMENT_REFERENCE_TAKEN \| SALES_ORDER_CANCELLED` (a payment, not a refund); `422 PAYMENT_SLIP_NOT_FOUND`; `400` |
| GET | `/api/commerce/payments/[id]` | implemented (FR-163): one payment | `404` |
| PATCH | `/api/commerce/payments/[id]` | implemented (FR-163): `{ action, version, reason? }` — `VERIFY` or `REJECT` a PENDING payment; answers `{ payment, order }` with the order's money recomputed. Audited `PAYMENT_VERIFIED` / `PAYMENT_REJECTED`. No DELETE | `404` (also a viewer without OWNER / PAYMENT_VERIFIER); `409 PAYMENT_VERSION_CONFLICT \| PAYMENT_STATUS_INVALID \| PAYMENT_REFUND_EXCEEDS_PAID`; `400` |
| GET | `/api/commerce/revenue?businessId=&from=&to=` | implemented (FR-163): `{ verifiedNet, refunded, byOrigin: { CHAT, WALK_IN, ONLINE }, byDay: [{ day, net }], pending: { count, amount }, orders: { open, completed } }` — VERIFIED payments net of VERIFIED refunds on the day paid (Asia/Bangkok); `from` / `to` as YYYY-MM-DD | `404`; `400` |

### Commerce — Billing documents and POS (FR-186, FR-183)

Billing uses the Business's configured LegalEntity/Branch identity, tax policy and
verified PromptPay recipient. Preview is non-persistent; issue is an immutable
document with a Business/type/year sequence and idempotency hash. POS composes an
existing SalesOrder, a payment and the Inventory append-only movement. Cash is
VERIFIED at checkout (ADR-126); other methods stay PENDING for the existing payment
authority. The slice accepts THB only.

| Method | Route | Contract | Failure |
|---|---|---|---|
| GET | `/api/commerce/billing/config?businessId=` | implemented (FR-186): active Business billing profile, authoritative LegalEntity link and active Branch choices; missing/inactive configuration is `UNAVAILABLE` | `404` scoped Business |
| PATCH | `/api/commerce/billing/config?businessId=` | implemented (FR-186): OWNER updates Business tax/non-VAT/walk-in/PromptPay settings and selects an existing active Branch; LegalEntity address changes are refused when shared | `404`; `409 BILLING_PROFILE_VERSION_CONFLICT \| BILLING_SHARED_LEGAL_ENTITY`; `422` configuration/recipient/Branch validation |
| POST | `/api/commerce/billing/documents/preview` | implemented (FR-186): `{ orderId, branchId, documentType, buyer: { source: ISSUANCE_INPUT \| ANONYMOUS_WALK_IN, ... }, includePromptPay? }` returns a tax/payment snapshot with no number, persistence or audit event | `401`; `404`; `422 BILLING_CURRENCY_UNSUPPORTED \| BILLING_TAX_NOT_CONFIGURED \| BILLING_NON_VAT_POLICY_DENIED \| BILLING_WALK_IN_POLICY_DENIED \| PROMPTPAY_NOT_CONFIGURED` |
| POST | `/api/commerce/billing/documents` | implemented (FR-186): same request plus required `idempotencyKey`; atomically persists the immutable snapshot, request hash, audit event and per-Business/type/year sequence; identical retries return the original | `400`; `404`; `409` idempotency/sequence conflict; `422` configuration, payment or THB validation |
| GET | `/api/commerce/billing/documents/[id]` | implemented (FR-186): reads one immutable document only when the viewer can view its Business; response includes document number, request hash and parsed snapshot | `404` for missing or out-of-scope document |
| GET | `/api/commerce/pos/catalogue?businessId=&branchId=&warehouseLocationId=` | implemented (FR-183): active Inventory products and available on-hand quantities for a configured Business Branch/WarehouseLocation | `404`; `422` invalid or inactive location |
| POST | `/api/commerce/pos/checkout` | implemented (FR-183): `{ businessId, branchId, warehouseLocationId, lines, payment }` creates the existing SalesOrder, records a payment (`CASH` is VERIFIED by the cashier, ADR-126; other methods PENDING) and appends counted Inventory movements; no provider call. A counted line takes from `warehouseLocationId` first and the rest from unlocated stock, as a separate movement row with no `sourceLocationId`; stock held at another location does not count (BR-026), and a negative unlocated balance does not reduce what `warehouseLocationId` holds; the Business-wide on-hand of the SKU and of each lot still bounds the sale | `400`; `403` missing Commerce/Inventory write authority; `404`; `409 INVENTORY_INSUFFICIENT_STOCK \| INVENTORY_LOCATION_INSUFFICIENT_STOCK` (the location's balance plus any positive unlocated stock is short, or the lot's Business-wide on-hand is; details `{ locationId, onHand, unlocated, requested }`); `422` monetary, quantity, stock or location validation |

## Procurement — suppliers, purchase orders, goods receipts (FR-164, FR-165, ADR-066)

What the Business buys and what arrived. Every route takes the Business as a
selector the service validates against the trusted viewer. Reading needs
Business visibility plus the `procurement` domain (FR-061; the FR-072
`404 Business not found` without it). Keeping suppliers and purchase orders
needs Business OWNER or `PROCUREMENT_BUYER`; posting a receipt needs the same
plus — for the lines that land in the stock ledger — Inventory's write
authority (OWNER or `INVENTORY_MANAGER`). Money is baht with at most two
decimals in every request and response (integer satang in storage). Total,
received and outstanding value, each line's received and outstanding quantity
and the order's `receiptState` are computed on every read from the lines and
the receipt lines.

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/procurement/receipts?businessId=&limit=&offset=` | FR-165: scoped receipt registry, latest first; `{ receipts, hasMore, limit, offset }`; limit 1–200 (default 50), nonnegative offset; persisted PO/supplier/line joins | `404 Business not found`; `400` validation |
| GET | `/api/procurement/receipts/[id]` | FR-165: one scoped persisted receipt, PO/supplier and purchase-order-line joins with lot, expiry and serial values | `404` |
| GET | `/api/procurement/suppliers?businessId=&includeArchived=` | implemented (FR-164): the ACTIVE suppliers (archived on request), each with `code`, contact, `paymentTerms`, `leadTimeDays`, `status`, `purchaseOrders` (count), `version` | `404 Business not found`; `400` |
| POST | `/api/procurement/suppliers` | implemented (FR-164): `{ businessId, code, name, taxId?, contactName?, phone?, email?, address?, paymentTerms?, leadTimeDays?, notes? }` — `code` unique per Tenant. Audited `SUPPLIER_CREATED` | `404` (also a viewer without OWNER / PROCUREMENT_BUYER); `409 SUPPLIER_CODE_TAKEN`; `400` validation |
| GET | `/api/procurement/suppliers/[id]` | implemented (FR-164): one supplier | `404` |
| PATCH | `/api/procurement/suppliers/[id]` | implemented (FR-164): `{ action, version, fields?, reason? }` — `UPDATE` (any supplier field) or `ARCHIVE`. Compare-and-swap on `(id, version)`; one audit row. No DELETE | `404`; `409 SUPPLIER_VERSION_CONFLICT \| SUPPLIER_STATUS_INVALID`; `400` |
| GET | `/api/procurement/purchase-orders?businessId=&status=&supplierId=&includeClosed=&limit=` | implemented (FR-164): `{ businessId, orders[], summary: { open, draft, awaitingDelivery, partiallyReceived, outstandingValue } }` — each order with `code` (`PO-YYYYMMDD-NNN`), `supplier`, `status`, `total`, `receivedValue`, `outstandingValue`, `receiptState` (NONE / PARTIAL / COMPLETE), `receiptCount`, `lines[]` (`productId`, `description`, `qty`, `unitCost`, `lineTotal`, `receivedQty`, `outstandingQty`, `product`), `receipts[]`, `version`. Open orders (DRAFT, SENT) by default | `404`; `400` |
| POST | `/api/procurement/purchase-orders` | implemented (FR-164): `{ businessId, supplierId, lines: [{ productId?, description?, qty, unitCost }], expectedAt?, notes?, orderedAt?, currency? }` — the supplier must be ACTIVE and of the same Business; a product a non-archived SKU of the same Business. Audited `PURCHASE_ORDER_CREATED` | `404`; `409 SUPPLIER_ARCHIVED \| PRODUCT_ARCHIVED`; `422 SUPPLIER_NOT_FOUND \| PRODUCT_NOT_FOUND`; `400` (a line needs a product or a description; two-decimal amounts) |
| GET | `/api/procurement/purchase-orders/[id]` | implemented (FR-164): one order with its lines, receipts and the money computed on this read | `404` |
| PATCH | `/api/procurement/purchase-orders/[id]` | implemented (FR-164): `{ action, version, fields?, reason? }` — `UPDATE` (`lines` and `supplierId` only while DRAFT; `expectedAt`, `notes`, `orderedAt` while open), `SEND`, `CLOSE` (`reason`), `CANCEL` (`reason`; refused once a receipt exists). Compare-and-swap on `(id, version)`; one audit row per action. No DELETE | `404`; `409 PURCHASE_ORDER_VERSION_CONFLICT \| PURCHASE_ORDER_STATUS_INVALID \| PURCHASE_ORDER_LINES_LOCKED \| PURCHASE_ORDER_SUPPLIER_LOCKED \| PURCHASE_ORDER_HAS_RECEIPTS \| SUPPLIER_ARCHIVED \| PRODUCT_ARCHIVED`; `422 SUPPLIER_NOT_FOUND \| PRODUCT_NOT_FOUND`; `400` |
| GET | `/api/procurement/purchase-orders/[id]/receipts` | implemented (FR-165): `{ purchaseOrderId, purchaseOrderCode, receipts[] }` — each with `code` (`GRN-YYYYMMDD-NNN`), `supplierReference`, `receivedAt`, `lines[]` (`purchaseOrderLineId`, `qty`, `lotCode`, `expiresAt`, `serialNos[]`) | `404` |
| POST | `/api/procurement/purchase-orders/[id]/receipts` | implemented (FR-165): `{ lines: [{ purchaseOrderLineId, qty, lotCode?, expiresAt?, serialNos? }], supplierReference?, notes?, receivedAt? }` posts a receipt against a SENT order; counted lines land in the Inventory ledger (reference `PO:<code>/GRN:<code>`); the receipt that completes every line makes the order RECEIVED. Answers `{ receipt, order, posted[] }`. Audited `GOODS_RECEIPT_POSTED` (and `PURCHASE_ORDER_RECEIVED`). No PATCH, no DELETE | `404`; `403 PROCUREMENT_RECEIPT_REQUIRES_INVENTORY_AUTHORITY`; `409 PURCHASE_ORDER_NOT_RECEIVABLE \| PROCUREMENT_RECEIPT_EXCEEDS_ORDERED` (with `details: [{ purchaseOrderLineId, description, ordered, received, outstanding, requested }]`) `\| PRODUCT_ARCHIVED \| INVENTORY_*`; `422 PROCUREMENT_RECEIPT_LINE_NOT_FOUND \| PROCUREMENT_RECEIPT_LINE_NOT_COUNTED \| INVENTORY_LOT_REQUIRED \| INVENTORY_SERIAL_COUNT_MISMATCH`; `400` (an order line once per receipt) |

### Supplier cost-sheet intake (TASK-ZAI-053; proposal cost/quote engine)

The Procurement source snapshot is Business-scoped and idempotent on the file
hash. Preview stores the normalized source and mapping suggestions only. Commit
requires the stored preview hash and a person-confirmed mapping for every source
SKU; it writes the confirmed price breaks and delegates Product carton facts to
Inventory. The migration is additive and locally authored, not production-applied.

| Method | Path | Success | Failure |
|---|---|---|---|
| GET | `/api/procurement/cost-sheets?businessId=&supplierId=&status=&limit=` | Business-scoped source-sheet summaries, newest first | `404 Business not found`; `400` validation |
| POST | `/api/procurement/cost-sheets/preview` | `{ businessId, supplierId, currency, fxRateLocked, sourceRef?, sourceSha256?, lines[] }` → persisted DRAFT preview with locked-rate suggestions; same source hash replays | `404`; `409 PROCUREMENT_COST_SHEET_SOURCE_HASH_REUSED`; `422` supplier or line validation |
| POST | `/api/procurement/cost-sheets/xlsx` | bounded `.xlsx` upload converted to the same preview contract with a byte SHA-256 | `404`; `400` workbook/header/row validation; `413` upload too large |
| POST | `/api/procurement/cost-sheets/commit` | `{ businessId, sheetId or sourceSha256, previewHash, mappings[] }` → confirmed sheet, price-break lines and atomic Product carton updates | `404`; `409` stale/superseded/version conflict; `422 PROCUREMENT_COST_SHEET_MAPPING_UNCONFIRMED or PRODUCT_NOT_FOUND or PROCUREMENT_COST_SHEET_CARTON_CONFLICT` |
| GET | `/api/procurement/cost-sheets/template` | Procurement-owned empty `.xlsx` template with the canonical CostSheet header | `404`; `400` validation |
| GET | `/api/procurement/cost-sheets/[id]` | one Business-scoped source sheet with locked FX, preview and confirmed lines | `404` |

## Project Execution Domains — FR-251 approved contract

Handler and runtime Swagger implemented and verified locally on 2026-09-17;
hosted CI and production release are separate gates recorded in PR443.
`GET /api/projects/{projectId}/domain-view` is the read-only Phase A contract in
[baseline 23](../architecture/project-manager-system/23-PROJECT-DOMAIN-FEATURE-IMPLEMENTATION-BASELINE.md)
and the [FR-251 note](../domains/project-manager/features/FR-251-project-execution-domains.md).
The Next.js handler uses the existing `[id]` folder. Resolve the request viewer and
`assertProjectRoadmapReadable` before aggregates. Return 401 `AUTH_REQUIRED`
or the same redacted 404 `RESOURCE_NOT_FOUND` for missing/deleted/foreign/invalid hierarchy.
200 returns schemaVersion, projectId, observedAt, unique Project work total, unbound
Workstream count and deduplicated primary/supporting domain rows; technical owners
are separate. Snapshot, blocker, contract, gap and Feature authority remain explicitly
unavailable/not bound. GET has no persistence, cache or AuditEvent side effect.
Runtime Swagger carries the exact DTO under `/api/projects/{id}/domain-view`, using
the existing route-inventory parameter name `id`; this is the same wire URL as
`{projectId}` in the design contract. Other candidate operations
remain deferred.

## Project core

| Method | Path | ทำอะไร |
|---|---|---|
| GET/POST | `/api/projects` | list (filter: workspaceId, businessId, tenantId, status, q, limit, view) → `{ items, limit, truncated }` / create; `view=overview\|timeline\|workspace` are explicit relation-rich compatibility reads for existing consumers; create derives `businessId` from the target Space and rejects owner/Space mismatch |
| GET/PATCH/DELETE | `/api/projects/[id]` | detail (includes direct Business owner and Space context) / update with owner/Space invariant / archive |
| GET | `/api/projects/[id]/inventory` | implemented: trusted-viewer, read-only `PROJECT_INVENTORY` DTO v1.0 with bounded work, milestones/gates, contained dependencies, file metadata, repository links, team, progress/evidence and redacted activity sections |
| GET | `/api/projects/[id]/domain-view` | FR-251: authorized read-only Project Execution Domains DTO v1.0; deduplicated primary/supporting Workstream bindings and work counts, technical owners separate, unknown and unavailable sources explicit; correlated typed errors and no writes |
| GET/POST/PATCH/DELETE | `/api/projects/[id]/team` | team in business scope / add member / change role / remove business-scoped member. GET states `accessState` on each member row (same values as `/api/platform/users`) |
| GET/POST | `/api/projects/[id]/files` | list/add ProjectFile metadata reference; optional WorkItem must belong to Project |
| DELETE | `/api/projects/[id]/files/[fileId]` | delete ProjectFile reference within its owning Project |
| GET | `/api/projects/[id]/dependencies` | project-local Dependency Map graph; includes only edges whose endpoints both belong to the opened Project |
| GET | `/api/projects/[id]/roadmap` | implemented: trusted-viewer, read-only `EXECUTION_ROADMAP` DTO v1.0 with authorized Business Goal projections, seven-mode execution vocabulary, work hierarchy, dependencies, roster and closure gates; unsupported owner/risk/source/tag/criteria/evidence fields are explicit unavailable states |
| GET | `/api/projects/overview` | FR-086: trusted-viewer, read-only `PROJECTS_DASHBOARD` DTO v1.0 — status counts over the whole scope, headcount and team count as two separate figures, the enriched row list with size/progress/PIC/priority, and the Top-5-by-priority panel with an explicit empty state. Additive: `/api/projects` is untouched (SDD-047) |
| GET/POST/DELETE | `/api/projects/[id]/teams` | FR-089: Teams attached to this Project / attach / detach. Authorizes the Project **and** the Team, and refuses a cross-Business attach even from a viewer who owns both (ADR-037 D2) |
| GET/POST | `/api/teams` | FR-089: list Teams in a Business scope / create. A Team is an organisational grouping and grants nothing (BR-018) |
| GET/PATCH/DELETE | `/api/teams/[id]` | FR-089: detail / update (Business is immutable) / archive |
| POST/DELETE | `/api/teams/[id]/members` | FR-089: add or remove a Person. Writes no `Membership` row, so team membership can never widen authority (BR-018) |
| GET/PATCH | `/api/platform/users` | OWNER-only list/update of Membership role and domain allow-list. Every status stays listed; each row carries `accessState` (`ACTIVE`, `PENDING`, `SUSPENDED`, `REVOKED`, or `EXPIRED` for an `ACTIVE` row past `expiresAt`) and `manageable`. PATCH refuses a row that is not `ACTIVE` with `409 MEMBERSHIP_NOT_ACTIVE`, after the ownership check |
| GET/POST | `/api/workstreams` | list (filter: projectId, executionMode) / create |
| PATCH/DELETE | `/api/workstreams/[id]` | update / archive |
| GET/POST | `/api/work` | list work items (filter: projectId, workstreamId, executionMode, subtype, status, q) / create |
| PATCH/DELETE | `/api/work/[id]` | update (metrics merge) / soft delete |
| POST | `/api/work/agent-mission-submissions` | TASK-ZAI-012 bounded PM-MISSION-01 intake. Authenticated human submits `{ missionId, expectedRevision, expectedDigest, workstreamId, optionalContainerId? }`; server checks current Workstream write authority and scope, re-reads the verified Agent draft, then creates one ordinary `PLANNED` WorkItem and binds immutable evidence in the same transaction. Same-source replay returns the existing item; revision/digest/scope conflicts fail closed. Human remains submitter/audit actor; Agent is provenance only. No execution/release authority |
| POST, PATCH | `/api/containers`, `/api/containers/[id]` | create / update container |
| GET/POST, PATCH | `/api/milestones`, `/api/milestones/[id]` | list milestones+gates / create / update |
| POST, PATCH | `/api/gates`, `/api/gates/[id]` | create / update gate (evidence merge) |
| GET/POST, DELETE | `/api/dependencies`, `/api/dependencies/[id]` | list resolved edges (filter projectId) / create (cycle-checked) / delete |
| GET/POST, PATCH | `/api/repositories`, `/api/repositories/[id]` | list / register / update repo metadata |
| POST, DELETE | `/api/repositories/link`, `/api/repositories/link/[id]` | link / unlink project↔repo |
| GET | `/api/resolve?type=&code=` | human code → internal id |

`GET /api/projects` returns a machine-checked Project list projection. Each item
contains `id`, `code`, `name`, `description`, `type`, `status`, `businessId`,
`workspaceId`, `workspace { code, name, scopeType }`, ISO `startAt`/`targetAt`,
and `workstreamCount`. Archived rows (`deletedAt IS NOT NULL`) are excluded;
the default and hard maximum limit is 500, and `truncated` discloses when the
most recent window is incomplete. Filters compose with `AND`, Business filters
use direct `Project.businessId`, and ordering is `updatedAt DESC, id DESC`.

`view=list` is the default stable Project list contract. `/overview`, the global
Schedule, and Space detail send `view=overview`, `view=timeline`, and
`view=workspace` explicitly and receive their existing relation-rich array shape;
these compatibility reads are not second stable list DTOs and are not used by
`/projects`.

## Progress / Import / Backup / Audit

| Method | Path | ทำอะไร |
|---|---|---|
| GET | `/api/progress/workstream/[id]` | strategy progress + evidence + warnings |
| GET | `/api/progress/project/[id]` | weighted roll-up + per-workstream results |
| GET | `/api/progress/portfolio` | portfolio/group progress reporting API; not the operational `/overview` landing (FR-041 / ADR-013) |
| POST | `/api/import/dry-run` | `{plan, workspaceId?}` → valid/errors + preview (insert/update/conflict) — read-only |
| POST | `/api/import/commit` | เหมือน dry-run แล้ว commit ใน transaction เดียว + audit |
| POST | `/api/import/bundle/dry-run` | `{bundle}` (ExecutionPlanBundle) → one combined programme preview: strategy + per-Project PlanEnvelope dry-runs + cross-Project dependencies + symbol resolution — read-only, authorized เหมือน commit (FR-108, ADR-049 D5/D7) |
| POST | `/api/import/bundle/commit` | `{bundle}` → atomic single-transaction commit ของทั้ง programme ผ่าน orchestrator ที่เรียกเฉพาะ service เดิม; bundle receipt + idempotent replay ด้วย `trace.idempotencyKey` (FR-108, ADR-049 D8/D9) |
| POST | `/api/import/meeting-actions/dry-run` | `{intake, workspaceId?, projectId?}` → validates a strict FUNG/Lalin AI meeting-action envelope, resolves source identity and target scope, previews WorkItems and reports unresolved/out-of-scope assignees without persistence. |
| POST | `/api/import/meeting-actions/commit` | Same meeting-action contract after dry-run; commits through the existing PlanEnvelope transaction and AuditEvent path with `trace.idempotencyKey`. |
| GET | `/api/backup/export` | full snapshot JSON |
| GET | `/api/tenant/export` | FR-298: read-only portable JSON export of the viewer's OWN Tenant, Tenant OWNER only (`ownsTenant`; Business ownership, membership and operator authority are refused 404, identical to a missing Tenant). Query: `tenantId?` (required when the viewer owns several), `collection?` (businesses, workspaces, projects, workstreams, workItems, milestones, people, memberships) and `cursor?` to page one collection (2000 rows per page). Allowlisted fields only; no credentials, tokens, keys or free-form JSON columns. Includes a 500-event audit summary on the unpaged request. Rate class `expensive`; each call writes a TENANT_DATA_EXPORTED audit event. Responds `Cache-Control: no-store` with an attachment filename. |
| POST | `/api/backup/import` | `{snapshot}` = preview; `{snapshot, confirm:true}` = restore |
| GET | `/api/audit` | events (filter: entityType, entityId, limit), plus `entityTypes: [{value, count}]` — every entityType present in the log with how many rows carry it. The facet is **unfiltered**: it counts the whole table, not the current `where`, so choosing one option never removes the others and the counts stay true past the `limit` window. The audit console builds its filter from this instead of a hand-kept list, which covered 15 of the 57 entityTypes the codebase writes (FR-014) |

## Managed local files (FR-045 — implemented beta)

| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/api/files` | viewer-authorized FileAsset query / managed ingest by Business or Project scope |
| GET | `/api/business/files?businessId=` | selected Business plus its owned Projects, one row per asset |
| GET/POST | `/api/projects/[id]/files` | existing compatibility contract backed by the new read/write service after migration |
| GET | `/api/files/[id]/content` | authorized content stream or download; no arbitrary filesystem path input |
| POST | `/api/files/[id]/relink` | explicitly confirm a contained new relative path for a missing asset |
| POST | `/api/files/[id]/reveal` | local-runtime capability only; hosted mode returns capability-disabled |
| POST | `/api/files/reconcile` | dry-run by default; confirm applies audited missing/untracked decisions |
| POST | `/api/files/cache/rebuild` | rebuild disposable projections from SQLite/content metadata |
| GET/POST | `/api/files/mounts` | list or upsert a device-local Business mount |
| POST | `/api/files/migrate` | owner/dev dry-run or confirmed ProjectFile migration |
| DELETE | `/api/files/[id]` | soft-delete managed metadata; physical content is not silently deleted |

Storage-kind requests are Zod-validated and scope is resolved server-side. No
content endpoint accepts an absolute client-supplied path. The existing Project
Files endpoints remain available through the compatibility boundary.

## Managed-original recovery (FR-292/FR-293 — activation held)

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/files/[id]/recovery-operations` | Strict JSON `{expectedVersion}` preparation. Ordinary composition remains unavailable. |
| GET | `/api/files/[id]/recovery-operations/[operationId]` | Current actor/owner-authorized status; no provider IO or confirmation token. |
| POST | `/api/files/[id]/recovery-operations/[operationId]/[action]` | Only `preview`, `stage`, `confirm`, `inspect`, `abandon`; no create/status aliases. |

The adopted [OR0 transport contract](../change-requests/project-manager/compact-managed-blob-recovery-or0-20261029.md#proposed-transport-v1)
and [OR3 operator sequence](../plans/COMPACT-MANAGED-BLOB-RECOVERY-20261029.md#or3--supported-operator-application-workflow)
define the strict fields and safe custody outcomes. All POSTs use the persisted
cookie Session, configured same Origin and `X-Zuri-API-Write-CSRF` issued by
`GET /api/auth/csrf`, before body parsing. Preview streams descriptor then content
only after the exact spool reservation; JSON/multipart extras, uploaded refs,
compression, changed bytes and stale authority are refused. Confirm is separate
from preview/staging. Inspect reconciles an existing write and never retries PUT.
Responses use no-store; errors are `{code,message,requestId,retryable}` with no
provider diagnostics. UNKNOWN/STAGING is 202, never a retry instruction.

**Unavailable by design:** default routes have no recovery service composition;
after authentication/CSRF they return `503 MANAGED_BLOB_RECOVERY_NOT_QUALIFIED`.
No environment or caller flag enables them. Controlled browser/HTTP fixtures are
transport evidence only. The supported reserved-ref backup round trip, normal
operator/installed acceptance, provider and other release gates remain OPEN.

## Managed-blob transfer (FR-293 — candidate, TEST admission only)

| Method | Path | Contract |
|---|---|---|
| GET | `/api/backup/transfers` | Lists the current operator's recent safe job DTOs so a lost export response can be recovered without exposing confirmation material. |
| POST | `/api/backup/transfers/export` | PM-owned installation-operator export. Persists the immutable JSON snapshot selection and returns 202 with a job DTO; status is polled and the sealed package is available only after COMPLETE. |
| POST | `/api/backup/transfers/preview` | Stages a bounded package into target-local private spool and records a persisted preview. Validates codec, snapshot, object hashes, current erasure policy and replace-all impact before any provider write. |
| GET | `/api/backup/transfers/[jobId]` | Actor-bound, no-store status; never returns confirmation material or provider diagnostics. |
| GET | `/api/backup/transfers/[jobId]/package` | Downloads the exact sealed package after spool and digest revalidation. |
| POST | `/api/backup/transfers/[jobId]/confirm` | One-use, expected-version confirmation. Persists the restore attempt and returns 202; duplicate committed requests read durable state and never replay replace-all. Replace-all writes are admitted only by source-bound disposable TEST provenance; every other target is refused. Successful restore leaves the installation generation `NEEDS_ADMISSION`. |
| POST | `/api/backup/transfers/[jobId]/inspect` | Reconciles an existing attempt and recorded provider receipts; does not retry an uncertain write. |
| POST | `/api/backup/transfers/[jobId]/abandon` | Closes only an unattempted job; uncertain or provider-writing custody remains retained for reconciliation. |

Every POST requires a persisted installation-operator session, exact configured
Origin and session-bound CSRF before body parsing. Job, per-object custody and
spool are installation-local and excluded from the portable JSON snapshot.
Erasure policy is checked before restore writes. The ordinary backup JSON shape
and round trip remain unchanged for snapshots without reserved managed-blob
references; snapshots containing reserved references are refused by the ordinary
path. Ordinary FR-292 recovery remains unavailable. This is source and disposable
TEST evidence only: no production/Supabase migration, provider or installed
acceptance is claimed.

## Intake surfaces (FR-017..FR-020 — shipped)

| Method | Path | ทำอะไร |
|---|---|---|
| POST | `/api/import/xlsx` | อัปโหลด workbook → envelope → dry-run รายแถว (FR-018) |
| GET | `/api/import/template` | generate Excel template จาก Zod schema (FR-018) |
| GET | `/api/docs` | OpenAPI 3 spec generated from the live Zod schemas (FR-019) |
| GET | `/api/docs/reference` | FR-019: readable HTML rendering of the same OpenAPI document — no script, no external asset; `?lang=th` for Thai labels. Same access rule as `/api/docs` (exact loopback host, or a session, or an Enterprise API access key); `403`/`401` refusals are the JSON bodies `/api/docs` returns. `Cache-Control: no-store` |
| GET | `/api/resolve?system=&value=` | external ID → internal id via ExternalRef; 404 unmapped, 410 dangling (FR-019) |
| POST | `/api/mcp` | MCP JSON-RPC transport for `initialize`, `notifications/initialized`, `tools/list`, and `tools/call`; resolves the trusted request viewer before any session or tool operation; requires `Mcp-Session-Id` after initialization; exposes `project_manager.plan_dry_run`, `project_manager.plan_commit`, scoped `project_manager.work_read`, and authorized `project_manager.work_status_update`, plus the separate `data_pipeline.*` run/document/event/monitor/replay namespace (FR-069/FR-071) |
| GET | `/api/health` | FR-142: deployment liveness probe (ADR-058). No session required; runs one trivial `SELECT 1` against the configured database and answers `{status:'ok', db:'ok', uptimeSeconds, dbLatencyMs, checkedAt}` (200) or `{status:'degraded', db:'unreachable', …}` (503), `cache-control: no-store`. Never carries an error message, host or credential (SEC-009). Docker Compose polls it to mark `web` healthy and to start ngrok after it |
| GET | `/api/health/deep` | FR-142: deep readiness probe. NOT public: requires `Authorization: Bearer <ZURI_HEALTH_DEEP_TOKEN>` (32+ chars, constant-time compare; unset token fails closed). 401 `HEALTH_DEEP_CREDENTIAL_REQUIRED` without it. Returns `{status:'ok'\|'warn'\|'degraded', checks:{database, rateLimitTable, retentionSweep}, config:{ok, problemCount, problems:[{code, variable}]}, latencyMs, checkedAt}`; 200 for ok/warn, 503 when the database or RateLimitBucket is unreachable. Variable names only, never values or error text (SEC-009). Exempt from the API rate limiter (FR-224). |
| GET | `/api/projects/[id]/tree` | nested project → part-projects → part-tasks → workpackages for the Structure Plan (WBS) canvas |

## Asset Management intake validation (FR-133..136 — foundation preview)

| Method | Path | Contract |
|---|---|---|
| POST | `/api/assets/intakes/validate` | trusted viewer plus selected visible Business and `assets` domain grant; the request body is one strict `AssetIntakeEnvelope` (including its Business and optional depreciation input) → `{mode: PREVIEW_ONLY, applied: false, validation, depreciationPreview?, unavailableAdapters}`. The server derives Tenant/Business authority, rejects cross-Business input and performs no upload, OCR/Vision call, LINE retrieval, Sheet synchronization, Procurement lookup, registration, Finance approval, journal posting or other provider action. Validation candidates remain human-review evidence (FR-133..136, SEC-023, ADR-055). |

## Asset evidence execution (FR-137..140)

Browser evidence/workbook mutations carry the selected Business in
`x-zuri-business-id` so viewer/domain/write authority can be resolved before multipart
bytes are parsed. JSON routes carry a Business in their canonical body and still derive
Tenant/authority server-side. All collection/workbook surfaces are capped; no route
returns an object-store credential, raw blob reference or public evidence URL.

The standard Server/OpenAI extraction route remains active. Edge extraction-job
claim, evidence, completion and failure routes were retired by ADR-110; existing
`AssetExtractionJob` records remain historical and are not resumed or deleted.

| Method | Path | Contract and side effects |
|---|---|---|
| POST | `/api/assets/evidence` | multipart `file`, selected Business header, owner/`ASSET_RECEIVER`; allow-listed magic bytes and 20 MiB cap → `{evidence:{id,code,name,mime,size,sha256,status}}`. Private object upload precedes MANAGED_BLOB FileAsset metadata; metadata failure best-effort removes the object; same-Business active duplicate hash returns the existing FileAsset. |
| POST | `/api/assets/evidence/[id]/extract` | selected Business header and write authority; reads one active same-Business FileAsset, invokes the configured OpenAI Responses adapter with `store:false` and strict structured output, stores `EXTRACTED` candidate/provenance and audit evidence. It cannot review or approve. Provider/config/timeout/schema failure changes no review/readiness state. |
| POST | `/api/assets/evidence/[id]/review` | selected Business header plus owner/`ASSET_REVIEWER`; strict `{decision: ACCEPT, CORRECT or REJECT; corrections[]; note?}` appends a review version, reviewer/time and audit evidence, then recalculates intake readiness without overwriting extraction. |
| POST | `/api/assets/intakes` | one canonical `AssetIntakeEnvelope`; owner/receiver; all FileAsset refs must be active and same-Business. Persists normalized/validation snapshots, evidence and typed refs transactionally. `Business + channel + correlation` replay returns the prior intake only when payload hash agrees; otherwise 409. Highest result is `READY_FOR_REGISTRATION`. |
| GET | `/api/assets/intakes` | authorized read; `{businessId, status?, limit?}`; status defaults to `READY_FOR_REGISTRATION` and accepts only `DRAFT`, `NEEDS_REVIEW`, `READY_FOR_REGISTRATION` or `REGISTERED`. Returns at most 100 active same-Business summaries, newest first (`id`, `code?`, `status`, item `name`, `categoryCode`, `serialNumber`, `cost`, `currency`, `createdAt`); limit defaults to 50. Does not register an asset. |
| GET | `/api/assets/import/template?businessId=` | authorized read; returns generated `.xlsx` with Read Me, Assets, Evidence, ProcurementRefs and Lookups. No mutation. |
| POST | `/api/assets/import/xlsx` | selected Business header, owner/receiver and multipart `.xlsx` up to 10 MiB; returns envelopes, validations and sheet/row/column errors. No persistence. |
| POST | `/api/assets/import/sheets` | strict `{businessId,spreadsheetId,revisionId,range,rows}` with at most 500 rows; returns server snapshot hash plus canonical preview. No Google OAuth, remote fetch, polling, two-way sync or apply. |
| GET | `/api/assets/intakes/export?businessId=` | authorized read; returns at most 500 active intake snapshots as Google Sheets-ready `.xlsx`, excluding blob refs/credentials/raw bytes. |

Runtime configuration for provider-backed calls is server-only:
`SUPABASE_URL`, `SUPABASE_STORAGE_SERVICE_ROLE_KEY` (or existing service-role alias),
`ZURI_ASSET_EVIDENCE_BUCKET`, `OPENAI_API_KEY`, and optional
`ZURI_ASSET_EVIDENCE_MODEL`. The bucket must already exist and remain private.

## Asset Register management (FR-133, FR-135)

| Method | Path | Contract and side effects |
|---|---|---|
| GET | `/api/assets/lookup` | authorized fast read; `{businessId, code? \| token? \| id?}` resolves registered asset by Asset Code, QR lookup token, or serial number with active custodian, location, and project allocation. |
| GET | `/api/assets/register` | authorized read; `{businessId, search?, categoryCode?, status?, branchId?, limit?, cursor?}` returns paginated registered assets list with counts and facets. |
| POST | `/api/assets/register` | owner/writer; `{businessId, intakeId, assetCode?}` promotes a READY_FOR_REGISTRATION intake into canonical `RegisteredAsset`, mints formatted `AST-YYYY-XXXXX` and QR token, and records `ASSET_REGISTERED` audit event. |
| GET | `/api/assets/register/[id]` | authorized read; `{businessId}` with route param `id` returns registered asset detail, location history, and responsibility history. |
| POST | `/api/assets/register/[id]/responsibility` | owner/writer; `{businessId, role, personId, orgUnitRef?, effectiveFrom?, note?}` closes current active responsibility interval and creates new `AssetResponsibility` with audit logging. |
| POST | `/api/assets/register/[id]/relocate` | owner/writer; `{businessId, branchId?, locationCode, locationName, isPrimary?, effectiveFrom?, note?}` closes current primary location interval and creates new `AssetLocationHistory` with audit logging. |
| POST | `/api/assets/register/[id]/allocate` | owner/writer; `{businessId, projectId, workstreamId?, quantity?, exclusive?, effectiveFrom?, purpose?}` allocates asset to project/workstream, sets status to `IN_USE` with audit logging. |
| POST | `/api/assets/register/[id]/return` | owner/writer; `{businessId, allocationId?, returnCondition?, effectiveTo?, note?}` closes project allocation, updates condition, sets status to `ACTIVE` when unallocated with audit logging. |
| POST | `/api/assets/register/[id]/verify` | owner/writer; `{observedLocationName?, observedBranchId?, condition?, notes?, relocateIfMismatch?}` records physical stocktake scan observation, updates condition and location if requested, emitting `ASSET_PHYSICALLY_VERIFIED` audit event. |
| GET | `/api/assets/register/[id]/depreciation` | authorized read; `{businessId, usefulLifeMonths?, residualValue?, recalculate?}` returns deterministic straight-line depreciation schedule preview and persists preview candidate (FR-136). |
| GET/POST | `/api/assets/register/[id]/maintenance` | owner/writer; GET lists service history logs from audit stream; POST creates maintenance ticket (`action: CREATE`, status → `MAINTENANCE`) or completes repair (`action: COMPLETE`, status → `ACTIVE`/`IN_USE`) with audit logging (FR-133, FR-135). |
| GET/POST | `/api/assets/register/[id]/dispose` | owner/writer; GET lists disposal records from audit stream; POST finalizes decommissioning & disposal (`method: SCRAP\|SELL\|DONATE\|LOSS_THEFT`, status → `DISPOSED`), verifies no active project allocation, and records `ASSET_DISPOSED` audit event (FR-133, FR-135). |

## External document intake (FR-071 — staging receiver)

These routes are the CloudSoTAgent boundary for the local external-document
`smartgift.document-intake.v1` contract (a persisted legacy name). They resolve the IntegrationConnection
server-side and never accept Tenant or Business authority from the request body.
The receiver writes only to the existing private `RawExternalRecord` application
staging layer, creates an `IngestionRun` and `AuditEvent`, and does not promote
Product or Customer data into canonical tables.

| Method | Path | Contract |
|---|---|---|
| POST | `/api/ingest/documents` | installation-operator only; `{connectionId, contract}`; validates artifact hash/document id, Thai document evidence, domain allowlist, classification and staging target; exact idempotent replay returns `UNCHANGED`; response contains receipt IDs/hashes/counts only |
| GET | `/api/ingest/documents` | Business-visible read; `{businessId, rawRecordId?, domain?, limit?}` resolves the active primary document-intake connection server-side, while `{connectionId, ...}` remains available to operators; returns `configured: false` when no receiver is provisioned and otherwise returns bounded monitor metadata (IDs, hashes, counts, status and methods) with raw payload, source path and restricted fields redacted |

The connection must be an active primary connection with
`provider=SMARTGIFT_DOCUMENT_INTAKE` and
`purpose=DATA_DOCUMENT_INGESTION`. Production provisioning of that connection,
remote Supabase/RLS evidence, and the later validated canonical promotion remain
explicit gates outside this receiver slice.

The Codex bridge uses `data_pipeline.document_stage` so the server resolves the
active connection from the server-owned `PipelineRun`; the local outbox cannot
choose `tenantId`, `businessId` or `connectionId`.

## Full pipeline tracking (FR-071 — local ledger and monitor)

These server-owned routes expose only redacted run/step/record/reconciliation/
gate evidence. Pipeline events are validated against the FR-071 identity and
transition contract; replay creates a queued lineage request and does not claim
that a Codex worker or Supabase apply executed.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/pipelines/health` | FR-215 (ADR-085 D5): bounded live health read model for the active Business only — authorizes the Knowledge and owning-domain scope, reads `PipelineRun`, `LineConversationJob`, `LineOaRichMenuJob` and `AssetExtractionJob` through one bounded read port each, returns counts/failures/last-run timestamps when available, and returns unavailable/null on failed reads without inventing zeroes |
| GET | `/api/pipelines/runs` | scope-filtered bounded run list; `businessId`, `status`, `limit` and provenance filters are server-validated |
| POST | `/api/pipelines/runs` | installation operator creates one idempotent `QUEUED` run envelope; source/artifact identity and scope are explicit |
| GET | `/api/pipelines/runs/[executionRunId]` | server-filtered monitor read model with stage timeline, first failure, redacted record outcomes, reconciliation, gate evidence, freshness and lineage |
| POST | `/api/pipelines/runs/[executionRunId]/events` | installation operator/allow-listed worker submits stage, record, heartbeat, reconciliation or gate event with exact idempotency |
| POST | `/api/pipelines/runs/[executionRunId]/replay` | authorized operator creates a new queued full/stage/record/provenance replay lineage after source/hash/scope checks |
| GET | `/api/pipelines/knowledge/[executionRunId]` | FR-109/FR-110 (ADR-067): one `pipeline_job_id` resolves a `DPL-KNOWLEDGE-INGEST-V1` run, its seventeen step identities (the `executionStepId`/`attemptId` a reporter must echo), gate decisions and the clockless §5 job state; readable by whoever may read the run and by the run's Tenant's FR-102 data-plane key |
| POST | `/api/pipelines/knowledge/[executionRunId]/stages` | FR-110 (ADR-067): GKS/GenesisBlockDB report one Stage 9–16 occurrence — strict envelope of control identity, scope, `outcome`, BR-022 `failure`, `startedAt`/`finishedAt` and the six NFR-020 counters; a Tier 1 stage id is refused, a step/attempt/stage that disagree with the materialised row is 409, the same report replays `UNCHANGED`, a conflicting retry is 409 |
| POST | `/api/pipelines/knowledge/[executionRunId]/gate` | FR-110 AC-110.4 (ADR-067): the Stage 17 decision, recorded as `PipelineGateDecision` evidence (verdict, snapshot, five dimensions) with an FR-071 ledger status; the shared envelope refuses an `APPROVED` row whose verdict or dimensions block publication |
| POST | `/api/pipelines/knowledge/[executionRunId]/finish` | FR-110 (ADR-067 D3): closes the run from the ledger — `SUCCEEDED` only with every executed stage 2–17 succeeded behind an approved, publishable gate, `FAILED` on any failed stage or rejected gate, otherwise 409 with the list of what is still owed; the body carries no status |
| POST | `/api/pipelines/knowledge/evidence/pull` | FR-110 (ADR-068): one installation-operator tick of the evidence pull — `zuri-ai → MSP → gks_stage_evidence_export` for one `KnowledgeScope` (`{ scope, limit?, maxPages? }`), every attributable Stage 9–16 row applied through the reporter receiver, the per-scope cursor advanced only past rows that landed; returns `applied` / `unattributed` / `held` / `blocked`; 503 when `ZURI_MSP_COMMAND` is not configured |

## Verification and release boundary

`scripts/doc-preflight.mjs` performs the mechanical checks:

- every current API route handler is represented by a current path in this
  appendix;
- the `api-spec-counts` route-handler marker matches the route-file enumeration;
- the interface inventory separately covers every current page route and its
  published operational domain counts; and
- generated graph/projection freshness is checked by `npm run docs:check`.

Missing current paths are release-blocking documentation drift. Planned/deferred
paths are allowed only in the explicitly labelled deferred section and are not
included in the current handler count. A passing local check still does not prove
production identity, external Secret Manager availability, LINE activation or
canary evidence; those remain owner-gated release criteria.

## Staff shifts — FR-315, FR-316 (ADR-132)

All need a signed-in person, the `shifts` module on and the `people` domain.
Staff with an ACTIVE Employment read; writes need an OWNER (or `shifts.manage`,
which no role grants yet).

| Route | Methods | Purpose |
|---|---|---|
| `/api/shifts` | GET, POST | schedule of a date range; draft a shift |
| `/api/shifts/[shiftId]` | PATCH, DELETE | edit; delete a draft or cancel a published shift |
| `/api/shifts/publish` | POST | publish a range, all or nothing |
| `/api/shifts/copy-week` | POST | copy planned shifts as drafts |
| `/api/shifts/board` | GET | live board |
| `/api/shifts/setup` | GET | Branches, settings, templates, staff |
| `/api/shifts/policy` | PUT | Branch timing rules |
| `/api/shifts/positions` | POST | add a position |
| `/api/shifts/templates`, `/api/shifts/templates/[templateId]` | POST, PATCH | add, archive a template |
| `/api/shifts/terms` | PUT | a person's working term |
| `/api/shifts/punches` | POST | manager punch entry or correction |

## CHANGELOG

| Version | Date | Status | Summary | Commit Hash | Agent |
|---|---|---|---|---|---|
| 1.129.0b | 2026-11-13 | candidate | FR-230 / FR-245 / SEC-034: strict count-only dry runs for CRM retention and archive expiry; all four worker calls participate in `--dry-run`; route inventory and count marker unchanged; no production schedule or run claimed | working-tree | Codex |
| 1.130.0b | 2026-11-13 | candidate | FR-195 adds `POST /api/access-invites`, `POST .../accept`, `POST .../decline` and `DELETE .../[id]`; 379 Next route handlers, 380 OpenAPI paths and 496 operations. The existing WorkspaceInvite route family is unchanged. | working-tree | Codex |
| 1.105.0b | 2026-10-12 | candidate | FR-270 OWNER-scoped weekly WIG execution: additive Strategy projection and seven write handlers; 342 route handlers, 343 OpenAPI paths, 448 operations; migrations authored locally, not production-applied | working-tree | Codex |
| 1.102.0b | 2026-10-05 | candidate | FR-278 read-only Business-scoped executive dashboard at `/api/growth/line-sales`; 331 route handlers, 332 OpenAPI paths, 437 operations; local implementation only | working-tree | Codex |
| 1.101.0b | 2026-09-27 | candidate | FR-022 (ADR-093 1.2.0): `POST /api/crm/customers/[customerId]/retention-consent` and `.../retention-consent/revoke`. Route handler count 328 -> 330 | working-tree | Claude Opus 5.5 (MC0) |
| 1.100.0b | 2026-09-27 | candidate | ADR-111 D5 adds the SCM service's private core façade at `/api/internal/scm/v1/[operation]` (one path, POST only: `resolve-scope`, `branch`, `branches`, `customer`, `conversation`); inventory 327 -> 328 route handlers, 328 -> 329 paths / 433 -> 434 operations; no production route switch claimed | working-tree | Claude Opus 5.5 |
| 1.99.0b | 2026-09-27 | candidate | Conversation Runtime v1 `memory` operation for memory-sync opt-in turns; Core stays the only MSP caller. Route inventory unchanged | working-tree | Claude Opus 5.5 (MC0 W5) |
| 1.98.0b | 2026-09-27 | candidate | FR-275 Marketing Insights reads: `/api/insights/brands`, `/summary`, `/metric/[metricKey]`, `/metric/[metricKey]/export`, `/content`; 503 INSIGHTS_NOT_CONFIGURED in this release. 322 + 5 = 327 handlers; 323 + 5 = 328 paths; 428 + 5 = 433 operations | working-tree | Claude Opus 5.5 (MC0) |
| 1.97.0b | 2026-09-27 | candidate | `POST /api/knowledge/catalog-files` returns `fileStatus`/`knowledgeStatus`/`knowledgeCode?`/`admission?` so a stored file with a failed Knowledge admission is a 200 partial outcome (#543) | working-tree | Claude Opus 5.5 (MC0) |
| 1.96.0b | 2026-09-27 | candidate | ADR-110 retires 20 Edge Device, harness and legacy paths (23 operations) from the 1.95 Notion baseline; ADR-106 / SDD-110 adds one Conversation Runtime Core path with GET + POST. Composed inventory: 342 - 20 + 1 = 323 paths; 449 - 23 + 2 = 428 operations. Stored records/schema, signed LINE ingress, PRP key flow and Knowledge/RAG remain; no migration or deployment | working-tree | Codex |
| 1.94.0b | 2026-09-24 | candidate | ADR-108 D4 adds the Market Intelligence private core façade at `/api/internal/market-intelligence/v1/[operation]` (one path, GET + POST); inventory 336 -> 337 paths / 442 -> 444 operations; no production route switch claimed | working-tree | Codex |
| 1.92.0b | 2026-09-22 | candidate | FR-268 (ADR-101 D6 Phase 1): three handler files under `/api/business/goals/[id]/key-results` and `/api/business/key-results/[id]`(`/check-ins`) — create/patch a Key Result and record a weekly check-in, OWNER-only, write-through recompute of the parent Goal's progress (SDD-107, BR-044). Route handler count 331 -> 334 | working-tree | Claude Sonnet 5 |
| 1.90.0b | 2026-09-22 | candidate | FR-069: add owner-attested FUNG/Lalin AI meeting identity binding plus strict meeting-action dry-run/commit handoff into the PM PlanEnvelope single-writer path; route handler inventory 326 -> 329 | working-tree | Codex |
| 1.88.0b | 2026-09-19 | candidate | Compose FR-254 Knowledge Console source, scoped run/corpus/citation routes and artifact lineage contract with the current 309-path baseline; target 315 paths/419 operations | 2bd61b49 | RWANG |
| 1.87.0b | 2026-09-18 | candidate | Add authenticated TaskUsageLedger projection and explicit taskCode attribution; reconcile composed inventory to 309 paths/412 operations; no database model or migration | 56ae925a | RWANG |
| 1.86.0b (LINE local execution v2) | 2026-09-17 | beta | Preserve the live FR-254 Knowledge Console and add approved LINE local execution v2 context/tool routes on the pricing and CRM baseline; route handler inventory 302 -> 304 and operations 402 -> 404. Production activation remains separate. | composition-2bd61b49-0c7fd884 | RWANG |
| 1.86.0b | 2026-09-17 | candidate | Compose eight Feature writes, snapshot capture, strict schemas/refinements and owner read-side CAS headers; target 308 paths/411 operations, final composed verification pending | 052821a7 + 892f23f3 | RWANG |
| 1.85.0b | 2026-09-17 | candidate | Compose FR-252 CSRF and four Feature GET routes with main 892f23f3; preserve Pricing, CRM and LINE. Inventory 303 paths/402 operations; read/API tests locally pass, full composed gates pending | 052821a7 + 892f23f3 | RWANG |
| 1.84.0b | 2026-09-17 | beta | Compose FR-253 Pricing, deployed CRM legal hold and LINE context/tool routes; 298 paths/397 operations | 892f23f3 | RWANG |
| 1.83.0b (PM branch) | 2026-09-17 | candidate | Add FR-252 Identity CSRF issuer and typed runtime Swagger; one GET handler (289 to 290), implementation verification in progress | bd99651f | RWANG |
| 1.83.0b | 2026-09-17 | beta | Approved LINE local execution v2: negotiated deadline, scoped memory/corpus context, invocation receipts; add device-scoped context and Project/Work tool routes (296 → 298). Production activation remains separate. | working-tree | RWANG |
| 1.83.0b | 2026-09-17 | candidate | FR-254 adds six console route handlers and GET source history; current authority, cursor pages and immutable citation artifacts | working-tree | RWANG |
| 1.82.0b | 2026-09-17 | candidate | Implement and locally verify owner-approved FR-251 read-only Domain-view contract and runtime Swagger; one GET handler added (288 → 289), typed scope refusals and operation-only SessionAuth verified | reviewed baseline 7465080f; PR443 | RWANG |
| 1.82.0b | 2026-09-16 | candidate | SEC-034 (ADR-093 D6, TASK-ZAI-113): one handler file, `POST /api/crm/customers/[customerId]/legal-hold` — records an OWNER-recorded legal hold on a Customer's chat evidence archive; while active, a PDPA erasure defers destroying the archive key instead of destroying it. Route handler count 288 -> 289 | working-tree | Claude Sonnet 5 |
| 1.82.0b (Knowledge branch) | 2026-09-16 | candidate | FR-215: add `GET /api/pipelines/health` as a Business-scoped local read model backed by four owning-domain ports; unavailable reads remain null and unbacked edges have no number. Route handler count 288 -> 289 | working-tree | RWANG |
| 1.81.0b | 2026-09-16 | candidate | FR-248, FR-249 (ADR-095 D2, D3): two handler files, `POST/GET /api/platform/usage-events` (record one's own usage; operator reads the breakdown) and `POST /api/platform/usage-events/rollup` (deployment-authenticated 90-day rollup, same shape as the retention sweep). Route handler count 286 -> 288 | working-tree | Claude Sonnet 5 |
| 1.80.0b | 2026-09-16 | candidate | FR-247 (ADR-095 D1): two handler files, `GET /api/platform/error-events` and `PATCH /api/platform/error-events/[id]` — the deduplicated error list and its resolve action, both operator-only and audited, never request/response content. Route handler count 284 -> 286 | working-tree | Claude Sonnet 5 |
| 1.79.0b | 2026-09-16 | candidate | FR-245 (ADR-093 D7, TASK-ZAI-112): one handler file, `POST /api/crm/customers/[customerId]/chat-evidence/retrieve` — the archive's one retrieval path, OWNER at AAL2 through the FR-224 gate, grouped by session, every attempt audited. Route handler count 283 -> 284 | working-tree | Claude Sonnet 5 |
| 1.78.0b | 2026-09-16 | candidate | FR-244 (ADR-094 D6 option A, TASK-ZAI-109): one handler file, `POST /api/edge/model-residency` — the compute-owned edge worker's identity-free residency poll, returning one aggregate `shouldBeWarm` boolean derived from every server-enabled account's declared business hours, never an account id or a per-account schedule (ADR-061). Route handler count 282 -> 283 | working-tree | Claude Sonnet 5 |
| 1.77.0b | 2026-09-16 | candidate | FR-246 (ADR-093 evidence gap, TASK-ZAI-110): one handler file, `POST /api/crm/conversations/[id]/reply` — the staff reply writer, a Business owner replying from the Inbox composer, pushed through the LINE transport and recorded only on acceptance. Route handler count 281 -> 282 | working-tree | Claude Sonnet 5 |
| 1.76.0b | 2026-09-15 | candidate | FR-230 (ADR-091 D1, D2): one handler file, `POST /api/crm/retention-sweep` — the missing scheduled entry point for the nightly retention sweep, deployment-authenticated, same-UTC-day idempotency guard against a scheduler retry. Route handler count 280 -> 281 | working-tree | Claude Sonnet 5 |
| 1.75.0b | 2026-09-15 | candidate | FR-236 (ADR-090 D6, TASK-ZAI-099): one handler file, `PATCH /api/businesses/[id]/knowledge-candidates-toggle` — the only writer of `Business.knowledgeCandidatesEnabled`, gating LINE FAQ knowledge candidate drafting per Business (off by default). Same shape as the `capabilities` route (FR-169). Route handler count 279 -> 280 | working-tree | Claude Sonnet 5 |
| 1.74.0b | 2026-09-14 | candidate | FR-237 (ADR-090 D7): one handler file, `GET /api/knowledge/gap-report` — aggregates `EVIDENCE_SELECTED` trace events with `reason=NO_EVIDENCE` per Business, returning counts, product locators and last-seen times only, never the question text. Route handler count 276 -> 277 | working-tree | Claude Sonnet 5 |
| 1.73.0b | 2026-09-14 | candidate | FR-236 (ADR-090 D6): four handler files under `/api/knowledge/candidates` — list/draft, read/edit one, and the audited APPROVE/REJECT decision that admits an approved candidate through the existing ADR-072 admission service. Route handler count 273 -> 276 | working-tree | Claude Sonnet 5 |
| 1.67.0b | 2026-09-13 | candidate | FR-208 / FR-209 (ADR-084 catalogue intake): six handler files under `/api/inventory/catalog-intakes` — the list, preview, commit, one intake (GET + CANCEL), the Business-specific workbook template and the workbook upload preview. Route handler count 257 -> 263 | working-tree | Claude Opus 5 |
| 1.66.0b | 2026-09-13 | candidate | FR-201..FR-207 (ADR-083 SKU governance): five new handler files under `/api/inventory` — `products/resolve` (GET), `products/[id]/identifiers` and `products/[id]/unit-conversions` (GET/POST/PATCH), `catalog-hygiene` and `replenishment` (GET) — plus the nature / variant / lifecycle fields and refusals on the product collection and item and the `services` / `phaseOut` / `belowReorderPoint` counts on the stock summary. Route handler count 252 -> 257 | working-tree | Claude Fable 5.1 |
| 1.65.0b | 2026-09-12 | candidate | FR-193 (ADR-078 D1): added the Employment WRITE path, which had been declared and built as a service and then left unreachable — `POST /api/people/employment` and `PATCH /api/people/employment/[employmentId]` (`on_leave` / `reinstate` / `end`, the last requiring a reason). `employment-service.js` shipped all four operations in 1.63.0b-era work and no route imported it, so the People Directory could only show rows the ADR-078 backfill created — and on production that was none, because no `Membership.employeeRef` values existed to carry over. The page told the owner to add a record and offered no control that wrote one. Route handler count 250 -> 252 | working-tree | Claude Opus 5 |
| 1.64.0b | 2026-09-12 | candidate | FR-198 / FR-199 (ADR-080): added the access-review read surface that had no route — `GET /api/platform/access-history?businessId=\|tenantId=\|personId=` (the event stream for one scope, authority `ownsBusiness`/`ownsTenant`/self/operator, 404-shaped identically for unowned and nonexistent per SEC-001) and `GET /api/platform/businesses/[businessId]/grants` (current-state roster with provenance). Route handler count 248 -> 250 | working-tree | Claude Opus 5 |
| 1.63.0b | 2026-09-12 | candidate | FR-191 / FR-192 (ADR-077): added the grant-withdrawal surface that did not exist — `POST /api/platform/users/memberships/{id}/lifecycle` (suspend / reinstate / revoke) and `POST /api/platform/users/offboard`. Before this, `Membership.status` had no writer anywhere in the repository, so removing someone's access meant SQL against production (`.brain/rca/2026-09-12-a-grant-that-cannot-be-withdrawn.md`). Route handler count 246 -> 248 (242 before this pair of branches; FR-094/095/096 took it to 246 in 1.62.0b) | working-tree | Claude Opus 5 |
| 1.62.0b | 2026-09-12 | candidate | FR-094/FR-095/FR-096: added MFA TOTP and step-up session assurance endpoints — `POST /api/auth/mfa/totp/enroll`, `POST /api/auth/mfa/totp/verify`, `GET/DELETE /api/auth/mfa/factors`, and `POST /api/auth/step-up`. Route handler count 242 -> 246 | working-tree | Antigravity |
| 1.61.0b | 2026-09-12 | candidate | FR-097: added verified channel onboarding and identity binding endpoints — `POST /api/identity/link-tokens`, `POST /api/identity/link-tokens/redeem`, and `GET /api/identity/channel-identities`. Single-use time-bounded link tokens with fail-closed channel identity verification before agent tool execution. Route handler count 239 -> 242 | working-tree | Antigravity |
| 1.60.0b | 2026-09-12 | candidate | FR-190: added `GET /api/line-oa/accounts/[id]/transport-health` — silence and endpoint-agreement states for a serverEnabled LINE account, read-only. Route handler count 238 -> 239 | working-tree | CLAUDE |
| 1.57.0b | 2026-09-11 | candidate | Reconcile SCM, receipt reads and approved Billing/POS routes: 231 handlers | working-tree | RWANG |
| 1.56.0b | 2026-09-11 | candidate | FR-186/FR-183: registered the Business-scoped billing configuration, preview/issue/read document routes and POS catalogue/checkout routes; the current route-handler marker is 216. Preview remains non-persistent, issue persists an immutable THB snapshot with idempotency, and POS leaves payment PENDING until the existing verifier acts | working-tree | RWANG |
| 1.56.0b | 2026-09-11 | candidate | FR-165: scoped paginated receipt registry and persisted receipt detail; 210 → 212 handlers, existing posting contract retained | working-tree | RWANG |
| 1.55.0b | 2026-09-10 | candidate | FR-149: added `GET /api/line-oa/jobs/failures?businessId=` — the honest count of terminal FAILED conversation jobs behind the Studio's red failure card. Also corrected the webhook row (since PR #306 the 200 acknowledges evidence capture, not admission) and recorded the worker tick's new abandoned-admission sweep. Route handler count 209 → 210 | working-tree | Claude Opus 5 |
| 1.51.0b | 2026-09-07 | candidate | FR-110 (ADR-068): added the evidence pull tick `POST /api/pipelines/knowledge/evidence/pull` (operator; zuri-ai → MSP → GKS). Route handler count 198 → 199 | working-tree | Claude Fable 5.1 |
| 1.50.0b | 2026-09-07 | candidate | FR-110 (ADR-067): added the knowledge ingestion reporter surface — `GET /api/pipelines/knowledge/[executionRunId]` and `POST …/stages`, `…/gate`, `…/finish`, each accepting the run's Tenant's FR-102 data-plane key ahead of the session. Route handler count 194 → 198 (rebased onto main after the Commerce/Procurement families landed) | working-tree | Claude Fable 5.1 |
| 1.50.0b | 2026-09-07 | candidate | FR-169 (ADR-069): added `PATCH /api/businesses/[id]/capabilities` — the only writer of `Business.capabilitiesJson`, gating the Warehouse slot. Route handler count 199 → 200 | working-tree | Claude Sonnet 5 |
| 1.49.0b | 2026-09-07 | candidate | FR-164/FR-165 (ADR-066): added the Procurement family — `GET/POST /api/procurement/suppliers`, `GET/PATCH /api/procurement/suppliers/[id]`, `GET/POST /api/procurement/purchase-orders`, `GET/PATCH /api/procurement/purchase-orders/[id]`, `GET/POST /api/procurement/purchase-orders/[id]/receipts`. Route handler count 177 → 182 | working-tree | Claude Fable 5.1 |
| 1.48.0b | 2026-09-07 | candidate | FR-166/FR-163 (ADR-065): added the Commerce family — `GET/POST /api/commerce/orders`, `GET/PATCH /api/commerce/orders/[id]`, `GET/POST /api/commerce/orders/[id]/payments`, `GET/PATCH /api/commerce/payments/[id]`, `GET /api/commerce/revenue`. Route handler count 181 → 186 | working-tree | Claude Fable 5.1 |
| 1.47.0b | 2026-09-07 | candidate | Reconcile FR-161 CRM Sales Tasks and FR-162 Marketing Operations; the combined API inventory contains 184 route handlers and the generated OpenAPI document contains 252 operations | working-tree | RWANG |
| 1.46.0b | 2026-09-07 | candidate | FR-161 (ADR-064): added the CRM sales-task pair `GET/POST /api/crm/sales-tasks` and `GET/PATCH /api/crm/sales-tasks/[id]`. Route handler count 179 → 181 | working-tree | Claude Fable 5.1 |
| 1.45.0b | 2026-09-06 | candidate | Reconcile Warehouse and Marketing; 179 paths and 243 operations in the Server app | See git history | RWANG |
| 1.42.0b | 2026-09-06 | candidate | FR-133/FR-135: added Decommissioning & Disposal lifecycle endpoints (`GET/POST /api/assets/register/[id]/dispose`). Route handler count 153 → 154 | working-tree | Antigravity |
| 1.41.0b | 2026-09-06 | candidate | FR-133/FR-135/FR-136: added Straight-line Depreciation Schedule preview (`GET /api/assets/register/[id]/depreciation`) and Preventive Maintenance & Repair Ticketing (`GET/POST /api/assets/register/[id]/maintenance`) endpoints. Route handler count 151 → 153 | working-tree | Antigravity |
| 1.40.0b | 2026-09-06 | candidate | FR-133/FR-135: added Fast QR lookup (`GET /api/assets/lookup`) and Physical Verification / Stocktake observation (`POST /api/assets/register/[id]/verify`) endpoints. Route handler count 149 → 151 | working-tree | Antigravity |
| 1.39.0b | 2026-09-06 | candidate | FR-133/FR-135: added the three Asset Register endpoints (`GET/POST /api/assets/register` and `GET /api/assets/register/[id]`) for asset master listing, detail with history, and transactional promotion from READY_FOR_REGISTRATION. Route handler count 141 → 143 | working-tree | Antigravity |
| 1.36.0b | 2026-09-04 | candidate | `GET /api/audit` additionally returns an `entityTypes` facet — every entityType present in the log with its row count, counted across the whole table rather than the current filter. The audit console's entity filter is built from it; the hand-kept list it replaces offered 15 of the 57 entityTypes this codebase writes, and missed four of the seven types actually present in production. Additive: no request parameter changes and no existing response field moves. | working-tree | Claude Code |
| 1.38.0b | 2026-09-06 | candidate | FR-146 adds the LINE OA Studio account surface: `GET/POST /api/line-oa/accounts` and `GET/PATCH /api/line-oa/accounts/[id]` — connect an existing LINE_OA connection as an account, list/read with computed health, versioned actions as compare-and-swap; archive is an action, never a DELETE. Route handler count 129 → 131 | working-tree | Claude Fable 5.1 |
| 1.35.0b | 2026-09-04 | candidate | FR-144 adds the three edge device credential operations under `/api/platform/edge-devices/credentials`; FR-143 adds the four device-authenticated job operations under `/api/edge/extraction-jobs` and the review surface's `GET /api/assets/evidence/[id]/extraction-job`, and gives the existing extract route a provider choice (202 + job on the edge path). Route handler count 122 → 129 | working-tree | Claude Code |
| 1.34.0b | 2026-09-03 | candidate | FR-092 gains its production trigger: `POST /api/market/translations` (owner-only, body `{ businessId, limit? }`, one audit event per run). Closes D2-domain-market-intelligence-07 and D3-integration-knowledge-document-intake-05 — the translation seam had no caller outside tests. Acquisition adapters stay unwired pending a source-specific legal/ToS review (FR-092 feature note, "Decision 2026-09-02"); route handler count 118 → 119 | working-tree | Claude Code |
| 1.33.0b | 2026-09-02 | candidate | Gap-fix wave 2 integration: FR-038 `POST /api/platform/users/memberships` (an owner attaches an existing Person to an owned Business as MEMBER — the first surface that can create a Business-level Membership for somebody other than the caller); FR-106 `GET /api/platform/api-access-keys` (metadata-only listing under the mint/revoke authority); FR-061/062 domain grants are now enforced server-side on the crm, market and people families — a caller whose Membership lacks the domain receives `404 Business not found`, indistinguishable from an unknown Business. Handler-count marker reconciled to the route tree | — | Claude Code |
| 1.32.0b | 2026-09-02 | candidate | FR-022: added `POST /api/crm/customers/[customerId]/erasure`, the first production path to PDPA erasure (the function existed and nothing could call it — D2-domain-identity-09, D3-line-agent-crm-flow-03). The same change completes the erasure itself: `Message.body` and the matching `RawExternalRecord` payloads are now tombstoned inside the transaction, so the erased person's own words no longer survive the request (D3-line-agent-crm-flow-08). Route handler count 118 → 119 | working-tree | Claude Fable 5.1 |
| 1.31.0b | 2026-09-02 | candidate | Gap-fix wave 1 integration: FR-067 gains `GET /api/workspace-memberships?portfolioId=` (owner roster — one more operation on an existing path); the FR-092 observation reader and the FR-141 heartbeat rows landed under their own revisions in the same wave; the handler-count marker is unchanged by this row | — | Claude Code |
| 1.30.0b | 2026-09-02 | beta | Added nine FR-137..140 evidence/intake/import/export/LINE route contracts; handler count 108 → 117 | working-tree | RWANG |
| 1.29.0b | 2026-09-02 | candidate | Added the preview-only `POST /api/assets/intakes/validate` boundary for FR-133..136; route handler count 107 → 108. It resolves viewer/Business/domain authority before validating and explicitly performs no persistence or provider actions | working-tree | Codex |
| 1.27.0b | 2026-08-30 | candidate | FR-123 / ADR-052: added the four-route plugin authorization boundary — `GET /api/plugin/auth/authorize`, `POST /api/plugin/auth/token`, `GET /api/plugin/auth/capabilities`, `POST /api/plugin/auth/revoke`. `token` and `revoke` join login/logout/signup/reset-password in preflight's structural route-viewer exemption rather than its baseline, for the same reason: the only credential either one has is the one-time code or the opaque bearer it was handed, so requiring a browser viewer would be a second, wrong identity boundary rather than a check. `authorize` is deliberately not exempt — it is the one route in the family that must have a browser session, and it resolves one. Route handler count 103 → 107 | working-tree | Claude Opus 5 |
| 1.26.0b | 2026-08-29 | candidate | FR-120: added `POST /api/auth/signup` — the first public route that creates an identity rather than consuming one, which is also why it joins login, logout and reset-password in preflight's structural route-viewer exemption rather than its baseline: demanding a viewer from someone who does not yet have an account is a broken authentication boundary, not accepted debt; route handler count 102 → 103 | working-tree | Claude Opus 5 |
| 1.25.0b | 2026-08-27 | candidate | FR-108: added `POST /api/import/bundle/dry-run` and `POST /api/import/bundle/commit` (ExecutionPlanBundle orchestration above PlanEnvelope, ADR-049); both accept the FR-106 `apik_` key like the rest of the FR-019 surface; route handler count 100 → 102 | working-tree | Claude Fable 5 (subagent) |
| 1.24.0b | 2026-08-26 | candidate | FR-106: the FR-019 Enterprise API surface now accepts a Tenant-bound `apik_` bearer key ahead of the session seam; added `POST /api/platform/api-access-keys` (operator/Tenant-owner mint) and `DELETE /api/platform/api-access-keys/[id]` (revoke); route handler count 98 → 100 | working-tree | Claude Fable 5 |
| 1.23.0b | 2026-08-26 | candidate | FR-066/FR-067: added the seven onboarding and Workspace-collaboration handlers (`/api/onboarding/state\|profile\|workspaces`, `/api/workspace-invites` mint/accept/revoke, `/api/workspace-memberships` removal); route handler count 91 → 98 | working-tree | Claude Fable 5 (subagent) |
| 1.22.0b | 2026-08-26 | candidate | FR-104: added `POST /api/platform/users/password-resets` (owner/operator mint) and `POST /api/auth/reset-password` (public consume); route handler count 89 → 91 | working-tree | Claude Fable 5 |
| 1.21.0b | 2026-08-26 | candidate | FR-103 / SEC-005: added `POST /api/crm/customers/[customerId]/consent` (owner-gated PDPA consent attestation); route handler count 88 → 89 | working-tree | Claude Fable 5 |
| 1.20.0b | 2026-08-24 | candidate | FR-102: `POST /api/platform/sot/decisions` and `GET /api/platform/sot/decisions/export` now also accept a Tenant-bound FR-102 data-plane bearer key ahead of the session seam; route handler count remains 88 | working-tree | Claude Fable 5 |
| 1.18.0b | 2026-08-23 | candidate | Added the scoped PM MCP work read/status loop after PlanEnvelope commit; route handler count remains 84 | working-tree | ATHER |
| 1.19.0b | 2026-08-24 | candidate | FEAT-011 SoT Pipeline Console: four /api/platform/sot handlers (plan, decisions list+submit, decide, export); route handler count 84 → 88 | working-tree | Claude Fable 5 |
| 1.17.0b | 2026-08-22 | candidate | Replaced credential-free session login with `/api/auth/login` and `/api/auth/logout`, signed sessions, and updated the handler count to 84 | working-tree | ATHER |
| 1.16.0b | 2026-08-21 | candidate | Removed the retired `/api/session/demo` route from the current API inventory; handler count is 82 | working-tree | ATHER |
| 1.15.0b | 2026-08-21 | candidate | Added the Codex-mediated FR-071 `data_pipeline.*` MCP bridge contract; route handler count remains 80 | working-tree | ATHER |
| 1.14.0b | 2026-08-21 | candidate | Added the FR-071 full-pipeline tracking route contract and updated the handler count to 80 | working-tree | ATHER |
| 1.13.0b | 2026-08-21 | candidate | Wired the FR-071 Business-visible redacted staging monitor and added Business-based connection resolution | working-tree | ATHER |
| 1.12.0b | 2026-08-21 | candidate | Added the FR-071 SmartGift document intake staging receiver and updated the handler count to 76 | working-tree | ATHER |
| 1.11.0b | 2026-08-20 | candidate | Added the FR-091 CRM conversation reader (list + thread) and updated the handler count to 75 | working-tree | ATHER |
| 1.10.0b | 2026-08-18 | candidate | Added the protected PM MCP JSON-RPC route contract and exact current handler count | working-tree | ATHER |
| 1.9.0b | 2026-08-18 | candidate | Added the FR-078 duplicate review queue API inventory and updated the route handler count to 66 | working-tree | ATHER |
| 1.8.0b | 2026-08-18 | candidate | Promote the Project Inventory endpoint from working-tree evidence to implemented local MVP after scoped publication | working-tree | ATHER |
| 1.7.0b | 2026-08-18 | candidate | Added contract completeness standard, current/deferred integration split, 63-handler evidence marker and release-boundary rules | working-tree | ATHER |
| 1.6.0b | 2026-08-18 | draft | Added Phase 1 integration metadata and Project Inventory route inventory | c519d0b | ATHER |


## Server LINE and optional compute (ADR-061)

| Method | Path | Authority and behavior |
|---|---|---|
| POST | `/api/line-oa/accounts/[id]/webhook` | Native LINE HMAC over raw bytes plus exact destination; scoped evidence capture is what the 200 acknowledges (PR #306), and atomic CRM/job admission runs after it, in-process and reconcilable; non-2xx redelivery, unique event/inbound keys. 1 MiB, 1000 events maximum. |
| POST | `/api/line-oa/worker` | Deployment bearer token, minimum 32 characters; bounded execution/send/reconciliation tick. Also sweeps at most 5 LINE evidence rows left `ADMITTING` for over 60 s and re-admits them from the stored payload, reporting `reconciled: { scanned, admitted, skipped, failed }` beside the tick result; a reconciler failure is reported, never raised. No browser or device authority. |
| GET | `/api/line-oa/accounts/[id]/jobs` | Studio Business visibility; latest 100 status DTOs, no message text/recipient/token. |
| GET | `/api/line-oa/accounts/[id]/transport-health` | Studio Business visibility; FR-190 reachability of a serverEnabled account: inbound silence state and whether the endpoint LINE has configured is still this deployment own route. States, timestamps and durations only — no channel credential, and never the other endpoint URL. Paused, draft and archived accounts answer `monitored:false` with the reason. |
| GET | `/api/line-oa/jobs/failures?businessId=` | Studio Business visibility (same 404 for unknown, invisible or ungranted); read model only, never a retry or acknowledgement. `{ businessId, total, byErrorCode[], failures[] }` — the honest unwindowed count of `FAILED` conversation jobs for the Business, a per-`errorCode` breakdown (a null code is reported as `null`, never relabelled) and the 20 most recently updated rows in the same DTO shape as the per-account list. `400 LINE_OA_BUSINESS_REQUIRED`. |
| POST | `/api/line-oa/jobs/[id]/acknowledge-unknown` | Studio publisher; `{version,acknowledgePossibleDelivery:true}` terminal audited closure without resend or delivery claim. |
| GET | `/api/line-oa/jobs/[id]/trace` | Business owner plus Studio visibility; exact persisted execution evidence and read-only playback. Derives Tenant/Business from the job; no model, tool or transport calls. Missing or erased evidence returns `REPLAY_INCOMPLETE`. |
| POST | `/api/edge/conversation-jobs/*` | **withdrawn (FR-265, ADR-100 D2)** claim, context, tools, complete and fail. ADR-110 later retired the remaining Edge extraction and pairing paths; no Edge Device executor remains in the current product. |
| POST | `/api/line-oa/connections` | Business owner. Body `{businessId,name,destination,secretRef:"deployment-secret:…"}` registers connection metadata for a mounted secret (FR-149). Body `{businessId,name,channelId,channelSecret,channelAccessToken?}` connects write-only (FR-223, FR-224, FR-226, ADR-089): ACTIVE TOTP factor and live AAL2 step-up (403 `MFA_FACTOR_REQUIRED` with `details[0].enrolmentPath`, 403 `ASSURANCE_LEVEL_INSUFFICIENT`), rate limit (429 `CREDENTIAL_RATE_LIMITED` + `retryAfterSeconds` and `Retry-After`), writable store required (503 `CHANNEL_SECRET_STORE_UNAVAILABLE`), live LINE validation (422 `LINE_CREDENTIALS_REJECTED` for a wrong Channel ID or secret alike, 422 `LINE_TOKEN_REJECTED`, 503 `LINE_UNAVAILABLE`), claim (409 `LINE_CHANNEL_ALREADY_CONNECTED` / `LINE_CHANNEL_CLAIMED_ELSEWHERE`, Thai sentence in `details`), then vault write (500 `CREDENTIAL_ORPHAN_PURGED` after compensation). Response `{connection,credential:{status,version,secretStore,displayHint,lastValidatedAt,expiresAt},bot,claim}` — never material. The viewer is resolved before the body is read (401/503 without consuming it); the body is read through a bounded reader that counts actual bytes and stops at 16 KiB, so a chunked or understated `Content-Length` body cannot be buffered past the cap (413 `CREDENTIAL_INPUT_TOO_LARGE`, also on an oversized `Content-Length`), generic 400 `CREDENTIAL_INPUT_INVALID`, `Cache-Control: no-store`. |
| POST | `/api/line-oa/connections/[id]/credential` | Business owner; FR-223/FR-224 rotation `{channelId,channelSecret,channelAccessToken?}` with the same gate, limit and validation; 422 `LINE_CHANNEL_MISMATCH` when the pair belongs to another bot; 409 `LINE_CONNECTION_NOT_ACTIVE`. The previous version resolves until the new one validates; no epoch bump. Response `{credential,bot}`; `no-store`. |
| POST | `/api/line-oa/connections/[id]/credential/revoke` | Business owner; FR-223/FR-224 `{reason,confirmation:"REVOKE"}` with the gate and limit; fences the LINE OA account (server ownership off, epoch +1, queued jobs cancelled) before every version's material is purged. Response `{credential:{status,version}}`; `no-store`. |
| POST | `/api/line-oa/connections/[id]/credential/validate` | Business owner; FR-223/FR-224 empty body with the gate and limit (a rejected validation counts twice); re-proves the stored credential with LINE bot information and records `lastValidatedAt`/`lastValidationCode`; 409 `CREDENTIAL_REENTRY_REQUIRED` when it no longer resolves, 422 `LINE_CHANNEL_MISMATCH`. Response `{credential,bot}`; `no-store`. |
| GET | `/api/integration/model-providers?businessId=` | Business owner (FR-266, ADR-100 D4); no write gate a read of whether a key exists must not itself require a step-up. Response `{modelCredential:{connectionId,provider,model,status,secretStore,lastValidatedAt,lastValidationCode,version} or null, providers, suggestedModels}`; never material, and no `displayHint` field at all because a model key has no non-secret identifier (SDD-101). `lastValidationCode` is the outcome of the last check (`MODEL_KEY_VALIDATED:<PROVIDER>`, `MODEL_KEY_REJECTED`, `MODEL_NOT_FOUND`): a refused re-validation still stamps `lastValidatedAt`, so a reader of the time alone would show a key that just failed as ready. `providers` includes `prp` (FR-267, the operator's Private Runtime Platform) only when the server has `ZURI_PRIVATE_RUNTIME_BASE_URL` configured, and lists it first; its suggested model comes from `ZURI_PRIVATE_RUNTIME_MODEL` when set. `no-store`. |
| POST | `/api/integration/model-providers` | Business owner; FR-223/FR-224 gate and limit; `{businessId,provider,model,apiKey}`, both trimmed (a pasted key routinely carries a trailing newline); the key *and the model* are proved live together by reading that one model from the provider — no tokens spent — before anything is stored (422 `MODEL_KEY_REJECTED` for the key, 422 `MODEL_NOT_FOUND` when the key works but this model is not available to it, 400 `MODEL_ID_INVALID`, 503 `MODEL_PROVIDER_UNAVAILABLE`, 400 `MODEL_PROVIDER_UNSUPPORTED`), then written through the SecretStorePort as `MODEL_PROVIDER_KEY`. For `provider: "prp"` (FR-267) the address is the server's configured `ZURI_PRIVATE_RUNTIME_BASE_URL`, never a request field, and the proof is PRP's `GET /v1/models` granted-alias list — the chosen alias must be in it; 503 `PRIVATE_RUNTIME_NOT_CONFIGURED` when the server has no runtime configured. Entering a first key and rotating are the same call; a key for a different vendor replaces the connection's provider rather than creating a second one. Response `{connectionId,provider,providerChanged,credential}`; `no-store`. |
| POST | `/api/integration/model-providers/[id]/revoke` | Business owner; `{reason,confirmation:"REVOKE"}` with the gate and limit; purges every version. It does **not** fence the LINE OA account the next answer fails closed when the key will not resolve (SDD-106), and pausing the account as well would be this route deciding availability for the owner. Response `{credential:{status,version}}`; `no-store`. |
| POST | `/api/integration/model-providers/[id]/validate` | Business owner; empty body with the gate and limit; re-proves the stored key *and the stored model* with the provider and records `lastValidatedAt`/`lastValidationCode` including on rejection, so the readiness journey stops reporting an older success — this is how an owner learns a provider has since retired their model, before a customer does. 409 `CREDENTIAL_REENTRY_REQUIRED` when it no longer resolves, 422 `MODEL_KEY_REJECTED`, 422 `MODEL_NOT_FOUND`. Unavailability is not recorded, so a provider's bad minute cannot demote a working key. Response `{credential,provider}`; `no-store`. |
| GET | `/api/integration/local-ollama/models` | FR-079/FR-080, ADR-100 D9: authenticated Business owner plus Studio visibility, default-off private main-dev profile. Server derives the unique allowlisted Tenant/Business/connected SERVER OA and checks actual Prisma database identity. Returns `{businessId,accountId,accountName,models,selectedModelId}` with installed model IDs only; no endpoint or secret. Refuses Business model credentials, memory/corpus/shadow-enabled accounts, and ambiguous scope. `401` unauthenticated; `404` disabled/ineligible; `409` credential/primary conflict; `503` Ollama unavailable; `no-store`. |
| POST | `/api/integration/local-ollama/selection` | Same trusted owner/profile scope; strict `{modelId}` only, streamed body limit 16 KiB. Re-lists installed IDs, stores only model metadata, and promotes through the existing primary CAS/uniqueness gate. Creates no credential or secret reference. Returns `{businessId,accountId,modelId,selected:true}`. `400` invalid/uninstalled model; `401` unauthenticated; `404` disabled/ineligible; `409` concurrent selection, credential or provider conflict; `413` oversized body; `503` discovery unavailable; `no-store`. TEST ONLY fixture grounding and production exclusions remain governed by FR-079. |

Execution contract: `contracts/line-conversation-execution.schema.json` — **withdrawn for new work by FR-265 / ADR-100 D2**; the file stays because a deployed daemon still speaks it until upgraded and ADR-061 cites it. Job errors are redacted; Edge validation 400, missing credentials 401, unavailable/disabled 503, invisible job 404, stale lease/version 409. Transport ownership and execution policy changes increment account epoch and cancel waiting jobs; SENDING or unacknowledged UNKNOWN blocks handoff.


## Marketing Strategy and PM handoff (FR-159, FR-158)

| Method | Path | Authority and behavior |
|---|---|---|
| GET / POST | `/api/growth/plans` | Business growth visibility for list; same-Business OWNER creates a strict Strategy draft. |
| GET / PATCH | `/api/growth/plans/[id]` | Business-scoped detail/history; OWNER revision, independent review, decision or archive with expectedVersion. |
| POST | `/api/growth/plans/[id]/handoff` | OWNER previews or commits to an authorized same-Business Workspace; exact live approval, preview hash and transactional PM receipt. |

[Request/response and acceptance contract](../domains/marketing/features/FR-159-strategy-plans.md). Scope refusals are 404, stale versions or approval conflicts 409, validation 400. No provider request occurs. Version diff 1.41.0b → 1.42.0b adds this approved Marketing slice; runtime verification is recorded in the tracking plan.


## Marketing Campaign initiatives (FR-160)

| Method | Route | Contract |
|---|---|---|
| GET / POST | `/api/growth/campaigns` | Growth-visible scoped list; Business owner atomically creates initiative and immutable Strategy brief. |
| GET / PATCH | `/api/growth/campaigns/[id]` | Scoped detail with PM execution projection; audited versioned revise, explicit receipt binding, close and cancel. |

[Request/response contract](../domains/marketing/features/FR-160-campaign-initiatives.md).
No raw Project ID is accepted as proof of a handoff. Hidden identities return 404,
stale writes or invalid associations 409, input validation 400. Results without an
approved source remain unavailable. Campaign addition: two paths, four operations.

## Marketing Content and Creative (FR-157)

| Method | Route | Contract |
|---|---|---|
| GET / POST | `/api/growth/content` | Scoped bounded collection; owner creates immutable creative intent with validated Files/PM references. |
| GET / PATCH | `/api/growth/content/briefs/[id]` | Current/history DTO; audited CAS revise, independent review, exact expiring decision or archive. |
| GET | `/api/growth/content/assets/[id]` | Immutable ContentVersion identity, source/rights/review and current usability; never a FileAsset primary-key alias. |
| GET | `/api/growth/content/references` | Sanitized bounded owner-authorized Files, Projects and selected Project WorkItems. |

## Marketing Operations coordination (FR-162)

| Method | Path | Contract |
|---|---|---|
| GET / POST | `/api/growth/operations` | One Business-scoped aggregate for Intake, PM Calendar, Marketing Approvals and validated Handoffs; POST creates an audited Intake request only. |
| GET / PATCH | `/api/growth/operations/intake/[intakeId]` | Exact Business-scoped Intake detail; PATCH updates or archives through expected-version CAS and one AuditEvent. |
| GET | `/api/growth/operations/handoffs/[handoffId]` | Read-only validated owner receipt and PM roadmap projection; invalid or unavailable source remains explicit. |

[Operations contract](../domains/marketing/features/FR-162-operations-coordination.md). The aggregate is bounded and source-aware; it does not create PM tasks, CRM conversations, Commerce stock or provider actions.

## Marketing Insights reads (FR-275)

Signed-in GET reads for the `/growth/insights` page. Every request re-authorizes each server-owned
asset binding (Business visibility plus the `growth` domain); the Business never comes from the
client. Reads go through the Insights query service only and never call a provider. **No reporting
source exists in this release** (persistence is deferred to I2), so each route answers `503`
`{error, code: "INSIGHTS_NOT_CONFIGURED"}` after authentication. Typed refusals keep their code:
`400 INVALID_QUERY`, `404 SCOPE_NOT_FOUND` (one shape for an unknown brand, a brand the viewer may
not read and an asset outside the brand), `409 SNAPSHOT_EXPIRED`, `503 SOURCE_UNAVAILABLE`.
Query: `brand`, optional `asset`, `from`/`to` (Asia/Bangkok dates, inclusive), `snapshot`, and
`type` on content.

| Method | Path | Contract |
|---|---|---|
| GET | `/api/insights/brands` | `{data: brandSlug[]}` — brands the viewer may open; a denied brand is absent. |
| GET | `/api/insights/summary` | `{data, meta}` — one item per metric: total, previous total, change and series; unknown values are `null` with a reason, never 0. |
| GET | `/api/insights/metric/[metricKey]` | `{data, meta}` — one metric's daily organic/paid series for the window. |
| GET | `/api/insights/metric/[metricKey]/export` | The same series as `text/csv` attachment from the same snapshot as the chart; `cache-control: no-store`. |
| GET | `/api/insights/content` | `{data, meta}` — content summary, top content and format breakdown. |

## Marketing broadcast planning and read projections (FR-185)

| Method | Path | Contract |
|---|---|---|
| GET / POST | `/api/growth/broadcast-intents` | Business-scoped list or OWNER create of a strict LINE planning intent. The persisted identity carries immutable content/account/consent references and an unavailable audience reference; it never stores private CRM text and never dispatches. Create is idempotent on the original request identity. |
| GET / PATCH | `/api/growth/broadcast-intents/[id]` | Scoped current/history read; OWNER revise or archive with expected-version CAS. Revisions are append-only and source references are rechecked on read; stale or unavailable owner evidence stays visible. |
| GET | `/api/growth/paid-media` | Read-only owner projection over Marketing, Integration and Commerce DTOs. Paid provider metrics are `UNAVAILABLE` with null values; verified Commerce revenue remains separately sourced and no CRM audience reader or provider call is made. |
| POST | `/api/growth/ask-marketing` | Deterministic, read-only question classifier for the approved overview, ROAS and fatigue questions. Unsupported questions and unavailable paid metrics return explicit unavailable states; no LLM, provider, CRM audience or send action is invoked. |

[Broadcast planning and projection contract](../domains/marketing/features/FR-185-broadcast-planning-intent.md). Hidden Business scope is 404, invalid input is 400, stale writes are 409, and owner read failures remain UNKNOWN. The LINE dispatch boundary and CRM audience resolution remain unavailable by contract.

## Executive LINE OA sales dashboard (FR-278)

| Method | Path | Contract |
|---|---|---|
| GET | `/api/growth/line-sales` | Business-scoped, read-only executive projection. Commerce supplies verified net revenue, refunds, pending payments and order counts for the selected Bangkok week; CRM supplies aggregate SalesTask health as a live snapshot. Source state and reason are returned separately. Ads spend/impressions/clicks/attribution, Lead readiness/permission-to-call and call outcomes remain `UNAVAILABLE` with null metrics. No customer or conversation payload is returned and no `CHAT` origin is treated as ad attribution. |

Marketing visibility is checked before owner reads; Commerce and CRM retain their own visibility checks. The API does not write records, call an ad/LINE provider or create historical task snapshots. Source failures remain `UNKNOWN` or `UNAVAILABLE`, never zero-valued success.

Version diff 1.57.0b → 1.58.0b: add the four FR-185 route families and reconcile the current route-handler marker to 235; planning and projections remain local, read-only where stated, and provider activation is not claimed.

[Contract](../domains/marketing/features/FR-157-content-creative.md). Hidden scope 404,
stale/archived/changed evidence 409, validation 400. No binary locator, provider
request or PM mutation is exposed by Content. Four paths, six operations.

Version diff 1.43.0b → 1.44.0b: four Content route handlers, six operations; local validation is recorded in the [Content phase report](../roadmap/marketing/PHASE-CONTENT-2026-09-06.md).

Version diff 1.45.0b → 1.46.0b: add the three Marketing Operations route families and update the handler count to 182; Intake writes remain Marketing-owned and Calendar/Handoffs remain owner projections.

## FR-173 — Shared knowledge admission and corpus serving (ADR-072)

Five paths / six operations share the [admission contract](../plans/KNOWLEDGE-ADMISSION-CONTRACT.md). A public runId identifies the admission job; executionRunId separately identifies its actual 17-stage execution. Scope, policy and runtime credentials are never caller-selected.

| Method | Path | Contract |
|---|---|---|
| POST | `/api/knowledge/ingestions` | `{businessId,projectId?,idempotencyKey,source}`; TEXT contains sourceKey/version/content and optional title; FILE names an existing readable text/Markdown fileAssetId. Returns durable QUEUED identity, never synthetic stage success. |
| GET | `/api/knowledge/ingestions` | Business/optional Project list with limit; job/source/publication metadata, no raw content. |
| GET | `/api/knowledge/ingestions/[runId]` | Authorized admission state and separate executionRunId when attached. |
| POST | `/api/knowledge/ingestions/[runId]/replay` | Current same-Business session OWNER only; Enterprise API grants are refused. Strict body `{idempotencyKey}` (trimmed, 1–200 characters). Only the current terminal Stage 16 `BENCHMARK_NO_APPLICABLE_QUERIES` attempt is eligible. Current source revision, corpus, lease and immutable file bytes are revalidated. CAS attaches one immutable FR-071 FULL_RUN child and audits its parent; source version/content/hash and failed parent evidence stay unchanged. Repeated keys return the same current child; competing retries conflict without an orphan child. Returns admission/child IDs, status, revision, sourceVersion, contentHash, attempts, failureCode and unchanged; no raw content. Errors: 400 validation, 401 session, 403 ungoverned Project scope, 404 missing admission/OWNER authority, 409 stale/ineligible/conflicting request, 503 unavailable runtime, 500 unexpected failure. Normal Stage 16/17 and receipt/manifest gates still determine publication. |
| POST | `/api/knowledge/queries` | `{businessId,projectId?,query,topK?}`; pins one corpus manifest, queries explicit native snapshots through MSP, checks lineage and current access, returns ranked results and citationId. |
| GET | `/api/knowledge/citations/[citationId]` | Resolves a historical source/version/chunk only while current corpus/source/file/project access permits it. |
| DELETE | `/api/knowledge/sources/[sourceId]` | `{expectedVersion}`; corpus writer atomically withdraws membership, retaining immutable history. This does not modify the FileAsset, and remains available to clean up membership after a file is deleted. |
| GET | `/api/knowledge/candidates` | `?businessId&status?`; lists `KnowledgeCandidate` rows for a Business, domain-visible (`knowledge`) read only. |
| POST | `/api/knowledge/candidates` | `{businessId,conversationId,messageIds?,question,answer,idempotencyKey?}`; drafts one candidate from a consent-GRANTED Conversation (crm read projection); OWNER/LINE_OA_PUBLISHER only; Zero-PII checked; idempotent on (businessId, idempotencyKey). |
| GET | `/api/knowledge/candidates/[id]` | Reads one candidate, domain-visible (`knowledge`) read only. |
| PATCH | `/api/knowledge/candidates/[id]` | `{question?,answer?,version}`; edits a PENDING_REVIEW draft; OWNER/LINE_OA_PUBLISHER only; Zero-PII re-checked; optimistic concurrency on `version`. |
| POST | `/api/knowledge/candidates/[id]/decision` | `{decision:APPROVE\|REJECT,version,reason?}`; audited. APPROVE admits one immutable `LINE_FAQ_CANDIDATE` TEXT source through the existing ADR-072 admission service; REJECT never calls it. OWNER/LINE_OA_PUBLISHER only (FR-236, ADR-090 D6). |
| GET | `/api/knowledge/gap-report` | `?businessId?`; omit to aggregate every Business the viewer sees under the `knowledge` domain. Reads `EVIDENCE_SELECTED` trace events with `reason=NO_EVIDENCE` and returns counts, product locators (where the traced query names one) and last-seen times only — never the question text (FR-237, ADR-090 D7). |

Validation: 400 invalid body, 401 no session/key, 404 inaccessible target, 409 version/hash/CAS conflict, 413 over 1 MiB, 415 unsupported file type, 422 invalid UTF-8/empty content, 503 unconfigured runtime. Machine grants are explicit per action; MCP continues using its existing session resolver. Isolated acceptance is not production activation.

### Version diff 1.52.0b → 1.53.0b

Added FR-173's five paths/six operations and explicit API grant boundary; handler count 201 → 206. Registered the same paths in the OpenAPI source inventory; its route-enumeration test remains the drift gate.

### Version diff 1.53.0b → 1.54.0b

Integrate FR-144 Desktop browser/QR pairing with the current Server contracts: three POST paths increase the route handler inventory from 206 to 209. Existing trace, capability and knowledge admission routes remain in the combined inventory.

Version diff 1.58.0b → 1.59.0b: add the three approved FR-184 handlers and reconcile the enumerated handler count to 238.

Version diff 1.65.0b → 1.66.0b (2026-09-13): add the nine FR-203 / FR-204 / FR-206 / FR-207 handlers under `/api/inventory` (resolve, identifiers, unit conversions, catalog-hygiene, replenishment), the FR-201 / FR-202 / FR-205 fields and refusals on the product collection and item, and the `services` / `phaseOut` / `belowReorderPoint` counts on the stock summary (ADR-083).

Version diff 1.67.0b → 1.68.0b (2026-09-13): add `POST /api/platform/programme-usage-reports` (FR-218, ADR-086 D5) — agent usage reports under a deployment bearer; handler count 263 → 264.

Version diff 1.68.0b → 1.69.0b (2026-09-14): add the six FR-220 harness pairing, device and whoami handlers and the FR-221 attribution contract on the usage report endpoint (ADR-087); handler count 264 → 270.

Version diff 1.69.0b → 1.70.0b (2026-09-14): no route added or changed; record that the MFA factor secret is sealed at rest (SEC-029, ADR-088) and the two 503 refusals that follow from a missing key or an unopenable factor. Handler count unchanged.

Version diff 1.70.0b → 1.71.0b (2026-09-14): FR-239 optional `detail` object on `POST /api/platform/programme-usage-reports` (ADR-086 D7); no new handler.

Version diff 1.71.0b → 1.72.0b (2026-09-14): ADR-089 Phase 1 (branch `feat/integration-secret-store-vault`, not merged) — the write-only Channel ID and secret body on `POST /api/line-oa/connections` and three new handlers under `/api/line-oa/connections/[id]/credential` (rotate, revoke, validate), all behind the FR-224 step-up gate and rate limit; 429 responses now carry `retryAfterSeconds` and `Retry-After`. Handler count 270 → 273.

Version diff 1.78.0b → 1.79.0b (2026-09-21): FR-265/FR-266 under ADR-100 — withdraw the five `/api/edge/conversation-jobs/*` operations and `POST /api/edge/model-residency`, and add the three Business-owner model provider credential handlers under `/api/integration/model-providers`. Handler count 328 → 325 (six removed, three added). Registered the same paths in the OpenAPI source inventory; its route-enumeration test remains the drift gate.

Version diff 1.79.0b → 1.80.0b (2026-09-21): FR-266 under ADR-100 D4 — the model provider handlers now prove the key *and the model* in one call by reading that model from the provider, adding 422 `MODEL_NOT_FOUND` (key works, model not available to it) and 400 `MODEL_ID_INVALID`; the key is trimmed before its pattern check; the status read gains `lastValidationCode`, and the rows now also state `model` in the POST body and `model`/`suggestedModels` in the GET response, which the 1.79.0b rows omitted. No handler added or removed; count stays 325.

Version diff 1.80.0b → 1.81.0b (2026-09-21): FR-267 under ADR-100 D7 — provider `prp`, the operator's Private Runtime Platform, on the same three model-provider handlers. Its address is server configuration (`ZURI_PRIVATE_RUNTIME_BASE_URL`), never a request field; it is proved against PRP's granted-alias list; the status read offers it only where configured; 503 `PRIVATE_RUNTIME_NOT_CONFIGURED`. No handler added or removed; count stays 325.


### Customer LINE product facts (FR-291)

| Method | Path | Contract |
|---|---|---|
| GET, POST | `/api/internal/conversation-runtime/v2/[operation]` | Service bearer and bounded v2 envelope. GET health; POST fixed Core operations including deterministic PRODUCT_FACTS preparation. No private fact binding or disclosure grant on the wire. Strict v1 remains separately supported. |
| POST | `/api/inventory/line-stock-disclosure` | Session-authenticated Business OWNER controls default-OFF account/Product policy with expectedVersion CAS, enabled and reason. Scope and actor are resolved server-side; audited mutation. A grant never permits exact count or fulfillment disclosure. |

The [approved contract](../change-requests/integration/line-agent-stock-price-facts-20261023.md)
owns stock-versus-price authority, exact published-price proof and final release.

Version diff 1.136.0b to 1.137.0b (2026-12-26; author Claude): add the restaurant booking, walk-in queue and queue display routes (FR-308, FR-309, FR-310). No schema change. The route handler count moves to 408.
