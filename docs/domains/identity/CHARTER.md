---
domain: identity
module: src/modules/identity
owns_routes:
  - src/app/(entry)/**
  - src/app/login/**
  - src/app/access-denied/**
  - src/app/signup/**
  - src/app/reset-password/**
  - src/app/api/auth/**
  - src/app/api/entry/**
  - src/app/api/onboarding/**
  - src/app/api/workspace-invites/**
  - src/app/api/access-invites/**
  - src/app/api/workspace-memberships/**
  - src/app/api/plugin/auth/**
  - src/app/api/platform/edge-devices/**
  - src/app/harness/**
  - src/app/api/platform/harness-pairing/**
  - src/app/api/platform/harness-devices/**
owns_models:
  - Person
  - ExternalIdentity
  - IdentityLinkToken
  - ExternalRef
  - Membership
  - RoleBinding
  - PersonCredential
  - PasswordResetToken
  - Session
  - ChannelIdentity
  - SotDataPlaneKey
  - WorkspaceMembership
  - AccessInvite
  - ApiAccessKey
  - PlatformGrant
  - PluginInstallation
  - PluginAuthorizationCode
  - PluginSession
  - EdgeDeviceCredential
  - HarnessCredential
  - MfaFactor
  - RateLimitBucket
  - PasskeyCredential
  - StaffPosPin
  - ClockDevice
  - StaffPinActivation
  - CounterLockSetting
  - DisplayDevice
---

# Domain charter — identity

> For LLM readers: [llms.txt](../../../llms.txt) is the repository index, and
> The optional one-file corpus can be built locally with `npm run docs:llms`;
> its `llms-full.txt` output is generated and not committed.

Who a principal is and what they may see: external identity resolution
(lineUserId → Person), link tokens, principal classification
(CUSTOMER / MEMBER / OWNER), persisted session lifecycle, channel onboarding,
the shared policy-enforcement point, the viewer gate, and PDPA erasure.

## Boundaries

- The generic `/access-denied` handler owns the final HTTP403/noindex/no-store
  response and links to Login/change account and home. It reveals no account or
  protected data and grants no authority. Platform Control selects this outcome
  only after its existing trusted viewer predicate refuses an authenticated
  account; absence of a session still follows the Login boundary.
- External ids are never primary keys — internal UUID + human `code` +
  ExternalRef mapping (BR-002). This domain owns that mapping discipline for
  everyone.
- Erasure (FR-022) revokes identities and redacts the global Person; it is the
  only flow allowed to do so.
- Does not run agent turns and does not ingest messages — it answers "who is
  this and what are they allowed to see", nothing else.

## Public contract

- Venue clock (FR-316, [ADR-132](../../decisions/ADR-132-SHIFTS-DOMAIN-AND-CLOCK-ONLY-STAFF-PIN.md)): `clock-device-service.js` (enrolled tablet token, no Session) and `clock-pin-service.js` (activation code, clock-only PIN, attempt limits, deletion). `shifts` calls `verifyClockPin`; `people` calls `dropClockPins`; `business` calls `revokeClockDevicesOfBusiness`. `identity` still reads no `Employment` (ADR-078 D1): callers pass a `staff` port (`shifts/application/clock-staff.js`) that says who is active, and without it no clock-only PIN can be set or used.
- POS screen lock (FR-301, SDD-115, [ADR-127](../../decisions/ADR-127-POS-SCREEN-LOCK-AND-STAFF-PIN.md)): `/api/auth/pos-lock/**`, `counter-lock.js`, `pos-lock-service.js`, `staff-pin.js` and `pin-viewer.js`. The session port answers `LOCKED` or `PIN_RESTRICTED`; a route opts in with `allowPinSession`. Code that reads `Session` itself must use `isUnrestrictedSession`. Commerce calls `resolvePosRequest`, `armCounterSession` and `settleCounterAfterSale`.

For the session contract, write-protection coverage, rate limits and the
application/database isolation boundary, see [Identity System Diagram, sections
5–9](SYSTEM-DIAGRAM.md#5-human-sign-in-flows).

- `same-origin-write.js` and `src/middleware.js` are the one browser-origin gate in front of every API write route (`POST`/`PUT`/`PATCH`/`DELETE` under `/api/**`): it refuses a cross-site or `null` `Origin` with 403 `CSRF_INVALID` before any route code runs and authenticates nothing. A new write route inherits it; `tests/unit/identity/write-route-coverage.test.js` enumerates the route tree and fails on a write route outside `/api`, an unrefused cross-site `Origin`, or an allowlist entry without a bearer/signature reason (the allowlist is empty). The session-bound API-write CSRF token (`api-write-csrf.js`) stays as the stricter second check where a route names it. Details: [SYSTEM-DIAGRAM.md §7](SYSTEM-DIAGRAM.md#7-protection-of-cookie-authenticated-writes).
- `request-body-limit.js`, called from `src/middleware.js` after the Origin check and before the API rate limiter, is the one request-body ceiling for every API write (FR-252, FR-224, ADR-097): from headers alone (the body is never read) it answers 413 `REQUEST_BODY_TOO_LARGE` over 1 MiB (override `ZURI_API_MAX_BODY_BYTES`, 64 KiB–16 MiB, invalid falls back to 1 MiB), 400 `REQUEST_BODY_LENGTH_INVALID` for a malformed or ambiguous `Content-Length`, and 411 `REQUEST_BODY_LENGTH_REQUIRED` for a chunked body on a route that does not stream and stop at its own limit. Upload, backup, webhook and recovery routes carry an ordered per-route cap at least as large as the limit the route enforces itself; a refused write spends no API budget. `tests/unit/identity/request-body-limit.test.js` reads each route-side limit from source and fails when a cap drifts below it.
- `resolveLineIdentity` — the one resolver; no other site may resolve a
  lineUserId on its own (see the identity impact scan, archived).
- `classifyPrincipal`, the viewer gate, `erasePrincipal`.
- `eraseCustomerPrincipal` (FR-022) is erasure's one production trigger, behind
  `POST /api/crm/customers/[customerId]/erasure`. It adds no authority of its own:
  it reuses the FR-103 consent writer's shape — per-Business OWNER over a Business
  in the Customer's tenant (BR-001), or the installation operator — refuses with
  404 in every case so an irreversible action cannot double as an existence
  oracle (FR-072), and requires a typed `confirmation: 'ERASE'` checked before any
  lookup. Inside `erasePrincipal`'s transaction it reaches `Message.body` and the
  matching `RawExternalRecord` payloads only through the crm and integration
  contract exports, never by writing those models directly.
- `assertDomainVisible(viewer, businessId, domainKey)` (FR-061/062) is the one
  server-side answer to "may this principal use this domain in this Business";
  the crm, market and people read models apply it and refuse 404-shaped.
- `resolveAuthorizationContext` and `authorizeScope` — the server-owned policy
  decision used before protected Web/API, agent and tool work. Client, prompt,
  model and tool scope values cannot widen this context.
- `Session` is live request authority; a signed cookie without an active,
  unexpired Session row is not authenticated in the persisted runtime.
  [ADR-124](../../decisions/ADR-124-SESSION-IDLE-TIMEOUT-AND-LOGOUT-ALL.md) (owner decision
  2026-11-25) adds an idle timeout read from `Session.lastSeenAt` (12 hours; 72 hours for
  remember-me), a 60-second `lastSeenAt` write throttle and `POST /api/auth/logout-all`; the
  seven-day ceiling and 900-second step-up are unchanged; logout-all and idle revocations write an
  in-transaction `AuditEvent`, and the profile page offers logout-all. Next review: 2026-12-12.
- `resolveSotDataPlaneViewer` (FR-102) is a second, narrower request identity: a `SotDataPlaneKey` bearer token scoped to one Tenant, used only by the two FR-100 SoT decision submit/export routes for the external data plane. It never produces an `isOperator` or Person-shaped viewer and is checked ahead of, not instead of, the session seam.
- **Retired Edge device credential contract (FR-144, ADR-041 D3; ADR-110).** The
  former `resolveEdgeDeviceContext` resolver and `/api/platform/edge-devices/**`
  routes are retired; the former FR-143 Edge extraction and FR-141 heartbeat
  consumers are absent from the active route tree. `EdgeDeviceCredential` remains
  in the schema as historical data.
- `listUserPermissions`, `updateUserPermissions` and `addBusinessMembership`
  (FR-038) are the one seam that administers `Membership` role and per-domain
  grants. `addBusinessMembership` attaches an **existing** Person to a Business
  the caller owns, as an ACTIVE MEMBER: it is not an identity creator — signup
  (FR-120) and onboarding (FR-066) own that — and it never grants OWNER, which
  stays a separate, separately audited act through `updateUserPermissions`.
  `Membership` is **this domain's model** since ADR-077 D8; it moved here from
  the project-manager charter together with the rule that only this lane may
  write it. `membership.create`, `.update` and `.delete` appear nowhere outside
  `src/modules/identity/`, enforced by a preflight ratchet, because a table that
  three services in two lanes could write is a table whose lifecycle no service
  could own.
- `resolveApiAccessViewer` (FR-106) generalizes the same pattern for the FR-019
  Enterprise API: an `ApiAccessKey` bearer token scoped to one Tenant, accepted
  only by the Enterprise API routes (dry-run/commit/resolve/docs), with
  `isApiAccessFor` as its authority predicate. Minted by the installation
  operator or a Tenant owner (`mintApiAccessKey`), listed back as metadata only
  by that same authority (`listApiAccessKeys` — id, label, display prefix,
  status, timestamps; never key material, because the raw secret exists exactly
  once and a listing that could return it would undo that), revoked with effect
  on the next request (`revokeApiAccessKey`), stored digest-only, audited
  without token material, never readable back. It, too, never produces an
  `isOperator` or Person-shaped viewer.
- `plugin-auth-service` (FR-123) is a **third** request identity, and the one
  that is easiest to confuse with the second: `createPluginAuthorizationCode`,
  `exchangePluginAuthorizationCode`, `getPluginCapabilities`,
  `revokePluginToken`. Where `ApiAccessKey` is a long-lived Tenant-bound service
  credential held by a server, a `PluginSession` is a 15-minute delegation from
  one signed-in Person to one plugin installation on their own machine. It is
  minted only from a live browser session **plus an act of consent by the
  person** (ADR-052 D4: `GET /authorize` renders `/plugin/authorize` and mints
  nothing; a POST from that form, bound by a session-bound anti-CSRF token and
  an HMAC-signed request token, is the only path that mints), carries no Tenant
  of its own, and resolves scope by calling `resolveViewer` for that Person —
  **without** `platformGrant`, so a plugin can never inherit cross-tenant DEV
  visibility. The consent screen derives its capability list from that same
  grant-free viewer, because a screen that showed a platform DEV their browser
  scope would over-state what the plugin receives. Codes and tokens are stored
  as SHA-256 hashes only; the two consent tokens are stored nowhere at all. Neither credential may be
  accepted where the other is expected (ADR-052, ADR-047).
- The viewer's authority questions have one answer each, and none of them is
  the global `role` label: **may I write here** → `ownedBusinessIds` (FR-059),
  **which domains may I see here** → `domainsForBusiness(viewer, businessId)`
  (FR-061). `visibleDomains` answers "anywhere", never "here". The pure rule
  lives in `viewer-domains.js` with no I/O, because both consumers are client
  components.

- `mfa-service` (TOTP enrollment, confirmation, step-up challenge, list, revoke)
  is the one seam over `MfaFactor`, and `mfa-secret-seal.js` is the one place a
  factor secret is encrypted or decrypted (SEC-029, SDD-096, ADR-088).
  `MfaFactor.secret` holds only an AES-256-GCM envelope bound to its Person and
  factor row under the deployment's `ZURI_MFA_SECRET_KEY`; no other file may
  create a cipher over it, and a production deployment without the key refuses
  MFA with 503 rather than falling back. The only other writer of the column is
  the operator sweep `resealMfaFactorSecrets` (`scripts/seal-mfa-factor-secrets.mjs`),
  which moves plaintext rows written before ADR-088 and rows under a retired key
  version; the reader never accepts plaintext. The seal module imports nothing but
  `node:crypto`, so the proposed shared credential vault can replace its body
  without touching a caller.

- Product Owner is the `PRODUCT_OWNER` key in the generic Business-scoped
  `RoleBinding` registry resolved by `resolveViewer`; `Membership.role`,
  platform `DEV`, Workspace/Portfolio ancestry and visibility do not infer it
  (FR-076 / ADR-033).

## Profile-first onboarding and the Workspace collaboration boundary (ADR-027, implemented)

Profile completion is an identity step over `Person`
(`Person.profileCompletedAt`, written by `onboarding-service`), not an
authorization grant. The Profile-first entry resolves a Profile-only person into
the Waiting Room without creating a Tenant, Business or Project. Workspace
invitations use hash-bound single-use `AccessInvite` tokens (FR-195/ADR-079,
SEC-014). At PORTFOLIO scope, accepting one creates a `WorkspaceMembership`
(keyed by `portfolioId`, ADR-027 §D2), the Workspace collaboration contract
that widens nothing: `resolveViewer` never reads `WorkspaceMembership` (BR-016),
so holding one grants no `visibleBusinessIds`, `ownedBusinessIds`, or
per-Business domain. TENANT/BUSINESS-scope acceptance instead creates a real
Tenant/Business `Membership` through `grantBusinessMembership` (ADR-077 D8).
Implemented by FR-066/067 (`onboarding-service.js`,
`workspace-membership-service.js`) and FR-195 (`access-invite-service.js`).

FR-195's `AccessInvite` HTTP lifecycle is owned by this domain at
`POST /api/access-invites`, `POST /api/access-invites/accept`, `POST
/api/access-invites/decline` and `DELETE /api/access-invites/[id]`. Every
mutation resolves a live request viewer and checks the session-bound API-write
CSRF token before the body or service mutation. Acceptance and decline pass the
session principal; invited email and LINE identity never select the recipient.
The existing `/api/workspace-invites` handlers and `mintWorkspaceInvite` remain
the separate FR-067 path, unchanged under AC-195.9.

## Known shared-write exceptions (debt, visible on purpose)

- **Person ownership (D-D6, delegated product-owner decision, 2026-11-25).**
  The global `Person` is an identity principal, so this domain owns it and crm
  is a consumer. This records the decision as **delegated by Astra
  (gpt-6-astra) under the owner's 2026-11-08 delegation; it is not human
  approval.** Moving the claim in documents is **not** evidence that the writer
  boundaries are fixed; the residual crm side is listed in crm's charter.
- Every runtime `Person` write already sits in this module: linking
  (`link-line-identity`), erasure (`erase-principal`), first-contact LINE
  resolution (`resolve-line-identity`, which `ingestLineMessage` calls), FR-066
  profile completion (`onboarding-service`), FR-120 signup (`signup-service`,
  alongside the `PersonCredential` this domain owns) and operator bootstrap
  (`operator-bootstrap`). Outside it, only `prisma/seed.js` writes `Person`
  (seed data, not a runtime path). Verified by grep of `apps/server/src`,
  `scripts` and `prisma` on 2026-11-25; re-run it before relying on this list.
- Consumers (crm, project-manager, people, platform-control, asset-management,
  agent) read `Person` and hold `personId` foreign keys. They must not write it;
  target state for any consumer needing a change is a call into an identity
  contract. No such contract is written down yet; that gap is acknowledged.

## Agent harness devices (FR-220, ADR-087 — retired by ADR-110)

Historically, an approved harness carried a person-bound, hashed
`HarnessCredential` for programme usage attribution. ADR-110 retired pairing,
device-management and reporting routes in the repository; `HarnessCredential`
remains in the schema as historical data.

## Credential-write step-up gate and PDPA erasure fan-out (ADR-089, ADR-091 — gate merged, erasure fan-out declared)

- **Step-up gate (FR-224, [ADR-089](../../decisions/ADR-089-BROWSER-WRITE-ONLY-CREDENTIAL-VAULT-AND-SELF-SERVE-LINE-OA-ONBOARDING.md) D4) —
  merged in #398 (main 2aef8caa; TASK-ZAI-080; migration 20260914140400 applied on production 2026-09-14, not deployed).**
  `credential-write-gate.js` is the gate other lanes call before a credential write,
  rotation, revocation or live validation: `assertCredentialWriteAssurance` refuses a
  Person with no ACTIVE TOTP factor `MFA_FACTOR_REQUIRED` (with the enrolment path),
  then requires a live `elevatedUntil` on the persisted Session. A WebAuthn login
  stamps the same 900-second window and remains AAL2 for general assurance, but
  never substitutes for this recent step-up; stored `assuranceLevel` is descriptive
  only, including old AAL2 values left by previous releases. The exact server-only
  ADR-100 setting `ZURI_CREDENTIAL_STEP_UP=off` remains an explicit exception for
  credential writes.
  `createCredentialWriteGuard` composes the gate with the
  product's first rate limit (`rate-limit.js`, model `RateLimitBucket`, migration
  `20260914140400_rate_limit_bucket.sql`, applied on production 2026-09-14): five writes or validations in
  fifteen minutes per Person and Business, a rejected LINE validation counting twice,
  and sixty LINE validation calls a minute per installation, answering 429
  `CREDENTIAL_RATE_LIMITED` with `retryAfterSeconds`. Factor enrollment follows
  current factor state at both initiation and confirmation: the first active factor
  may be established at AAL1, while adding another ACTIVE TOTP factor or registered
  passkey requires a live `elevatedUntil` (FR-094..096, SEC-018, ADR-045 D2/D4).
  Revoking an MFA factor or passkey also requires a live `elevatedUntil`. The factor
  enrollment check is not atomic with its write; that millisecond race is accepted.
  A Person whose only ACTIVE TOTP secret is unreadable (`MFA_SECRET_UNAVAILABLE`)
  and who has no passkey needs operator recovery because step-up is unreachable.
  Sealing the TOTP secret at rest remains a separate lane.
- Public signup (FR-120) uses the same primitive: its per-address limit lives in
  `RateLimitBucket` (shared across instances, fail-closed), no longer in process
  memory. The passkey challenge store remains per-process; a shared store would
  need a new table and migration and is not part of this charter's current scope.
- **Expired authentication rows (FR-094, FR-095, FR-104, FR-224, SEC-018).**
  `RateLimitBucket`, `PasswordResetToken` and `Session` rows would otherwise grow
  without bound. The operator sweep `sweepExpiredAuthenticationRows`
  (`expired-auth-rows-sweep.js`, run by `scripts/sweep-expired-auth-rows.mjs`;
  dry run unless `--write`) is their only bulk deleter. It removes rate-limit buckets
  untouched for 24 hours (96 times the longest declared window, so a live lockout is
  never cleared early), reset tokens used or expired more than 7 days ago, and
  Sessions expired or revoked more than 30 days ago, all with strict cut-offs, in
  bounded batches that re-assert eligibility on delete. No model has a foreign key
  to `Session` and a missing row already means "not authenticated". It never touches
  Person, credentials, grants, factors, passkeys or `AuditEvent`, and a run that
  deletes rows writes one count-only `AUTHENTICATION_ROW_SWEEP` audit event. It is
  not scheduled by the repository; scheduling is an operator decision.
- **Erasure fan-out (FR-232, [ADR-091](../../decisions/ADR-091-CHAT-RECORD-AND-AGENT-MEMORY-SPLIT-AND-THE-CONTEXT-COMPOSER.md) D6).**
  `erasePrincipal` stays the one erasure transaction. It will additionally compose
  the knowledge lane's candidate tombstone writer and leave durable work items for
  the tiers outside Tier 1 — an MSP erase call per memory projection receipt and a
  knowledge-source withdrawal for an admitted candidate — with the Customer's
  erasure status reading `PENDING_MSP` until MSP acknowledges. Identity still writes
  no other lane's model directly.
