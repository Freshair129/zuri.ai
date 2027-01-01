---
version: "0.10.0b"
status: active
last_update: "2026-11-13T15:33:27+07:00,Codex"
id: ZAI:DOMAIN-INTEGRATION
relations:
  - type: relates_to
    target: ZAI:ADR-061
  - type: relates_to
    target: ZAI:ADR-100
  - type: relates_to
    target: ZAI:ADR-109
  - type: relates_to
    target: ZAI:FR-273
  - type: relates_to
    target: ZAI:FR-274
  - type: relates_to
    target: ZAI:FR-266
  - type: relates_to
    target: ZAI:PLAN-FEAT-019-PHASES
  - type: relates_to
    target: ZAI:FR-149-P1
  - type: relates_to
    target: ZAI:FR-149-P4
  - type: relates_to
    target: ZAI:FEAT-043
  - type: references
    target: ZAI:FR-255
domain: integration
module: src/modules/integration
owns_routes:
  - src/app/(pm)/platform/integrations/**
  - src/app/(pm)/platform/sot-pipeline/**
  - src/app/api/platform/integrations/**
  - src/app/api/line-oa/connections/**
  - src/app/api/integration/model-providers/**
  - src/app/api/integration/raw-retention-sweep/**
  - src/app/api/integrations/notion/**
  - src/app/api/platform/integrations/notion/webhook-verification/**
  - src/app/oauth/notion/callback/**
  - src/app/api/platform/sot/**
  - src/app/api/v1/**
owns_models:
  - IntegrationProvider
  - IntegrationConnection
  - IntegrationCredential
  - IntegrationCredentialVersion
  - IntegrationSecretEnvelope
  - ChannelAccountClaim
  - IngestionRun
  - RawExternalRecord
  - SyncCursor
  - ExternalEntityRef
  - DeadLetterRecord
  - SotDecision
  - PipelineRun
  - PipelineStep
  - PipelineEventReceipt
  - PipelineRecordEvent
  - PipelineReconciliation
  - PipelineGateDecision
  - KnowledgeEvidenceCursor
  - NotionOAuthState
  - NotionWebhookVerificationToken
  - NotionWebhookReceipt
owns_code:
  - src/platform/integrations/**
---

<!-- owns_routes stay at the leaf: `platform/` is a shared shell prefix whose
     siblings are customer-import-reviews (crm) and users (identity), so claiming
     it would take two other domains' surfaces with it. -->

# Domain charter — integration platform

> For LLM readers: [llms.txt](../../../llms.txt) is the repository index, and
> The optional one-file corpus can be built locally with `npm run docs:llms`;
> its `llms-full.txt` output is generated and not committed.

The integration platform owns external provider metadata, Business-scoped
connection state, opaque credential references and the raw record of everything
that arrived through a connection. It is not a business-truth owner and it never
writes Customer, Conversation, Message or LINE reply state.
Its human management surface is a Platform sub-domain, not a new Business domain.

The lane is split across two trees on purpose: the provider-neutral substrate —
core contracts, the registry, raw persistence and the per-provider adapters —
lives in `src/platform/integrations/`, because everything above it depends on it
and it depends on no business domain. `src/modules/integration/` holds only what
needs a viewer: the owner-scoped management service behind the Platform surface.

## Boundaries

- Raw credential material stays outside Prisma and browser responses.
- Raw ingested payloads are replayable evidence, not truth. They are persisted
  verbatim and translated by a separate later path, so a failed translation can
  never destroy what the provider actually sent.
- **PDPA erasure wins over replayability; the tombstone keeps the envelope.** The
  rule above has exactly one exception, and it is not a weakening of it. A LINE
  webhook payload carries the message text and the sender's provider subject, so an
  erasure that left this table alone would leave the erased person's own words
  readable one join from the redacted Customer — the finding that opened this
  boundary (FR-022, D3-line-agent-crm-flow-08). Deleting the row is the other
  failure: replay tooling reads this table to reconstruct what arrived, and a missing
  row looks like an ingestion gap, a bug to chase, where a tombstone is a fact to
  read. So `tombstoneRawRecordsForExternalIds` replaces **only** `payloadJson`, with
  `{"redacted":true,"reason":"PDPA_ERASURE","erasedAt":"<iso>"}`, and every envelope
  column — id, `idempotencyKey`, `payloadHash`, `receivedAt`, `connectionId`,
  `provider`, `lane`, `entityType`, `externalId`, processing state — stays exactly as
  it was. The hash deliberately still describes the payload that *was* there: it is
  what proves this row is the redaction of a specific delivery rather than a
  fabricated one. Called by identity's `erasePrincipal` inside its transaction, and
  by nothing else; this lane still writes no business truth.
  **Which keys reach it (FR-022).** The LINE normalizer keys a raw record by the
  event's `webhookEventId` whenever LINE sends one, and by the message id only
  otherwise (`line-oa-webhook.js` `externalEventId`). Erasure passes the person's
  provider subjects, their message ids and, since 2026-09-27, the webhook event ids
  of their own conversation events (postback, follow, unfollow — crm's
  `findSpeakerConversationEventKeys`, which reads `ConversationEvent.externalEventId`,
  the same id). A *message* event that carries a `webhookEventId` is keyed by it, and
  `Message` does not store that id, so erasure also passes the erased inbound
  messages (provider id and write time) as `lineMessages`: this tenant's `LINE_OA`
  `LINE_MESSAGE` records received within an hour of those messages are narrowed by
  the text `"id":"<messageId>"` in the canonically stored payload and taken only when
  the parsed `event.message.id` is exactly that id. No schema change; a row reached
  both ways is tombstoned and counted once. Follow-up: an indexed provider-message-id
  column on the raw record (or a retried post-commit step) replaces this bounded scan
  inside erasure's transaction.
- Ingestion identity is derived from tenant, connection, entity type, external id
  and a canonical payload hash. External identifiers are mapped through
  `ExternalEntityRef` and never become primary keys (BR-002).
- Raw persistence is bound to one tenant/connection scope at construction and
  refuses a row outside it rather than filtering afterwards (SEC-001).
- Connection selection is always scoped by trusted Tenant/Business authority;
  client payloads and normalized LINE events cannot widen it.
- Runtime selection and credential resolution are read-only ports. Management
  operations for promotion, rotation and revocation are separate audited paths.
- The `/platform/integrations` page and its API are this domain's surfaces. They
  show metadata and redacted secret status only, and accept only an opaque
  `supabase-vault:<uuid>` reference in the implemented generic FR-080 form. Raw
  secret entry through the generic form stays in the Supabase Dashboard Vault UI.
  Candidate FR-125 /
  ADR-053 proposes the first such write-only path for FlowAccount; it does not
  relax the generic form and no browser response may contain secret material.
- ADR-061 adds an owner-only LINE connection metadata provisioner at `POST /api/line-oa/connections`. It accepts a deployment-secret reference, never secret bytes. Server LINE channel credentials may resolve from an out-of-checkout read-only deployment secret mount, scoped to Tenant, Business, account, connection and destination. This exception concerns channel transport credentials only.
- **Implemented in the repository: browser write-only LINE credentials (ADR-089).**
  `connectLineChannelWithSecret` validates the Channel ID and secret, writes through
  the `SecretStorePort` with compensation, and returns masked credential metadata;
  the connect and credential routes are described below. The generic FR-080 form
  remains reference-only.
- Local encrypted vault storage is dev/test only. Production uses Supabase Vault
  through the private `zuri_line_runtime` resolver and fails closed when it is
  unavailable.
- Ollama is a local/dev/test evaluation provider and is not a public LINE or
  production provider **of this cloud runtime**. Edge Device and harness credential,
  pairing and reporting surfaces were retired by ADR-110; `EdgeDeviceCredential`
  and `HarnessCredential` remain in the schema as historical data, not active
  Integration credentials.
- **This lane owns the execution ledger — the six `Pipeline*` models — for every
  pipeline, not only its own.** `PipelineRun`, `PipelineStep`,
  `PipelineEventReceipt`, `PipelineRecordEvent`, `PipelineReconciliation` and
  `PipelineGateDecision` are deliberately pipeline-agnostic: SDD-066 replaced the
  `z.literal` definition pins with a registry so a second definition could share
  the same six tables, and today they carry both this lane's
  `DPL-SUPABASE-BUSINESS-KNOWLEDGE-V1` and knowledge's `DPL-KNOWLEDGE-INGEST-V1`.
  The alternative owner is not available even in principle: the knowledge charter
  opens with **"Owns no Prisma models"** as a boundary with an architectural
  reason — its store is the runtime's `zuri_core.business_knowledge` behind the
  `postgres-business-knowledge` port — and ADR-050 D4 forbids new models for that
  work. A knowledge-side claim would contradict knowledge's own first boundary
  rather than extend it.
- **Using the ledger is not owning it, and a second caller is not a second
  writer.** `createPipelineRun` and `recordPipelineEvent` in
  `src/platform/integrations/core/pipeline-tracking-service.js` remain the only
  writers of these six models. Another domain records a run by calling them as a
  consumer — which the knowledge charter already describes itself doing — and
  that call grants it no claim here. Recorded because the distinction was
  misread once: `owns_code` covering `src/platform/integrations/**` was taken to
  imply `owns_models` covering anything written from that tree, and
  `IngestionRun` sitting in the list above while `PipelineRun` did not is easy to
  read past.

## Public contracts

- `src/modules/integration/public-api/` and `/api/v1/` — FR-318 (ADR-133): the
  versioned surface for outside services. Handlers are thin: each reads through
  the owning domain's application service. Closed by default.
- `src/platform/integrations/core/secret-manager.js` — provider-neutral runtime
  source vocabulary and secret resolution contract.
- `src/platform/integrations/providers/line/server-line-rich-menu-transport.js` —
  FR-152: the rich menu port of the server-owned LINE transport (ADR-061 D1) —
  create a rich menu object, upload its image, set the default, set an alias —
  one attempt per call, outcomes classified as accepted / permanent / retryable
  / unconfirmed, provider bodies never read beyond the created id. The Studio's
  job lane calls it with an account this lane resolved; the token never leaves
  this lane's port.
- `supabase/migrations/20260818050000_phase1_line_supabase_vault_resolver.sql` —
  private Vault resolver role/function; live application remains an operator gate.
- `src/platform/integrations/core/integration-registry.js` — scoped provider and
  connection metadata, provider registration and ingestion-run creation.
- `src/platform/integrations/core/contracts.js` — the one normalized ingestion
  envelope every acquisition channel converges on.
- `src/platform/integrations/core/raw-ingest-service.js` — idempotent raw
  persistence; returns `UNCHANGED` for a re-delivered event.
- `src/platform/integrations/core/raw-record-repository.js` — scope-bound raw
  record persistence.
- `src/platform/integrations/core/raw-record-redaction.js` —
  `tombstoneRawRecordsForExternalIds` (FR-022), the erasure boundary above. Tenant-
  scoped and idempotent: an already-tombstoned row is left byte-for-byte alone, so a
  second erasure never moves the record of when the first one happened.
- `src/platform/integrations/providers/line/line-oa-webhook.js` — the LINE event
  normalizer; drops the transient `replyToken` before persistence.
  `normalizeLineWebhookEvent` is the one normalizer both ingresses use. This module's
  own `verifySignature` is **not** exercised on either live path: the legacy seam
  leaves authenticity to `zuri-cli` (BR-011), and the native ADR-061 seam verifies the
  HMAC itself through `verifyServerLineWebhook` in `server-line-transport.js`.
- `src/platform/integrations/providers/line/line-oa-evidence.js` — binds both LINE
  ingresses to this substrate: resolves the `LINE_OA` connection from the
  binding-proved scope and records every event as raw evidence. On the legacy
  `POST /api/agent/line-webhook` seam that happens before the agent turn and a missing
  connection is tolerated; on the native `POST /api/line-oa/accounts/[id]/webhook` seam
  it happens before LINE is acknowledged and a missing or mismatched connection fails
  the request closed with 503. See "Wiring status" in
  `docs/domains/integration/features/FR-081-raw-external-ingestion.md`.
- `src/modules/integration/application/integration-management-service.js` — the
  owner-scoped read and create path behind `/platform/integrations`; raw secret
  values never cross it and connection health is computed, never stored. Its
  `readLineOaConnectionHealth` (FR-146) hands the same redacted LINE_OA read
  model, keyed by connection id, to the LINE OA Studio account aggregate — so
  that lane computes account health from this contract and never reads the
  connection or credential tables itself.
- `src/platform/integrations/core/pipeline-tracking-contract.js` /
  `pipeline-tracking-service.js` — the FR-071 execution ledger's identity
  envelope and server-owned write path; `PIPELINE_DEFINITIONS` (SDD-066) is
  the registry both this domain's and the knowledge domain's pipeline
  definitions validate against.
- `src/platform/integrations/core/knowledge-ingestion-executor.js` —
  `ingestKnowledgeDocument` (FR-109), the persistence half of knowledge
  ingestion: calls the knowledge domain's pure `runKnowledgeIngestionStages`
  (FR-118) and `knowledgeIngestionRunInput`, then writes their result onto
  this ledger. Since ADR-067 (2026-09-07) also the receiver for the nine
  stages Tier 1 does not execute — `recordKnowledgeStageReport`,
  `recordKnowledgeStage17Decision`, `finishKnowledgeIngestionRun` and
  `readKnowledgeIngestionJob`, fronted by
  `src/app/api/pipelines/knowledge/[executionRunId]/{,stages,gate,finish}` —
  which validate FR-110's envelopes, resolve the step this ledger
  materialised, and write through `recordPipelineEvent` like everything else.
  The only file in this lane that imports from `src/modules/knowledge/`, and
  it imports pure functions only (`knowledgeJobState`, `knowledgeRunOutcome`
  included).
- `src/platform/integrations/core/knowledge-evidence-importer.js` —
  `pullKnowledgeStageEvidence` (FR-110, ADR-068): the pull half. Reads GKS's
  `gks_stage_evidence_export` through MSP's `msp_knowledge_evidence_export`
  over the agent domain's spawned-MSP transport, owns the cursor per
  `KnowledgeScope` in **`KnowledgeEvidenceCursor`** — this lane's model, its
  bookkeeping for one scheduled pull and not a ledger table — and applies each
  attributable row through `recordKnowledgeStageReport`, naming every row it
  cannot apply (`unattributed`, `held`, `blocked`). Installation operator only;
  fronted by `src/app/api/pipelines/knowledge/evidence/pull`.
- **The one non-operator writer this ledger admits is the FR-102 data-plane
  key, and what it may write is held in `recordPipelineEvent`**
  (`requireLedgerWriterForRun`, ADR-067 D1), not in the receiver that calls
  it: step, gate and finish events onto a `DPL-KNOWLEDGE-INGEST-V1` run of the
  key's own Tenant, naming an external stage id or the quality gate — never a
  Tier 1 stage, never a record event, never a run creation or replay, never a
  run of another definition. Audit rows under a key carry
  `actorType: PIPELINE_REPORTER` and the key's id.
- `src/modules/agent/phase1-runtime.js` — binding-scoped Phase 1 composition.
- `docs/decisions/ADR-032-INTEGRATION-SECRET-MANAGEMENT-UI.md` — planned Platform
  management and provisioning boundary.
- `docs/decisions/ADR-053-FLOWACCOUNT-READ-ONLY-PULL-PIPELINE-AND-CREDENTIAL-PROVISIONING.md`
  — candidate FlowAccount pull, credential provisioning, cursor/rate-limit and
  non-accounting-truth boundary; no implementation is authorized yet, and its
  provider facts carry a 2026-08-20 as-of date that must be re-verified first.

## Related requirements

FR-081 is the raw ingestion substrate beneath the three below and changes none
of them. FR-048 remains the provider port and credential-mode contract. FR-079 adds the
runtime connection-selection and secret-resolution cut-over without changing
FR-048 or the existing FR-073 repository-scope contract. FR-080 adds the
secret-safe Platform management surface and Supabase Vault reference mapping
without making UI state an activation authority. Candidate FR-125 adds a
Business-scoped FlowAccount data-source adapter over FR-081 and invokes the
deferred write-only provisioner boundary without exposing raw credential material
or publishing raw provider records into an owner domain.

## FEAT-019 execution handoffs

See [the domain phase map](../../roadmap/PLAN-FEAT-019-DOMAIN-PHASES.md) and [[ZAI:ADR-061]]. Phase ownership does not change this charter's model/route manifest. Edge execution is retired by ADR-110; BR-011/FR-050 describe retained legacy forwarding only.

## Credential vault and self-serve LINE OA onboarding (ADR-089, FEAT-036 — Phase 1 merged and migrations applied, not deployed)

[ADR-089](../../decisions/ADR-089-BROWSER-WRITE-ONLY-CREDENTIAL-VAULT-AND-SELF-SERVE-LINE-OA-ONBOARDING.md)
(accepted 2026-09-14) assigns this lane the credential vault and the LINE
channel-admin port. `owns_models` above changes only in the slice that adds each model.

**Merged in #398 (main 2aef8caa; TASK-ZAI-078; migrations
applied on production 2026-09-14, not deployed):**

- `src/platform/integrations/core/secret-store/secret-store-port.js` — the
  `SecretStorePort` contract (write, activate, revoke, resolve), the reference grammar
  (`supabase-vault:` / `envelope:` / `deployment-secret:`) and the one LINE bundle
  schema; errors carry a code and nothing else.
- `supabase-vault-secret-store.js` over `supabase/migrations/20260914140200_channel_secret_vault_functions.sql`
  — SECURITY DEFINER write, activate, revoke and resolve, executable only through
  `zuri_channel_vault_writer` / `zuri_channel_vault_reader` entered with `set local role`.
- `envelope-secret-store.js` — AES-256-GCM under a per-secret data key wrapped by
  `ZURI_SECRET_KEK`, AAD bound to Tenant, Business, connection and version;
  `IntegrationSecretEnvelope` is excluded from backup export.
- `dispatching-secret-manager.js` — the one resolver the LINE runtime, the rich menu
  worker, transport health and `ENABLE_SERVER` validation compose (SDD-097); a prefix
  with no configured store resolves `Unavailable`.
- `credential-lifecycle.js` — store a validated bundle, compensation purge, revoke
  with the account fenced first, `REENTRY_REQUIRED` for a restored credential.
- `IntegrationCredentialVersion` and the new `IntegrationCredential` columns
  (migration `20260914140000_integration_credential_lifecycle.sql`, with backfill).

**Merged in the same pull request (TASK-ZAI-079; migration applied on production 2026-09-14):**

- `src/platform/integrations/core/channel-account-claim.js` — `ChannelAccountClaim`
  by sha256(destination), taken before any secret is stored; conflicts answer
  `LINE_CHANNEL_ALREADY_CONNECTED` or `LINE_CHANNEL_CLAIMED_ELSEWHERE` with a Thai
  sentence and no foreign Tenant or Business (migration
  `20260914140100_channel_account_claim.sql`, partial unique on live claims, backfill).
- `src/platform/integrations/providers/line/line-channel-admin-port.js` — stateless
  token minting, bot information, webhook endpoint set / get / test with every
  refusal mapped to a code, and the per-version token cache (≤ 13 minutes, ≤ one
  mint a minute per account) that `resolveServerLineAccount` uses for a bundle
  holding no token (SDD-098).
- `src/modules/integration/application/line-channel-connection-service.js` —
  `connectLineChannelWithSecret`: validate with LINE → claim + connection → store
  and activate through the vault, with compensation.

**Routes (TASK-ZAI-080, merged in #398):** `POST /api/line-oa/connections` takes the
Channel ID and secret body (a `deployment-secret:` body still provisions the mount
path, FR-149); `POST /api/line-oa/connections/[id]/credential` rotates,
`…/credential/revoke` revokes with a typed `REVOKE` and fences the account, and
`…/credential/validate` re-proves the stored pair. All four go through
`credential-route.js`: the trusted viewer is resolved first (401/503 before any body byte is
read), the body is then read through a bounded reader that counts actual bytes and
stops at 16 KiB (413 `CREDENTIAL_INPUT_TOO_LARGE`, also for an oversized
`Content-Length`; unparsable JSON is a generic 400), identity's write
gate and rate limit before LINE or the store, `Cache-Control: no-store`, and no
material in any response (`line-channel-credential-service.js` for the last three).

- **What this lane will own.** The `SecretStorePort` (write, activate, rotate,
  revoke, resolve) over Supabase Vault definer functions and the envelope store
  (FR-223, SDD-097); the dispatching secret manager the LINE runtime and
  `ENABLE_SERVER` resolve through (FR-228); the LINE channel-admin port — stateless
  token minting (SDD-098), bot information, webhook set, get and test (FR-225,
  FR-227); and the installation-wide channel account claim (FR-226).
- **Models.** `IntegrationCredentialVersion` (append-only version history),
  `IntegrationSecretEnvelope` (envelope ciphertext, excluded from backup export) and
  the lifecycle columns on `IntegrationCredential` (store, kind, display hint,
  validation and revocation) and `ChannelAccountClaim` (one live claim per bot, keyed
  by the SHA-256 of its destination) exist on the lane branch. Prisma never holds material.
- **Boundaries that do not move.** No read-back route in any store; display is a
  mask plus the last four characters of the Channel ID; the store functions
  re-prove Tenant, Business, connection and destination from rows; a reference
  whose store is not configured resolves `Unavailable`. ADR-110 retired the Edge
  Device and harness credential routes; their schema models remain historical.
  The Phase-1 model-credential resolver is untouched.
- **Who calls it.** The Studio's connect wizard posts to this lane's route and
  holds nothing; identity supplies the AAL2 gate and the rate limit (FR-224).
- **Design evidence.** [Credential vault and chat-history design](../../plans/LINE-OA-CREDENTIAL-VAULT-ONBOARDING-AND-CHAT-HISTORY-DESIGN.md) §4–5.
- **Chat retention touches raw evidence.** Under [ADR-091](../../decisions/ADR-091-CHAT-RECORD-AND-AGENT-MEMORY-SPLIT-AND-THE-CONTEXT-COMPOSER.md)
  D2, LINE `RawExternalRecord.payloadJson` gets a 90-day retention tombstone with a
  second reason code (`RETENTION_EXPIRED`) beside `PDPA_ERASURE`; its evidence
  envelope, including `payloadHash` and `processingStatus`, stays while `updatedAt`
  advances with the write. The Integration sweep
  lives in `src/platform/integrations/core/raw-line-retention-sweep-service.js`,
  beside the provider-neutral raw record substrate: it reads the shared
  `resolveEffectiveRetentionWindow` port, limits writes to `LINE_OA_PROVIDER_CODE`,
  and uses `RawExternalRecord.externalId = LineConversationJob.eventId` to find
  active work. A stored override must be a safe integer of at least one day;
  invalid values are ignored in favor of the installation default, reported per
  Tenant and in the run audit, and logged without record payloads. Snapshot
  restore accepts only a known class and a window from one day through its
  installation default. It leaves PDPA/retention tombstones alone, and
  skips/counts `ADMITTING` rows because `line-admission-reconciler.js` reparses
  their payload.
  `POST /api/integration/raw-retention-sweep` is the bodyless, deployment-bearer
  trigger. Strict `dry_run=true|false` is its only optional query; `true` returns
  the same per-Tenant counts without writing tombstones, audit events or the
  daily claim. The shared worker calls it after CRM; no deployment schedule is claimed.
  A page failure stops this Tenant, leaves earlier committed pages intact and later
  rows untouched, reports `{ tenantId, code }`, then continues with the next Tenant.
  Before enabling a scheduled run, an operator must run
  `node scripts/server-retention-sweep-worker.mjs --dry-run` inside the `web`
  container and compare per-Tenant counts for `POST /api/crm/retention-sweep`,
  `POST /api/crm/archive-expiry`, `POST /api/integration/raw-retention-sweep`,
  and `POST /api/agent/trace-retention-sweep`. On the first real run, the CRM
  sweep targets every eligible CRM message past the Tenant's effective window
  (24 months by default, shorter with an override) that is not skipped by the
  non-terminal-job, tombstone, archive-failure or deferral rules, and archive
  expiry also irreversibly destroys expired archive keys and deletes expired files.

## CHANGELOG

| Version | Date | Summary | Agent |
|---|---|---|---|
| 0.10.0b | 2027-01-01 | FR-318: owns `/api/v1/**`, the versioned public surface for outside services, closed by default | Claude |
| 0.9.0b | 2026-11-13 | FR-230 / FR-245: the shared `--dry-run` worker now previews all four retention routes and reports their per-Tenant counts before any first real run | Codex |
| 0.8.0b | 2026-11-13 | FR-230: invalid stored retention windows now fall back to the installation default and are reported; raw LINE sweep adds a bodyless count-only dry run and the shared worker exposes it through `--dry-run` | Codex |
| 0.7.0b | 2026-11-12 | FR-230 / ADR-091 D2: Integration now tombstones expired LINE OA raw payloads in bounded pages, preserves the full envelope, skips live jobs and ADMITTING outbox rows, and exposes `/api/integration/raw-retention-sweep`; no deployment schedule is claimed | Codex |
| 0.6.3b | 2026-11-12 | Reconciled browser write-only LINE credential status with the implemented service and marked Edge/harness credential surfaces retired | Codex |
| 0.6.1b | 2026-09-27 | FR-022: erasure now also tombstones the raw payloads of a person's own postback/follow/unfollow events (keyed by webhook event id) and of their own message events, found by `event.message.id` inside the payload since those records are keyed by webhook event id too | Claude Opus 5.5 (MC0) |
| 0.4.2b | 2026-09-14 | Migrations 20260914140000..140400 applied on production on the owner's instruction (ADR-057; ADR-089 proof 10 waived); the Phase 1 section says so; nothing deployed | Claude Opus 5 |
| 0.4.1b | 2026-09-14 | TASK-ZAI-078..080 merged in #398 (main 2aef8caa): the Phase 1 section now says merged instead of built on a branch; migrations 20260914140000..140400 still not applied, nothing deployed | Claude Opus 5 |
| 0.4.0b | 2026-09-14 | TASK-ZAI-079 built on the same branch: `owns_models` += `ChannelAccountClaim`; claim service, LINE channel-admin port with the stateless token cache, and the connect-with-secret service listed; migration 20260914140100 written, not applied | Claude Opus 5 |
| 0.3.0b | 2026-09-14 | TASK-ZAI-078 built on `feat/integration-secret-store-vault`: `owns_models` += `IntegrationCredentialVersion`, `IntegrationSecretEnvelope`; SecretStorePort, Supabase Vault and envelope stores, dispatching secret manager and credential lifecycle listed; migrations 20260914140000, 20260914140200 and 20260914140300 written, not applied | Claude Opus 5 |
| 0.2.0b | 2026-09-14 | ADR-089 / FEAT-036 declared: the credential vault (`SecretStorePort`, Supabase Vault and envelope stores, mount operator-only), LINE channel-admin port and channel account claim assigned to this lane as planned prose; ADR-091 raw-payload retention noted; no `owns_models` change | Claude Opus 5 |
| 0.1.0b | 2026-09-06 | Added document metadata and FEAT-019 handoff navigation; existing domain manifest retained | RWANG |
