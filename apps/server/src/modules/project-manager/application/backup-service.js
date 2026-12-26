import { withPipelineTransaction } from './pipeline-writer'
import { isPostgres } from './pipeline-writer'
import { assertRecoverySnapshotQuiescent, beginRecoverySnapshotRestore, assertRecoveryRestoreClaim, finishRecoverySnapshotRestore } from './managed-blob-recovery-repository'
import { managedBlobTransferSnapshotPermitJob, managedBlobTransferImportState, assertManagedBlobTransferOperator } from './managed-blob-transfer-authority'
import { recoveryError } from './managed-blob-recovery-contract'
import { dependencyHandoffRecoveryErrors } from './pipeline-handoff-recovery'
// @req FR-294 — legacy snapshots refuse while Office design custody exists.
import {assertOfficeDesignBackupSafe} from '@/modules/business/office-design/backup-boundary'
// @req FR-230 — expired AgentTraceEvent payloads retain source-event envelopes
//   for separate Agent Mission provenance recovery.
// @tested tests/unit/agent-mission-recovery.test.js
// @req FR-149 — restored LINE jobs preserve delivery evidence but cannot resume sends.
// @req FR-253 — pricing evidence restores in scoped derivation order without legacy erasure.
// @spec ADR-098
// @tested tests/unit/pricing-backup.test.js
// @spec ADR-061
// @tested tests/integration/line-server-backup.test.js
// @req FR-013 - snapshot export/import with preview and confirmation.
// @req FR-157 — Content roots, immutable versions, reviews and decisions restore in FK order.
// @tested tests/integration/marketing-content-backup.test.js
// @req FR-123 - plugin auth material is installation security state, not
// business data; restore revokes it instead of exporting or restoring it.
// @req FR-078 - customer import batches, review cases, decisions and provenance
// must survive snapshot restore.
// @req FR-045 - portable FileAsset metadata, optional content and explicit remount gaps.
// @req FR-229 - MessageAttachment and ConversationEvent restore alongside the
// Message/Conversation they hang off; media reference and bounded event metadata,
// no secret and no bytes.
// @tested tests/integration/line-non-text-admission.test.js
// @req FR-075 - restore is an installation-wide operation and requires operator
// authority. This is what took /api/backup/import off the route-viewer baseline.
// The route was unrepayable for as long as the only holdable authority was
// per-Business: importSnapshot deletes and replaces every Portfolio, Tenant,
// Business, identity and audit row, so owning every Business that exists today
// still says nothing about the rows a snapshot introduces. The answer was to
// name the capability, not to compose a bigger loop over ownsBusiness.
// @spec BR-008, SDD-023, ADR-016 D10
// @spec SEC-008
// @tested tests/integration/backup.test.js, tests/integration/crm-conversation-analysis.test.js, tests/unit/fr045-backup-contract.test.js
// @tested tests/integration/fr075-restore-authorization.test.js
import { randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import {
  LIVE_ACCESS_STATUSES as LIVE_GRANT_STATUSES,
  RETENTION_DATA_CLASSES,
  RETENTION_DEFAULT_WINDOW_DAYS,
} from '@/lib/validation/enums'
import { BROADCAST_INTENT_STATUSES, hashMarketingBroadcastPayload, parseMarketingBroadcastPayload } from '@/modules/marketing/domain/marketing-broadcast-contract'
import { recordAudit } from './audit'
// @req FR-286 — restore validates historical metadata without provisioning it.
import { validateStoredBusinessProvisioning } from './business-provisioning-template'
import { computeManifestHash } from '@/modules/crm/chat-evidence-archive-service'
import { MEMORY_ERASURE_KINDS } from '@/modules/line-oa-studio/application/line-memory-erasure'
import { pricingHash } from '@/modules/commerce/domain/pricing-engine'
import { createLocalFilesystemPort } from '../local-files/filesystem-port'
// @req FR-284 — restore uses the selected mount's native path dialect.
// @spec SDD-113
import { normalizeMountRoot, resolveLexicalContainedPath } from '../local-files/path-security'
// @req FR-045 — binary export and restore read and write through a mount root,
// so they obey the same bridge flag and operator allowlist as every other local
// file operation: an unapproved stored mount contributes no content, and a
// restore never registers or writes an unapproved remount.
// @spec SEC-007, ADR-016 D7/D8
// @tested tests/integration/local-file-mount-boundary.test.js, tests/integration/backup.test.js
import { assertLocalMountRootApproved, pathFreeLocalFileError } from '../local-files/mount-policy'
import { requireViewer } from './project-authorization'
import { assertOperator, assertOperatorAndRecordUse } from '@/modules/identity/operator-use'
// @req FR-282, FR-283 — fail closed before legacy export/replacement loses evidence.
import { assertMarketingReportBackupSafe, unsupportedMarketingReportSnapshot } from '@/modules/marketing/application/marketing-report-backup'
import {
  PHASE_B_FAMILY_DELEGATES, PHASE_B_RECOVERY_MANIFEST_VERSION,
  PhaseBRecoveryError, readPhaseBCounts, assertPhaseBWebRestoreSafe,
} from './phase-b-backup'

// @req FR-252 — complete protected export and a refusal before web replacement.
// @spec docs/architecture/project-manager-system/26-PHASE-B-RECOVERY-AND-ERASURE-DECISION.md
// @tested tests/integration/phase-b-web-recovery.test.js
import {
  BILLING_DOCUMENT_TYPES,
  BILLING_NON_VAT_POLICIES,
  BILLING_PROMPTPAY_PROVIDER,
  BILLING_TARGET_TYPES,
  BILLING_VAT_TREATMENTS,
  BILLING_WALK_IN_POLICIES,
} from '@/modules/commerce/domain/billing'
import {
  hashStocktake,
  INT32_MAX,
  INVENTORY_STOCKTAKE_MAX_LINES,
  INVENTORY_STOCKTAKE_STATUSES,
} from '@/modules/inventory/domain/inventory-stocktake'

/**
 * Guard for both entry points below.
 *
 * The preview is guarded as well as the restore, deliberately: it returns a row
 * count for every table across every tenant, which is the same disclosure the
 * restore guard would otherwise hand out for free. FR-065 made the identical
 * call for the import dry run — "a read-only preview of another scope's contents
 * is the leak the commit guard would otherwise still allow."
 *
 * @req FR-197 — every call also records that operator power was used
 * (ADR-017 D6 read as covering operator reads — ADR-079): `action` names
 * BACKUP_PREVIEW or BACKUP_RESTORE so a review can tell the two apart.
 */
const RESTORE_DENIED =
  'Restoring a snapshot replaces every tenant in this installation. It requires ' +
  'operator authority (a platform grant, or the local installation session) — ' +
  'owning Businesses does not confer it, however many.'

export class BackupRestoreSafetyError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'BackupRestoreSafetyError'
    this.code = code
  }
}

async function assertRestoreOperator(viewer, action) {
  requireViewer(viewer, 'backup restore')
  await assertOperatorAndRecordUse(viewer, {
    action,
    deniedMessage:
      'Restoring a snapshot replaces every tenant in this installation. It requires ' +
      'operator authority (a platform grant, or the local installation session) — ' +
      'owning Businesses does not confer it, however many.',
  })
}

export const SNAPSHOT_SCHEMA_VERSION = '1.0'
export const MARKETING_BROADCAST_RECOVERY_MANIFEST_VERSION = 'marketing-broadcast-recovery.v1'
const MARKETING_BROADCAST_RECOVERY_TABLES = Object.freeze(['marketingBroadcastIntent', 'marketingBroadcastIntentVersion'])
export const GENESIS_RAG17_RECOVERY_MANIFEST_VERSION = 'genesisrag17-recovery.v1'
export const KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_MANIFEST_VERSION = 'knowledge-artifact-storage-recovery.v1'
export const COMMERCE_BILLING_RECOVERY_MANIFEST_VERSION = 'commerce-billing-recovery.v1'
export const INVENTORY_STOCKTAKE_RECOVERY_MANIFEST_VERSION = 'inventory-stocktake-recovery.v1'
export const LINE_WORKER_MEMORY_RECOVERY_MANIFEST_VERSION = 'line-worker-memory-recovery.v3'
const PREVIOUS_LINE_WORKER_MEMORY_RECOVERY_MANIFEST_VERSION = 'line-worker-memory-recovery.v2'
const AGENT_MISSION_EVIDENCE_RECOVERY_VERSION = 'agent-mission-evidence-recovery.v2'
const AGENT_MISSION_EVIDENCE_RECOVERY_TABLES = Object.freeze(['agentMissionDraft', 'agentMissionEvidence'])
const AGENT_MISSION_EVIDENCE_ORIGINS = Object.freeze(['HUMAN_AUTHORED', 'AGENT_DRAFT_HUMAN_CONFIRMED'])
const AGENT_MISSION_EVIDENCE_STATES = Object.freeze(['ACTIVE', 'REVOKED', 'ERASED'])
const COMMERCE_BILLING_RECOVERY_TABLES = Object.freeze([
  'businessBillingProfile',
  'commerceDocumentSequence',
  'commerceDocument',
])
const COMMERCE_BILLING_DOCUMENT_STATUSES = Object.freeze(['ISSUED'])
const INVENTORY_STOCKTAKE_RECOVERY_TABLES = Object.freeze([
  'inventoryLedgerFence',
  'inventoryStocktake',
])
const GENESIS_RAG17_RECOVERY_TABLES = Object.freeze([
  'genesisRag17IngestionIntent',
  'genesisRag17SourceMention',
])
const KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_TABLES = Object.freeze(['knowledgeArtifactStorage', 'knowledgeArtifactOperation'])
const LINE_WORKER_MEMORY_RECOVERY_TABLES = Object.freeze(['lineConversationJob', 'agentTraceEvent', 'memoryProjectionReceipt'])
const LINE_WORKER_MEMORY_STATES = Object.freeze(['NONE', 'PENDING', 'ACKNOWLEDGED', 'CLOSED'])
const LINE_WORKER_MEMORY_AUDIENCES = Object.freeze(['DIRECT', 'GROUP', 'ROOM'])
// @req FR-022 — MSP memory erasure records (MEMORY_THREAD_ERASURE_*, W12) are
// memory evidence too: a PENDING or FAILED one is the only trace of an erasure MSP
// has not acknowledged. A snapshot that cannot carry them must not replace an
// installation that holds any, exactly as for the delivery receipts.
export const LINE_WORKER_MEMORY_TRACE_KINDS = Object.freeze([
  'MEMORY_DELIVERY_PENDING', 'MEMORY_DELIVERY_ATTEMPT',
  'MEMORY_DELIVERY_ACKNOWLEDGED', 'MEMORY_DELIVERY_CLOSED',
  ...Object.values(MEMORY_ERASURE_KINDS),
])

function validSnapshotDate(value) {
  return value instanceof Date
    ? !Number.isNaN(value.getTime())
    : typeof value === 'string' && value.trim() && !Number.isNaN(new Date(value).getTime())
}

function snapshotTracePayload(row) {
  if (row?.payloadJson && typeof row.payloadJson === 'object' && !Array.isArray(row.payloadJson)) return row.payloadJson
  if (typeof row?.payloadJson !== 'string') return null
  try {
    const payload = JSON.parse(row.payloadJson)
    return payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null
  } catch {
    return null
  }
}

function hasMemoryPendingCheckpoint(snapshot, job) {
  const traces = Array.isArray(snapshot?.tables?.agentTraceEvent) ? snapshot.tables.agentTraceEvent : []
  const messages = Array.isArray(snapshot?.tables?.message) ? snapshot.tables.message : []
  const conversations = Array.isArray(snapshot?.tables?.conversation) ? snapshot.tables.conversation : []
  return traces.some((trace) => {
    if (!trace || trace.kind !== 'MEMORY_DELIVERY_PENDING' || trace.turnId !== job.id
      || trace.tenantId !== job.tenantId || trace.businessId !== job.businessId
      || trace.idempotencyKey !== `memory-delivery:pending:${job.id}`
      || !validSnapshotDate(trace.occurredAt)) return false
    const payload = snapshotTracePayload(trace)
    if (!payload || payload.jobId !== job.id || payload.inboundMessageId !== job.inboundMessageId
      || payload.channelAccountId !== job.channelAccountId || payload.audienceKind !== job.audienceKind
      || payload.providerAcceptance !== 'ACCEPTED_BY_LINE'
      || typeof payload.outboundMessageId !== 'string' || !payload.outboundMessageId.trim()
      || payload.receiptId !== payload.outboundMessageId
      || typeof payload.externalThreadRef !== 'string' || !payload.externalThreadRef.trim()) return false
    const inbound = messages.find(message => message?.id === job.inboundMessageId)
    const outbound = messages.find(message => message?.id === payload.outboundMessageId)
    if (!inbound || inbound.direction !== 'INBOUND' || !outbound || outbound.direction !== 'OUTBOUND'
      || inbound.conversationId !== outbound.conversationId) return false
    const conversation = conversations.find(item => item?.id === inbound.conversationId)
    return conversation?.tenantId === job.tenantId && conversation.businessId === job.businessId
      && conversation.channel === 'LINE' && conversation.channelAccountId === job.channelAccountId
      && conversation.externalThreadId === payload.externalThreadRef
  })
}

// Parents precede children for restore; reverse order is used for deletion.
export const SNAPSHOT_MODELS = [
  // @req FR-218 — agent usage reports reference nothing (installation-level, no
  // Tenant/Business/Person foreign key) and cannot be re-derived: the agent that
  // sent one ran on another machine. Measurements, no secret: exported whole.
  'programmeUsageReport',
  // @req FR-247 — deduplicated error events reference nothing (no Tenant,
  // Business or Person foreign key) and are diagnostic history, not live
  // state that would go stale. No secret: exported whole (ADR-095 D1).
  'errorEvent',
  'portfolio', 'integrationProvider', 'tenant', 'legalEntity', 'legalEntityIdentifier',
  // @req FR-194 — a legal entity's own VAT branch registrations restore after
  // it and before any Business/Branch that could reference one.
  'taxRegistrationBranch',
  'business',
  // @req FR-285 — the persisted Business agent snapshot is configuration
  // evidence. Restore it after its Tenant and Business parents; reverse
  // deletion removes it before either parent. Restoring never reapplies the
  // factory or creates a new AGENT_CONFIG_APPLIED audit event.
  'businessAgentConfig', 'branch',
  // @req FR-186 — issuer/tax/PromptPay settings are Business-owned operating
  // configuration, while the LegalEntity and Branch identity above remain the
  // authoritative seller records.  The profile and numbering sequence must
  // restore before a CommerceDocument can be recreated.
  'businessBillingProfile', 'commerceDocumentSequence',
  // @req FR-253 — immutable price results restore after their scoped rule versions.
  'pricingRuleSet', 'pricingCalculation',
  // @req FR-081 — the ingestion tables hang off a connection, so they restore after
  // it and delete before the Tenant/Business they reference. The three integration
  // metadata models were absent from this list entirely; a restore silently dropped
  // them, which the new foreign keys turn from invisible data loss into a hard error.
  'integrationConnection', 'integrationCredential', 'notionWebhookReceipt',
  // @req FR-223 — a credential's version history hangs off the credential; it holds
  // references and lifecycle metadata, never material (SEC-030), so it is exported
  // whole. The material itself (IntegrationSecretEnvelope) is excluded below.
  'integrationCredentialVersion',
  // @req FR-226 — a claim names its connection by id only (no foreign key) and holds
  // a destination hash, never material, so it is exported whole and restores after
  // the connection it names.
  'channelAccountClaim',
  'ingestionRun', 'rawExternalRecord',
  'syncCursor', 'externalEntityRef', 'deadLetterRecord',
  // @req FR-092 — translated market state is restored after its Integration
  // evidence and before downstream projections exist.
  'marketObservation',
  // A roadmap hangs off a Business, a horizon off the roadmap, and a goal off
  // both — so they restore in that order and delete in the reverse. All three,
  // plus projectGoal and roleBinding below, were absent from this list until the
  // coverage check below started deriving it from the schema.
  'businessRoadmap', 'businessRoadmapHorizon', 'businessGoal',
  'person',
  // @req FR-268 — a Key Result hangs off a goal and a Business, and (nullable)
  // off an owner Person; a check-in hangs off its Key Result and, nullable,
  // off an actor Person. Both restore after Person, above, and after
  // businessGoal on the line before it.
  'businessKeyResult', 'businessKeyResultCheckIn',
  // @req FR-269 — scorecard KPIs hang off Business; observations hang off a
  // KPI and, optionally, the Person who recorded them. Both restore after
  // their referenced Business/Person parents and before no other child here.
  'businessKpi', 'businessKpiObservation',
  // @req FR-270 — lead measures hang off Business/Goal; immutable weekly
  // values also reference an optional Person, commitments reference Business,
  // Person and an optional measure, and sessions reference Business/week.
  // Keep parents before dependent rows so portable restore preserves execution.
  'businessLeadMeasure', 'businessLeadMeasureValue', 'businessWeeklyCommitment', 'businessWigSession',
  // @req FR-248, FR-249 — route/action usage, per person; restores after Person,
  // which it references (ADR-095 D2). No secret, no Business/Tenant scope.
  'usageEvent',
  // @req FR-249, NFR-023 — the person-free rollup UsageEvent ages into. No
  // foreign key at all, so its position here is for readability, not order.
  'usageEventRollup',
  // @req FR-193 — the HR assignment record; restores after Person, Tenant,
  // Business and Branch (all above), all of which it references.
  'employment',
  'customerImportBatch', 'customerImportReviewCase', 'membership', 'roleBinding',
  // @req FR-090 — both hang off Person, so they restore after it and delete
  // before it. A snapshot that omitted them would silently drop the credential
  // a person logs in with, which is the class of loss this list exists to stop.
  // @req FR-095 — a persisted session is a child of Person and must survive a
  // portable restore; raw token material is never exported by the model.
  // @req FR-094, FR-095 — MFA factors and Passkey credentials hang off Person and must survive restore to prevent lockout.
  'session', 'personCredential', 'passwordResetToken', 'mfaFactor', 'passkeyCredential',
  // @req FR-107 — an operator grant hangs off Person; a snapshot that omitted
  // it would restore an installation with no operator (or silently drop one).
  'platformGrant',
  // @req FR-067/FR-195 — both hang off Portfolio (top of this list) and Person
  // (just above); AccessInvite (renamed from WorkspaceInvite) can also
  // reference Tenant/Business/Membership, all of which already precede this
  // position. Like passwordResetToken, an invite's raw token is never
  // exported — the model stores only the SHA-256 digest (SEC-014).
  'workspaceMembership', 'accessInvite',
  // @req FR-089 — a Team hangs off a Business (restored at the top of this list)
  // and a TeamMembership off both that Team and the Person above, so they
  // restore in this order and delete in the reverse. `projectTeam` needs
  // `project` as well and therefore waits for the next line.
  'team', 'teamMembership',
  'workspace', 'project',
  // @req FR-146, FR-057 — a LINE OA Studio account references its LINE_OA
  // connection, Business and optional private-memory Project. Those parents
  // all precede it; deleting in reverse removes the account before the Project.
  // Operating truth, not credential material: it holds no secret and is exported whole.
  'lineOaAccount',
  // @req FR-153 — a LIFF app registry row hangs off its account: design data,
  // no secret, exported whole.
  'lineOaLiffApp',
  'planImportReceipt', 'projectExecutionRun', 'projectExecutionStep', 'projectApprovalRequest', 'projectTeam', 'projectGoal', 'workstream', 'workContainer', 'workItem',
  // @req TASK-ZAI-012 — restore immutable Mission source drafts before their
  // evidence association, and after the WorkItem they name.
  'agentMissionDraft',
  'agentMissionEvidence',
  'milestone', 'gate', 'dependency', 'repository', 'projectRepository',
  'projectFile', 'fileAsset', 'fileLink',
  // @req FR-151 — a rich menu hangs off a LINE OA account (above) and its
  // versions reference the FileAsset image (just above), so both restore after
  // those and delete before them. Design data, no secret: exported whole.
  'lineOaRichMenu', 'lineOaRichMenuVersion',
  // @req FR-152 — a publish job references its account, menu and version, so it
  // restores after all three. Operational state only (stage, status, the
  // external richMenuId); it holds no token, so it is exported whole.
  'lineOaRichMenuJob',
  // @req FR-159, FR-158, FR-160 — preserve Marketing evidence after its PM and scope parents.
  // @tested tests/integration/marketing-backup.test.js
  'marketingPlan', 'marketingPlanVersion', 'marketingReview', 'marketingDecision', 'marketingHandoff', 'marketingInitiative',
  'marketingContentBrief', 'marketingContentVersion', 'marketingContentReview', 'marketingContentDecision',
  // @req FR-185 — restore planning identities before their immutable revisions.
  'marketingBroadcastIntent', 'marketingBroadcastIntentVersion',
  // @req FR-161 — Business-scoped Marketing intake is recoverable request
  // evidence; owner-domain PM/CRM/Commerce rows remain in their own tables.
  'marketingOperationsIntake',
  // @req FR-154, FR-155 — the Inventory domain hangs off Tenant and Business
  // (top of this list). Catalogue parents first — category, family and factory
  // before the master that references them, the master before its products,
  // products before the bundle items, lots and serial units that reference
  // them, and the ledger last because a movement names a lot and a serial
  // unit. Deletion is the reverse. Design and operating data, no secret:
  // exported whole.
  'inventoryCategory', 'productFamily', 'factory', 'productMaster', 'product',
  // @req FR-203, FR-204 — an identifier and a unit conversion hang off one
  // product and nothing hangs off them, so both restore right after `product`
  // and delete right before it. Catalogue attributes, no secret: exported whole.
  'productIdentifier', 'productUnitConversion',
  // @req FR-208 — a catalogue intake references only its Tenant and Business
  // (the SKUs it created are named inside its JSON, never by foreign key), so
  // it restores with the catalogue and deletes before its scope parents. A
  // preview and its result are evidence, no secret: exported whole.
  'inventoryCatalogIntake',
  'productBundle', 'productBundleItem',
  // @req FR-156 — a recipe hangs off its output product and its lines off the
  // recipe and the component products, so both restore after `product`.
  'productRecipe', 'productRecipeLine',
  // @req FR-174 — a location hangs off its Business only, and every located
  // movement names it, so it restores BEFORE the ledger and deletes after it.
  'warehouseLocation',
  'productLot', 'serialUnit', 'stockMovement',
  // @req FR-184 — the lock-only revision follows the append-only ledger, and
  // the durable preview/result follows the fence. Reverse deletion removes
  // stocktake evidence before its fence and ledger parents.
  'inventoryLedgerFence', 'inventoryStocktake',
  // @req FR-176, FR-177, FR-180 — work orders and reservations reference
  // products, recipes and locations, all above, and nothing references them, so
  // they restore last of the Inventory block. They hold intent and progress,
  // never a quantity the ledger also holds; no secret, exported whole.
  'customizationWorkOrder', 'kittingWorkOrder', 'stockReservation',
  'externalRef', 'externalIdentity', 'channelIdentity', 'identityLinkToken',
  'pipelineRun', 'pipelineStep', 'pipelineEventReceipt', 'pipelineRecordEvent', 'pipelineReconciliation', 'pipelineGateDecision',
  // @req FR-110 — the evidence importer's per-scope cursor into GKS's export
  // (ADR-068 D2). No relation to any row here — its scope columns are GKS's
  // KnowledgeScope, not foreign keys — so it restores anywhere after the
  // ledger it feeds; a lost cursor only replays a page the receiver's
  // idempotency already makes harmless. Bookkeeping, no secret: exported whole.
  'knowledgeEvidenceCursor',
  // @req FR-109, FR-110 — restore versioned lineage after RawExternalRecord,
  // then the pre-Stage 1 intent, durable occurrences, attempt outbox, terminal
  // evidence and publication proof. Intent and occurrence rows deliberately
  // carry no foreign keys to pipeline data, so this order is a restore/delete
  // convention rather than a database constraint.
  // @req FR-173 — restore corpus parents before sources, jobs and immutable generations.
  'knowledgeCorpus', 'knowledgeSource', 'knowledgeIngestion', 'knowledgeCorpusGeneration',
  'knowledgeRawArtifact', 'knowledgeArtifactStorage', 'knowledgeArtifactOperation', 'knowledgeParsedArtifact', 'knowledgeChunk',
  'genesisRag17IngestionIntent', 'genesisRag17SourceMention',
  'genesisRag17Batch', 'genesisRag17StageEvidence', 'genesisRag17PublicationReceipt', 'genesisRag17EvidenceCursor',
  // @req FR-100 — a SoT decision hangs off Tenant (and optionally Business),
  // so it restores after them and deletes before them, alongside the pipeline
  // evidence it gates.
  'sotDecision',
  // @req FR-102 — a data-plane key hangs off Tenant only; like session/
  // personCredential above, only its hash restores, never the raw secret,
  // which the model never persists in the first place.
  'sotDataPlaneKey',
  // @req FR-106 — the Enterprise API key hangs off Tenant only; same rule as
  // sotDataPlaneKey above: only its hash restores, never the raw secret,
  // which the model never persists in the first place.
  'apiAccessKey',
  // @req FR-230 — a Tenant's retention override hangs off Tenant only, no
  // secret and no PII (a data class name and a day count).
  'tenantRetentionOverride',
  'customer', 'customerImportProvenance', 'customerImportReviewDecision',
  // @req SEC-034 — a Customer's chat evidence archive legal holds hang off
  // Customer (and the OWNER Person who recorded them, both above), so they
  // restore right after Customer and delete right before it. Business data —
  // a dispute reason and an end date, no key and no file reference — unlike
  // CustomerArchiveKey/ArchiveManifest below, which stay excluded.
  'customerLegalHold',
  // @req FR-022 — a Customer's retention consents hang off Customer and the
  // recording Person, same position and reasoning as customerLegalHold: a
  // business record (who agreed, who recorded it, when, revoked when), no key.
  'customerRetentionConsent',
  'conversation',
  // @req FR-026 — Agent approval requests retain their exact requester,
  // target and lifecycle evidence in portable recovery; votes restore after
  // their request and notifications after their decision.
  'agentApprovalRequest', 'agentApprovalDecision', 'agentApprovalNotification',
  // @req FR-243 — a session hangs off Conversation and Message/ConversationEvent
  // point at it, so it restores between them. Ids, counts and times, no content.
  'conversationSession', 'message',
  // @req FR-229 — an attachment hangs off Message, an event off Conversation;
  // both restore after their parent above and delete before it in reverse.
  // Media reference and bounded event metadata, no secret and no bytes.
  'messageAttachment', 'conversationEvent',
  // @req FR-245 — INCLUDED, not excluded like credential material (ADR-093
  // D4, SEC-034). `CustomerArchiveKey.wrappedDek` is ciphertext, exportable
  // for the same reason `integrationCredentialVersion` and `mfaFactor` above
  // are: the key-encryption key that could open it (ZURI_ARCHIVE_KEK) is
  // never part of any snapshot, so the row alone grants no decrypt capability
  // either way. Unlike a credential, though, a randomly generated archive key
  // has NO re-entry path — excluding it would let a routine restore silently
  // and permanently destroy access to retained dispute evidence, the same
  // failure mode `mfaFactor`'s own comment above exists to prevent ("must
  // survive restore to prevent lockout"). `ArchiveManifest` restores
  // alongside it for a sharper reason than "it is recoverable": without its
  // rows, `chat-evidence-retrieval-service.js` has no manifest to enumerate
  // at all — it finds archive files strictly by walking `archiveManifest`
  // rows per Tenant, so losing this table makes every archived message
  // undiscoverable even when the files themselves are intact on disk (or
  // brought back by the ADR-093 D8 offline copy). Neither model has a Prisma
  // `@relation` to Tenant/Customer, so restore order here is a convention,
  // not a constraint the database enforces — this position (after `customer`,
  // `conversation` and `message`, above) keeps it truthful anyway.
  'customerArchiveKey', 'archiveManifest',
  // @req FR-022, SEC-034 — a legal hold's re-seal key (ADR-093 1.2.0): included
  // for exactly customerArchiveKey's reason — wrapped ciphertext whose KEK is
  // never in a snapshot, and a random data key with no re-entry path.
  'legalHoldArchiveKey',
  // @req FR-161 — a sales task hangs off Business, Person (assignee) and
  // optionally Customer and Conversation, so it restores after all of them.
  // Operating data, no secret: exported whole.
  'salesTask',
  // @req FR-236 — a knowledge candidate hangs off Tenant, Business and
  // optionally Conversation, so it restores after all of them. `sourceRefJson`
  // names only internal ids (Conversation.id, Message.id) — no LINE identity,
  // no secret. `admittedSourceId`/`admittedIngestionId` are references into
  // the knowledge admission rows above, restored before this line.
  'knowledgeCandidate',
  // @req FR-166, FR-163 — an order hangs off Business, Customer and
  // Conversation, its lines off the order and Product, a payment off the order
  // and the slip FileAsset — all restored above this line, so these restore
  // here and delete in the reverse. Money and slip references, no secret.
  'salesOrder', 'salesOrderLine', 'payment',
  // @req FR-186 — issued documents are immutable evidence.  Their order and
  // branch parents are above, so restore them after payments and before the
  // audit stream; requestHash and sequenceNumber preserve idempotency and the
  // next number after recovery.
  'commerceDocument',
  // @req FR-164, FR-165 — a supplier hangs off Tenant and Business, a purchase
  // order off the supplier, its lines off the order and Product, a goods
  // receipt off the order and its lines off the receipt and the order lines —
  // parents first, so these restore here and delete in the reverse. A receipt's
  // optional locked-FX parent must precede the receipt. Contact and cost data,
  // no secret: exported whole.
  'supplier', 'purchaseOrder', 'purchaseOrderLine', 'supplierCostSheet', 'goodsReceipt', 'goodsReceiptLine',
  // @spec ZAI:PROPOSAL-SMARTGIFT-COST-QUOTE-ENGINE-20260913; TASK-ZAI-053 —
  // a supplier cost-sheet version references Supplier and Business; its
  // confirmed lines reference Product and the sheet, so both follow parents.
  'supplierCostLine',
  // Its account and inbound Message must both exist before restoring the ledger.
  'lineConversationJob',
  'agentTraceEvent', 'memoryProjectionReceipt',
  // @req FR-277 — diagnostic-only shadow-compare rows (ADR-090 Phase 3,
  // TASK-ZAI-095). No relation is declared (matching agentTraceEvent's own
  // convention), so ordering relative to it is not load-bearing; exported
  // whole, no secret — the same answer text the primary path already sent.
  'lineGroundingShadowComparison',
  // @req FR-127 — analyses are derived children of Conversation and must travel
  // with it so an export/import round trip does not silently lose CRM context.
  'conversationAnalysis', 'auditEvent',
  // @req FR-309 — booking, floor and seating records (ADR-130) hang off
  // Business, Branch and Person (above). Parents first; BookableResource is also
  // ordered parents-first within itself (restoreOrder below). DisplayDevice is excluded.
  'bookableResource', 'serviceHours', 'reservation', 'queueTicket',
  'floorPlan', 'floorPlanVersion', 'floor', 'floorLayer', 'floorElement',
  'tableSession', 'resourceAllocation', 'resourceBlock', 'floorStaffAssignment',
  // @req FR-315, FR-316 — shift settings, shifts and time punches (ADR-132) hang
  // off Business, Branch, Person and Employment. Parents first; a correction
  // punch restores after the one it replaces (restoreOrder below).
  'shiftPolicy', 'staffWorkProfile', 'workPosition', 'shiftTemplate', 'shift', 'timePunch',
  // @req FR-133, FR-134, FR-135, FR-136 — Asset truth and its evidence,
  // reference, temporal and calculation history are one recoverable unit.
  // Parent rows precede children for restore; reverse deletion preserves FKs.
  'assetIntake', 'assetLot', 'registeredAsset', 'assetEvidence', 'assetProcurementRef',
  'assetResponsibility', 'assetLocationHistory', 'assetProjectAllocation', 'assetDepreciationCandidate',
  // @req FR-252 — protected family; ordinary replacement always skips it.
  // Offline clean-target recovery inserts these only after all legacy parents.
  'governanceSnapshot', 'projectFeature', 'featureContribution', 'featureWorkLink',
  'requirementBinding', 'projectFeatureMutationReceipt',
]

/**
 * Models deliberately outside the snapshot, each with the reason it is not
 * restorable. `scripts/doc-preflight.mjs` derives the expected set from
 * `prisma/schema.prisma` and accepts a model only if it appears in
 * SNAPSHOT_MODELS or here — a name with no reason is not an exclusion, it is
 * the omission this pair exists to stop.
 *
 * RCA: .brain/rca/2026-08-18-snapshot-model-list-drifted-from-the-schema.md
 */
export const SNAPSHOT_EXCLUDED_MODELS = {
  officeDesignRegistry: 'Legacy JSON export/restore refuses while Office design custody exists; use consistent whole-database custody until a supported design recovery format is qualified.',
  officeDesignIdentity: 'Retained scoped crosswalk: legacy JSON export/restore refuses rather than omit or delete its stable internal IDs.',
  officeDesignRevision: 'Immutable design revisions: legacy JSON export/restore refuses rather than lose the original graph or attribution.',
  officeDesignBlob: 'Exact GLB bytes require complete design recovery; legacy JSON export/restore refuses while registry data exists.',
  officeDesignImportReceipt: 'Committed mappings/audit linkage are retained custody; legacy JSON export/restore refuses rather than mint replacement identities.',
  // @req FR-292, FR-293 — target-local custody cannot be exported as authority.
  managedBlobRecoveryOperation: 'Private recovery custody/results remain installation-local; active recovery is not enabled before supported transfer qualification.',
  managedBlobRecoveryInstallationFence: 'Installation exclusion/generation and quota accounting are never snapshot-replaced or imported.',
  managedBlobBackupTransferJob: 'Transfer actor, job, spool, lease and result custody is installation-local and never imported as authority.',
  managedBlobBackupTransferEntry: 'Per-object transfer intents and receipts are target-local; snapshot replacement cannot attach provider refs from portable state.',
  // @req FR-235 — owner-approved public product fields are security authority.
  // @tested tests/integration/line-stock-policy-backup.test.js
  lineProductDisclosurePolicy:
    'Customer product-field disclosure authority is never exported or replayed by portable recovery. ' +
    'Restoring Business/account/Product parents cascades these grants; the installation starts OFF ' +
    'until a current Business OWNER previews and approves a new source-bound policy.',
  // @req FR-291 — disclosure is security authority, not portable business data.
  // @tested tests/integration/line-stock-policy-backup.test.js
  lineStockDisclosurePolicy:
    'Customer stock disclosure authority is never exported or replayed by legacy JSON recovery. ' +
    'The full restore deletes/recreates its Business/account/Product parents, cascading these grants; ' +
    'the restored installation starts OFF until a Business OWNER explicitly enables a new policy.',

  marketingReportPolicy:
    'FR-281 machine policy is retained custody. Legacy JSON export/import refuses when any report policy, binding or evidence exists; use a separately authorized consistent whole-database backup.',
  marketingReportBinding:
    'FR-281 report-only credential hashes and revocation history cannot be recreated by legacy JSON. Nonempty export/import/replacement fails closed; whole-database custody preserves this row.',
  marketingExternalReport:
    'FR-282/FR-283 immutable reported evidence, receipt and audit linkage must be retained at least 90 days. Legacy JSON operations refuse instead of omitting, deleting or rewriting this evidence.',
  lineOaWorkerCheckpoint:
    'FR-190 / ADR-105 operational scheduling checkpoints are disposable coordination state, not business evidence. ' +
    'They are recreated with an expired lease after restore so a snapshot can never restore a live worker claimant.',
  pluginInstallation:
    'FR-123 first-party plugin installation bindings are security state, not business data. A restore clears ' +
    'them, so a recovered installation requires explicit plugin re-registration rather than inheriting a ' +
    'binding whose owner may no longer hold the authority it was granted under (ADR-052).',
  pluginAuthorizationCode:
    'FR-123 one-time authorization codes are short-lived credential material with a 60-second life. They are ' +
    'never exported or restored, so a recovery can never reopen a code-exchange window that had already closed.',
  pluginSession:
    'FR-123 opaque bearer sessions are credentials. They are never exported or restored, so a restore cannot ' +
    'carry an old plugin session forward past the revocation or expiry that ended it.',
  edgeDeviceCredential:
    'FR-144 edge device credentials are credential material — a SHA-256 lookup hash bound to one Business. ' +
    'They are never exported or restored, so a recovery cannot resurrect a key that was revoked, and a ' +
    'restored installation pairs its devices again under the authority that holds it then (SEC-025).',
  assetExtractionJob:
    'FR-143 extraction jobs are in-flight work, not business truth: a queued job names a device lease that ' +
    'expired the moment the installation stopped, and the candidate a completed one produced already lives ' +
    'on AssetEvidence.extractionJson, which IS exported. Restoring the queue would hand a device work whose ' +
    'result the restore already carries.',
  harnessCredential:
    'FR-220 agent harness credentials are credential material — a SHA-256 lookup hash bound to one Person and ' +
    'installation. They are never exported or restored, so a recovery cannot resurrect a revoked device, and ' +
    'each harness pairs again under the authority that holds it then (ADR-087 D3).',
  // @req FR-301 — the PIN hash is credential material, and the setting is the
  // control it protects; neither is portable.
  // @req FR-316 — tablet token and activation code hashes are credential material.
  clockDevice:
    'FR-316 clock tablet token hashes are credential material. They are never exported or restored; ' +
    'a restored installation enrolls its tablets again.',
  staffPinActivation:
    'FR-316 one-time PIN activation codes are short-lived credential material. They are never exported or restored.',
  staffPosPin:
    'FR-301 screen-lock PIN hashes are credential material. They are never exported or restored, so a recovery ' +
    'cannot resurrect a PIN that was replaced; staff set a new PIN after a restore.',
  counterLockSetting:
    'FR-301 screen-lock settings are a security control tied to those PINs. They are not exported; a restored ' +
    'installation starts with the lock off until a current Business OWNER enables it (ADR-127).',
  displayDevice:
    'ADR-130 display pairing and device token hashes are credential material. They are never exported or restored; ' +
    'a restored installation pairs its queue displays again.',
  rateLimitBucket:
    'FR-224 rate-limit counters are ephemeral request accounting, not business data. A restore starts every ' +
    'window empty; carrying counts across installations would refuse or admit requests on another deployment’s traffic.',
  integrationSecretEnvelope:
    'FR-223 envelope-store ciphertext is credential material (SEC-030, ADR-089 D1). It is never exported: a ' +
    'snapshot carries credential references and version history only, a restored credential must be entered ' +
    'again (REENTRY_REQUIRED), and the key-encryption key that could open it is never part of any export.',
  notionOAuthState:
    'FR-273 OAuth state is a short-lived anti-forgery capability. It is never exported or restored, so a ' +
    'recovery cannot reopen an already-used authorization callback.',
  notionWebhookVerificationToken:
    'FR-274 webhook verification material is encrypted credential material. It is never exported or restored; ' +
    'a recovered installation must recreate and verify its Notion webhook subscription (ADR-109 D3).',
  localWorkspaceMount:
    'Device-local mount paths. Deleted explicitly before the sweep and never restored: a mount names a ' +
    'filesystem on one machine, so carrying it into another installation would point at a path that does ' +
    'not exist there (SEC-007).',
}

// @req FR-309 — a resource tree restores parents before children (self foreign key).
export function parentsFirst(rows, parentKey = 'parentResourceId') {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const ordered = []
  const placed = new Set()
  const place = (row) => {
    if (!row || placed.has(row.id)) return
    placed.add(row.id)
    place(byId.get(row[parentKey]))
    ordered.push(row)
  }
  rows.forEach(place)
  return ordered
}

function localAssets(snapshot) {
  return (snapshot?.tables?.fileAsset || []).filter((asset) => asset.storageKind === 'LOCAL_FILE' && asset.relativePath)
}

function contentManifest(snapshot) {
  return Array.isArray(snapshot?.fileContentManifest) ? snapshot.fileContentManifest : []
}

const KNOWLEDGE_ADMISSION_TABLES = ['knowledgeCorpus', 'knowledgeSource', 'knowledgeIngestion', 'knowledgeCorpusGeneration']

// These tables contain evidence that cannot be re-derived after a restore.
// They are deliberately a small compatibility boundary rather than a second
// copy of the whole snapshot list: a same-version legacy snapshot may predate
// these arrays, but treating their absence as an intentional empty table can
// permanently strand archive files or erase retained usage totals.
// @req FR-022, SEC-034 — `legalHoldArchiveKey` (ADR-093 1.2.0) joins the family:
// a restore from a snapshot without it would silently delete every live hold key,
// i.e. crypto-shred retained dispute evidence. It is optional for a snapshot
// that predates it only while the installation holds no hold key.
const ARCHIVE_RECOVERY_TABLES = Object.freeze(['customerArchiveKey', 'archiveManifest', 'legalHoldArchiveKey'])
const USAGE_ROLLUP_RECOVERY_TABLE = 'usageEventRollup'
const PRICING_RECOVERY_TABLES = Object.freeze(['pricingRuleSet', 'pricingCalculation'])
export const PRICING_RECOVERY_MANIFEST_VERSION = 'pricing-recovery.v1'

function snapshotTableState(tables, model) {
  if (!tables || !Object.prototype.hasOwnProperty.call(tables, model)) return 'MISSING'
  return Array.isArray(tables[model]) ? 'PRESENT' : 'MALFORMED'
}

function isSnapshotObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function snapshotDateMillis(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime()
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed.getTime()
}

/** A self-FK cannot rely on insertion order or table-wide DELETE ordering. */
function pricingRuleRestoreRows(rows, errors) {
  const byId = new Map(), children = new Map(), pending = new Map()
  for (const row of rows) {
    if (!isSnapshotObject(row) || typeof row.id !== 'string' || !row.id.trim()) { errors.push('Pricing rule has no valid identity'); continue }
    if (!Object.hasOwn(row, 'sourceRuleSetId')) errors.push(`Pricing rule ${row.id} omits sourceRuleSetId lineage`)
    if (byId.has(row.id)) errors.push(`Pricing rules reuse id ${row.id}`)
    byId.set(row.id, row)
  }
  for (const row of byId.values()) {
    const parentId = row.sourceRuleSetId
    if (parentId !== null && parentId !== undefined) {
      const parent = byId.get(parentId)
      if (!parent) errors.push(`Pricing rule ${row.id} references missing sourceRuleSetId ${parentId}`)
      else if (parent.tenantId !== row.tenantId || parent.businessId !== row.businessId) errors.push(`Pricing rule ${row.id} source crosses Business/Tenant scope`)
      const siblings = children.get(parentId) || []
      siblings.push(row.id); children.set(parentId, siblings)
      pending.set(row.id, 1)
    } else pending.set(row.id, 0)
  }
  const queue = [...byId.keys()].filter((id) => pending.get(id) === 0).sort(), ordered = []
  for (let index = 0; index < queue.length; index += 1) {
    const id = queue[index]; ordered.push(byId.get(id))
    for (const child of (children.get(id) || []).sort()) { pending.set(child, 0); queue.push(child) }
  }
  if (ordered.length !== byId.size) errors.push('Pricing rule derivation contains a cycle or unresolved source')
  return ordered
}

function pricingRecovery(snapshot) {
  const tables = snapshot?.tables || {}, manifest = snapshot?.pricingRecovery
  const result = { status: 'AVAILABLE', errors: [], warnings: [], ruleRows: [] }
  const states = PRICING_RECOVERY_TABLES.map((model) => snapshotTableState(tables, model))
  if (manifest !== undefined && (!isSnapshotObject(manifest) || manifest.schemaVersion !== PRICING_RECOVERY_MANIFEST_VERSION || !Array.isArray(manifest.requiredTables) || JSON.stringify([...manifest.requiredTables].sort()) !== JSON.stringify([...PRICING_RECOVERY_TABLES].sort()))) result.errors.push('Pricing recovery manifest is invalid')
  if (states.every((state) => state === 'MISSING') && manifest === undefined) {
    result.status = 'UNAVAILABLE'
    result.warnings.push('PRICING_RECOVERY_UNAVAILABLE: snapshot has no pricingRuleSet/pricingCalculation arrays')
    return result
  }
  PRICING_RECOVERY_TABLES.forEach((model, index) => { if (states[index] !== 'PRESENT') result.errors.push(`Pricing recovery requires ${model} array; partial or malformed evidence is not restorable`) })
  if (result.errors.length) return { ...result, status: 'INVALID' }
  const businesses = new Map((Array.isArray(tables.business) ? tables.business : []).filter(isSnapshotObject).map((row) => [row.id, row]))
  const tenants = new Set((Array.isArray(tables.tenant) ? tables.tenant : []).filter(isSnapshotObject).map((row) => row.id))
  const scoped = (row, label) => {
    if (!isSnapshotObject(row)) { result.errors.push(`Pricing ${label} is not an object`); return false }
    const business = businesses.get(row.businessId)
    if (!business || !tenants.has(row.tenantId) || business.tenantId !== row.tenantId) result.errors.push(`Pricing ${label} ${row.id} has inconsistent Business/Tenant references`)
    return true
  }
  const readJson = (row, field, hashField) => {
    try {
      if (typeof row[field] !== 'string' || row[field].length > 100000) throw new Error('Invalid JSON')
      const parsed = JSON.parse(row[field])
      if (!isSnapshotObject(parsed) || (hashField && pricingHash(parsed) !== row[hashField])) throw new Error('Hash mismatch')
      return parsed
    } catch { result.errors.push(`Pricing ${row.id} has invalid ${field} or hash`); return null }
  }
  for (const row of tables.pricingRuleSet) {
    if (!scoped(row, 'rule')) continue
    if (!['DRAFT', 'APPROVED', 'REVOKED'].includes(row.status) || !Number.isInteger(row.version) || row.version < 1) result.errors.push(`Pricing rule ${row.id} has invalid lifecycle/version`)
    readJson(row, 'rulesJson', 'rulesHash')
  }
  result.ruleRows = pricingRuleRestoreRows(tables.pricingRuleSet, result.errors)
  const rules = new Map(result.ruleRows.map((row) => [row.id, row])), ids = new Set(), keys = new Set()
  for (const row of tables.pricingCalculation) {
    if (!scoped(row, 'calculation')) continue
    if (typeof row.id !== 'string' || !row.id.trim() || ids.has(row.id)) result.errors.push(`Pricing calculations reuse or omit id ${row.id}`)
    ids.add(row.id)
    const rule = rules.get(row.ruleSetId)
    if (!rule || rule.tenantId !== row.tenantId || rule.businessId !== row.businessId) result.errors.push(`Pricing calculation ${row.id} rule reference is missing or crosses Business/Tenant scope`)
    if (!Number.isInteger(row.ruleVersion) || row.ruleVersion < 1 || (rule && row.ruleVersion > rule.version)) result.errors.push(`Pricing calculation ${row.id} has invalid pinned rule version`)
    const key = JSON.stringify([row.businessId, row.idempotencyKey])
    if (typeof row.idempotencyKey !== 'string' || !row.idempotencyKey.trim() || keys.has(key)) result.errors.push(`Pricing calculations reuse or omit idempotency key ${key}`)
    keys.add(key)
    readJson(row, 'rulesJson', 'rulesHash'); readJson(row, 'inputJson', 'inputHash')
    const output = readJson(row, 'resultJson')
    if (output && (output.ruleHash !== row.rulesHash || output.inputHash !== row.inputHash || output.evaluatorVersion !== row.evaluatorVersion)) result.errors.push(`Pricing calculation ${row.id} output lineage is inconsistent`)
  }
  if (result.errors.length) result.status = 'INVALID'
  return result
}

/**
 * Validate and order the ArchiveManifest self-FK before the restore can delete
 * anything. Prisma's `previousManifestId` is a real FK even though the rows
 * intentionally have no Tenant relation. A plain `findMany()` order is not a
 * restore contract, so the input is topologically sorted here.
 */
function archiveManifestRestoreRows(rows, result) {
  const byId = new Map()
  for (const row of rows) {
    const label = row?.id || '<unknown>'
    if (!isSnapshotObject(row)) {
      result.errors.push(`Archive manifest ${label} is not an object`)
      continue
    }
    if (typeof row.id !== 'string' || !row.id.trim()) {
      result.errors.push(`Archive manifest ${label} has no valid id`)
      continue
    }
    if (byId.has(row.id)) result.errors.push(`Archive manifest reuses id ${row.id}`)
    if (typeof row.tenantId !== 'string' || !row.tenantId.trim()) result.errors.push(`Archive manifest ${row.id} has no valid tenantId`)
    for (const field of ['runId', 'filePath', 'fileSha256', 'messageIdListHash', 'manifestHash']) {
      if (typeof row[field] !== 'string' || !row[field].trim()) result.errors.push(`Archive manifest ${row.id} has no valid ${field}`)
    }
    if (!Number.isInteger(row.messageCount) || row.messageCount < 0) result.errors.push(`Archive manifest ${row.id} has an invalid messageCount`)
    if (!Object.prototype.hasOwnProperty.call(row, 'previousManifestId')) result.errors.push(`Archive manifest ${row.id} is missing previousManifestId`)
    if (!Object.prototype.hasOwnProperty.call(row, 'previousManifestHash')) result.errors.push(`Archive manifest ${row.id} is missing previousManifestHash`)
    if (row.previousManifestHash !== null && row.previousManifestHash !== undefined
      && (typeof row.previousManifestHash !== 'string' || !row.previousManifestHash.trim())) {
      result.errors.push(`Archive manifest ${row.id} has an invalid previousManifestHash`)
    }
    if (snapshotDateMillis(row.createdAt) === null) result.errors.push(`Archive manifest ${row.id} has an invalid createdAt`)
    if (typeof row.manifestHash === 'string' && computeManifestHash(row) !== row.manifestHash) {
      result.errors.push(`Archive manifest ${row.id} is not self-consistent`)
    }
    byId.set(row.id, row)
  }

  const children = new Map()
  const rowsByTenant = new Map()
  for (const row of byId.values()) {
    const rowsForTenant = rowsByTenant.get(row.tenantId) || []
    rowsForTenant.push(row)
    rowsByTenant.set(row.tenantId, rowsForTenant)
  }
  for (const row of byId.values()) {
    const previousId = row.previousManifestId
    if (previousId === null || previousId === undefined) {
      if (row.previousManifestHash !== null && row.previousManifestHash !== undefined) {
        result.errors.push(`Archive manifest root ${row.id} has a predecessor hash`)
      }
      continue
    }
    if (typeof previousId !== 'string' || !previousId.trim()) {
      result.errors.push(`Archive manifest ${row.id} has an invalid previousManifestId`)
      continue
    }
    if (previousId === row.id) {
      result.errors.push(`Archive manifest ${row.id} points to itself`)
      continue
    }
    const previous = byId.get(previousId)
    if (!previous) {
      result.errors.push(`Archive manifest ${row.id} references missing predecessor ${previousId}`)
      continue
    }
    if (previous.tenantId !== row.tenantId) {
      result.errors.push(`Archive manifest ${row.id} references a predecessor from another Tenant`)
      continue
    }
    if (row.previousManifestHash !== previous.manifestHash) {
      result.errors.push(`Archive manifest ${row.id} predecessor hash does not match ${previous.id}`)
      continue
    }
    if (!children.has(previousId)) children.set(previousId, [])
    children.get(previousId).push(row)
  }
  for (const [tenantId, rowsForTenant] of rowsByTenant) {
    const rootsForTenant = rowsForTenant.filter((row) => row.previousManifestId === null || row.previousManifestId === undefined)
    if (rootsForTenant.length !== 1) {
      result.errors.push(`Archive manifest Tenant ${tenantId} must have exactly one root (found ${rootsForTenant.length})`)
    }
    for (const row of rowsForTenant) {
      const successors = children.get(row.id) || []
      if (successors.length > 1) result.errors.push(`Archive manifest ${row.id} has multiple successors`)
    }
  }
  if (result.errors.length) return []

  const compareRows = (left, right) => {
    const leftTime = snapshotDateMillis(left.createdAt) ?? 0
    const rightTime = snapshotDateMillis(right.createdAt) ?? 0
    if (leftTime !== rightTime) return leftTime - rightTime
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0
  }
  const roots = [...byId.values()].filter((row) => row.previousManifestId === null || row.previousManifestId === undefined).sort(compareRows)
  const ordered = []
  const queue = [...roots]
  while (queue.length) {
    queue.sort(compareRows)
    const row = queue.shift()
    ordered.push(row)
    for (const child of (children.get(row.id) || []).sort(compareRows)) queue.push(child)
  }
  if (ordered.length !== byId.size) {
    result.errors.push('Archive manifest chain contains a cycle')
    return []
  }

  // The writer's chain is chronological. Keep that invariant so an imported
  // chain remains compatible with older readers that enumerate by createdAt;
  // equal timestamps are valid and are followed by previousManifestId rather
  // than rejected by an arbitrary UUID tie-breaker.
  for (const rowsForTenant of rowsByTenant.values()) {
    const chain = []
    let current = rowsForTenant.find((row) => row.previousManifestId === null || row.previousManifestId === undefined)
    while (current) {
      chain.push(current)
      current = (children.get(current.id) || [])[0]
    }
    for (let index = 1; index < chain.length; index += 1) {
      if (snapshotDateMillis(chain[index - 1].createdAt) > snapshotDateMillis(chain[index].createdAt)) {
        result.errors.push('Archive manifest chain order is incompatible with chronological verification')
        break
      }
    }
  }
  if (result.errors.length) return []
  return ordered
}

function tenantRetentionOverrideRecovery(snapshot) {
  const tables = snapshot?.tables || {}
  const state = snapshotTableState(tables, 'tenantRetentionOverride')
  const result = { status: state === 'MISSING' ? 'UNAVAILABLE' : 'AVAILABLE', errors: [] }
  if (state === 'MISSING') return result
  if (state === 'MALFORMED') {
    result.status = 'INVALID'
    result.errors.push('Retention override snapshot tenantRetentionOverride must be an array')
    return result
  }

  const keys = new Set()
  for (const [index, row] of tables.tenantRetentionOverride.entries()) {
    const label = row?.id || `row ${index + 1}`
    if (!isSnapshotObject(row)) {
      result.errors.push(`Retention override ${label} is not an object`)
      continue
    }
    if (typeof row.tenantId !== 'string' || !row.tenantId.trim()) {
      result.errors.push(`Retention override ${label} has no valid tenantId`)
    }
    if (!RETENTION_DATA_CLASSES.includes(row.dataClass)) {
      result.errors.push(`Retention override ${label} has an unknown dataClass`)
    } else if (!Number.isSafeInteger(row.windowDays) || row.windowDays < 1
      || row.windowDays > RETENTION_DEFAULT_WINDOW_DAYS[row.dataClass]) {
      result.errors.push(`Retention override ${label} has an invalid windowDays`)
    }
    const key = JSON.stringify([row.tenantId, row.dataClass])
    if (keys.has(key)) result.errors.push(`Retention overrides reuse Tenant/dataClass ${key}`)
    keys.add(key)
  }
  if (result.errors.length) result.status = 'INVALID'
  return result
}

function archiveRecovery(snapshot) {
  const tables = snapshot?.tables || {}
  const result = { status: 'AVAILABLE', manifestVersion: null, errors: [], warnings: [], manifestRows: [] }
  const keyState = snapshotTableState(tables, ARCHIVE_RECOVERY_TABLES[0])
  const manifestState = snapshotTableState(tables, ARCHIVE_RECOVERY_TABLES[1])
  if (keyState === 'MALFORMED' || manifestState === 'MALFORMED') {
    result.status = 'INVALID'
    if (keyState === 'MALFORMED') result.errors.push('Archive recovery snapshot customerArchiveKey must be an array')
    if (manifestState === 'MALFORMED') result.errors.push('Archive recovery snapshot archiveManifest must be an array')
    return result
  }
  const holdKeyState = snapshotTableState(tables, ARCHIVE_RECOVERY_TABLES[2])
  if (holdKeyState === 'MALFORMED') {
    result.status = 'INVALID'
    result.errors.push('Archive recovery snapshot legalHoldArchiveKey must be an array')
    return result
  }
  const keyPresent = keyState === 'PRESENT'
  const manifestPresent = manifestState === 'PRESENT'
  // An empty hold-key array carries no evidence, so it never makes a family partial.
  if (holdKeyState === 'PRESENT' && tables.legalHoldArchiveKey.length > 0 && !(keyPresent && manifestPresent)) {
    result.status = 'INVALID'
    result.errors.push('Archive recovery snapshot has a partial archive family; legalHoldArchiveKey requires customerArchiveKey and archiveManifest')
    return result
  }
  result.holdKeysMissing = holdKeyState === 'MISSING'
  if (keyPresent !== manifestPresent) {
    result.status = 'INVALID'
    result.errors.push('Archive recovery snapshot has a partial archive family; customerArchiveKey and archiveManifest must be present together')
    return result
  }
  if (!keyPresent) {
    result.status = 'UNAVAILABLE'
    result.warnings.push('CHAT_EVIDENCE_ARCHIVE_RECOVERY_UNAVAILABLE: snapshot has no customerArchiveKey/archiveManifest arrays')
    return result
  }
  const archiveKeyCustomers = new Set()
  for (const row of tables.customerArchiveKey) {
    const label = row?.id || '<unknown>'
    if (!isSnapshotObject(row)) {
      result.errors.push(`Archive key ${label} is not an object`)
      continue
    }
    for (const field of ['id', 'tenantId', 'customerId', 'kekId', 'wrappedDek']) {
      if (typeof row[field] !== 'string' || !row[field].trim()) result.errors.push(`Archive key ${label} has no valid ${field}`)
    }
    if (archiveKeyCustomers.has(row.customerId)) result.errors.push(`Archive keys reuse customerId ${row.customerId}`)
    archiveKeyCustomers.add(row.customerId)
  }
  if (holdKeyState === 'PRESENT') {
    const holds = new Set()
    for (const row of tables.legalHoldArchiveKey) {
      const label = row?.id || '<unknown>'
      if (!isSnapshotObject(row)) {
        result.errors.push(`Legal hold archive key ${label} is not an object`)
        continue
      }
      for (const field of ['id', 'tenantId', 'legalHoldId', 'heldCustomerId', 'kekId', 'wrappedDek']) {
        if (typeof row[field] !== 'string' || !row[field].trim()) result.errors.push(`Legal hold archive key ${label} has no valid ${field}`)
      }
      if (holds.has(row.legalHoldId)) result.errors.push(`Legal hold archive keys reuse legalHoldId ${row.legalHoldId}`)
      holds.add(row.legalHoldId)
    }
  } else {
    result.warnings.push('LEGAL_HOLD_ARCHIVE_KEY_RECOVERY_UNAVAILABLE: snapshot has no legalHoldArchiveKey array')
  }
  result.manifestRows = archiveManifestRestoreRows(tables.archiveManifest, result)
  if (result.errors.length) result.status = 'INVALID'
  return result
}

function usageRollupRecovery(snapshot) {
  const tables = snapshot?.tables || {}
  const result = { status: 'AVAILABLE', errors: [], warnings: [] }
  const state = snapshotTableState(tables, USAGE_ROLLUP_RECOVERY_TABLE)
  if (state === 'MISSING') {
    result.status = 'UNAVAILABLE'
    result.warnings.push('USAGE_EVENT_ROLLUP_RECOVERY_UNAVAILABLE: snapshot has no usageEventRollup array')
    return result
  }
  if (state === 'MALFORMED') {
    result.status = 'INVALID'
    result.errors.push('Usage event rollup recovery snapshot usageEventRollup must be an array')
    return result
  }
  const rollupKeys = new Set()
  for (const row of tables[USAGE_ROLLUP_RECOVERY_TABLE]) {
    const label = row?.id || '<unknown>'
    if (!isSnapshotObject(row)) {
      result.errors.push(`Usage event rollup ${label} is not an object`)
      continue
    }
    const dateMillis = snapshotDateMillis(row.date)
    if (dateMillis === null) result.errors.push(`Usage event rollup ${label} has an invalid date`)
    if (!['PAGE_VIEW', 'ACTION'].includes(row.kind)) result.errors.push(`Usage event rollup ${label} has an invalid kind`)
    if (typeof row.target !== 'string' || !row.target.trim()) result.errors.push(`Usage event rollup ${label} has an invalid target`)
    if (!Number.isInteger(row.count) || row.count < 0) result.errors.push(`Usage event rollup ${label} has an invalid count`)
    const rollupKey = dateMillis + '|' + row.kind + '|' + row.target
    if (rollupKeys.has(rollupKey)) result.errors.push(`Usage event rollup repeats composite key ${rollupKey}`)
    rollupKeys.add(rollupKey)
  }
  if (result.errors.length) result.status = 'INVALID'
  return result
}

function admissionRecoveryManifest(snapshot) {
  const manifest = snapshot?.knowledgeAdmissionRecovery
  if (manifest === undefined) return { errors: [], warnings: ['KNOWLEDGE_ADMISSION_RECOVERY_UNAVAILABLE: snapshot has no admission recovery manifest'] }
  const errors = []
  if (manifest?.schemaVersion !== 'knowledge-admission-recovery.v1' || JSON.stringify(manifest?.requiredTables) !== JSON.stringify(KNOWLEDGE_ADMISSION_TABLES)) errors.push('Invalid knowledge admission recovery manifest')
  for (const table of KNOWLEDGE_ADMISSION_TABLES) if (!Array.isArray(snapshot?.tables?.[table])) errors.push(`Knowledge admission recovery snapshot is missing required table: ${table}`)
  return { errors, warnings: [] }
}

function knowledgeArtifactStorageRecoveryManifest(snapshot) {
  const manifest = snapshot?.knowledgeArtifactStorageRecovery
  if (manifest === undefined) return { errors: [], warnings: ['KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_UNAVAILABLE: snapshot has no object-storage recovery manifest'], recovery: { status: 'UNAVAILABLE', manifestVersion: null } }
  const errors = []
  if (manifest?.schemaVersion !== KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_MANIFEST_VERSION || JSON.stringify(manifest?.requiredTables) !== JSON.stringify(KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_TABLES)) errors.push('Invalid knowledge artifact storage recovery manifest')
  for (const table of KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_TABLES) if (!Array.isArray(snapshot?.tables?.[table])) errors.push(`Knowledge artifact storage recovery snapshot is missing required table: ${table}`)
  const storageRows = Array.isArray(snapshot?.tables?.knowledgeArtifactStorage) ? snapshot.tables.knowledgeArtifactStorage : []
  const operationRows = Array.isArray(snapshot?.tables?.knowledgeArtifactOperation) ? snapshot.tables.knowledgeArtifactOperation : []
  const rawRows = snapshot?.tables?.knowledgeRawArtifact
  const rawById = new Map(Array.isArray(rawRows) ? rawRows.filter((row) => isSnapshotObject(row) && typeof row.id === 'string').map((row) => [row.id, row]) : [])
  const storageById = new Map()
  const scopeKeys = ['portfolioId', 'tenantId', 'businessId', 'workspaceId', 'agentId', 'visibility']
  if (storageRows.length > 0 && !Array.isArray(rawRows)) errors.push('Knowledge artifact storage recovery requires knowledgeRawArtifact rows when storage references exist')
  for (const row of storageRows) {
    const label = row?.id || '<unknown>'
    if (!isSnapshotObject(row) || typeof row.id !== 'string' || !row.id.trim()) {
      errors.push(`Knowledge artifact storage row ${label} has an invalid identity`)
      continue
    }
    if (storageById.has(row.id)) errors.push(`Knowledge artifact storage rows reuse id ${row.id}`)
    storageById.set(row.id, row)
    const raw = rawById.get(row.rawArtifactId)
    if (!raw) errors.push(`Knowledge artifact storage ${row.id} references missing KnowledgeRawArtifact ${row.rawArtifactId}`)
    else for (const key of scopeKeys) if (row[key] !== raw[key]) errors.push(`Knowledge artifact storage ${row.id} crosses scope at ${key}`)
    if (typeof row.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(row.sha256)) errors.push(`Knowledge artifact storage ${row.id} has an invalid sha256`)
    if (row.status === 'READY' && (typeof row.objectVersionId !== 'string' || !row.objectVersionId.trim())) errors.push(`Knowledge artifact storage ${row.id} is READY without an object version`)
  }
  const operationKeys = new Set()
  for (const row of operationRows) {
    const label = row?.id || '<unknown>'
    if (!isSnapshotObject(row) || typeof row.id !== 'string' || !row.id.trim()) {
      errors.push(`Knowledge artifact operation row ${label} has an invalid identity`)
      continue
    }
    const storage = storageById.get(row.storageId)
    if (!storage) errors.push(`Knowledge artifact operation ${row.id} references missing KnowledgeArtifactStorage ${row.storageId}`)
    else for (const key of scopeKeys) if (row[key] !== storage[key]) errors.push(`Knowledge artifact operation ${row.id} crosses scope at ${key}`)
    if (typeof row.idempotencyKey !== 'string' || !row.idempotencyKey.trim()) errors.push(`Knowledge artifact operation ${row.id} has an invalid idempotency key`)
    else if (operationKeys.has(row.idempotencyKey)) errors.push(`Knowledge artifact operations reuse idempotency key ${row.idempotencyKey}`)
    else operationKeys.add(row.idempotencyKey)
  }
  return { errors, warnings: [], recovery: { status: errors.length ? 'INVALID' : 'AVAILABLE', manifestVersion: manifest?.schemaVersion || null } }
}

function recoveryManifest(snapshot) {
  const manifest = snapshot?.genesisRag17Recovery
  if (manifest === undefined) {
    return {
      errors: [],
      warnings: ['GENESISRAG17_RECOVERY_UNAVAILABLE: snapshot has no source recovery manifest; no missing intents or mentions will be invented'],
      recovery: { status: 'UNAVAILABLE', manifestVersion: null },
    }
  }
  const errors = []
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    errors.push('GenesisRAG17 recovery manifest is not an object')
  } else {
    if (manifest.schemaVersion !== GENESIS_RAG17_RECOVERY_MANIFEST_VERSION) {
      errors.push(`Unsupported GenesisRAG17 recovery manifest version: ${manifest.schemaVersion} (expected ${GENESIS_RAG17_RECOVERY_MANIFEST_VERSION})`)
    }
    if (!Array.isArray(manifest.requiredTables) || manifest.requiredTables.length !== GENESIS_RAG17_RECOVERY_TABLES.length
      || manifest.requiredTables.some((model, index) => model !== GENESIS_RAG17_RECOVERY_TABLES[index])) {
      errors.push(`GenesisRAG17 recovery manifest must name ${GENESIS_RAG17_RECOVERY_TABLES.join(' and ')}`)
    }
    for (const model of GENESIS_RAG17_RECOVERY_TABLES) {
      if (!Array.isArray(snapshot?.tables?.[model])) errors.push(`GenesisRAG17 recovery snapshot is missing required table: ${model}`)
    }
  }
  return {
    errors,
    warnings: [],
    recovery: { status: errors.length ? 'INVALID' : 'AVAILABLE', manifestVersion: manifest?.schemaVersion || null },
  }
}

/**
 * Billing is a feature-specific recovery boundary. Older snapshots can still
 * be inspected by previewSnapshot, but previewImport must never replace live
 * billing evidence with empty arrays when those older snapshots omit the new
 * tables. A complete export also gets referential and sequence checks here so
 * a bad document cannot be restored as detached evidence.
 */
function commerceBillingRecovery(snapshot) {
  const tables = snapshot?.tables || {}
  const missing = COMMERCE_BILLING_RECOVERY_TABLES.filter((model) => !Array.isArray(tables[model]))
  const manifest = snapshot?.commerceBillingRecovery
  const result = {
    status: 'AVAILABLE',
    manifestVersion: manifest?.schemaVersion || null,
    errors: [],
    warnings: [],
  }

  // A manifest is an explicit claim that the artifact carries a complete
  // Commerce recovery set.  Treating a declared-but-incomplete manifest as an
  // old snapshot would make a malformed new export look safely importable on an
  // empty installation.  Only an artifact with no manifest at all gets the
  // backwards-compatible UNAVAILABLE state.
  if (manifest !== undefined && (
    !manifest || typeof manifest !== 'object' || Array.isArray(manifest)
    || manifest.schemaVersion !== COMMERCE_BILLING_RECOVERY_MANIFEST_VERSION
    || JSON.stringify(manifest.requiredTables) !== JSON.stringify(COMMERCE_BILLING_RECOVERY_TABLES)
  )) {
    result.errors.push(`Invalid Commerce billing recovery manifest (expected ${COMMERCE_BILLING_RECOVERY_MANIFEST_VERSION})`)
  }
  if (manifest !== undefined && missing.length) {
    for (const model of missing) result.errors.push(`Commerce billing recovery snapshot is missing required table: ${model}`)
  }
  if (result.errors.length) {
    result.status = 'INVALID'
    return result
  }
  if (missing.length) {
    result.status = 'UNAVAILABLE'
    result.warnings.push(`COMMERCE_BILLING_RECOVERY_UNAVAILABLE: snapshot is missing ${missing.join(', ')}`)
    return result
  }

  const tenants = new Map((tables.tenant || []).map((row) => [row.id, row]))
  const businesses = new Map((tables.business || []).map((row) => [row.id, row]))
  const branches = new Map((tables.branch || []).map((row) => [row.id, row]))
  const orders = new Map((tables.salesOrder || []).map((row) => [row.id, row]))
  const sequences = new Map()
  for (const row of tables.businessBillingProfile) {
    const label = row?.id || '<unknown>'
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.errors.push(`Commerce billing profile ${label} is not an object`)
      continue
    }
    const business = businesses.get(row.businessId)
    const tenant = tenants.get(row.tenantId)
    if (!business || business.tenantId !== row.tenantId || !tenant) result.errors.push(`Commerce billing profile ${row.id} has inconsistent Business/Tenant references`)
    if (!Number.isInteger(row.version) || row.version <= 0 || row.version > 2_147_483_647) result.errors.push(`Commerce billing profile ${row.id} has an invalid version`)
    if (row.vatRateBps !== null && row.vatRateBps !== undefined && (!Number.isInteger(row.vatRateBps) || row.vatRateBps < 0 || row.vatRateBps > 10000)) result.errors.push(`Commerce billing profile ${row.id} has an invalid VAT rate`)
    if (row.vatTreatment !== null && row.vatTreatment !== undefined && !BILLING_VAT_TREATMENTS.includes(row.vatTreatment)) result.errors.push(`Commerce billing profile ${row.id} has an invalid VAT treatment`)
    if (row.nonVatDocumentPolicy !== null && row.nonVatDocumentPolicy !== undefined && !BILLING_NON_VAT_POLICIES.includes(row.nonVatDocumentPolicy)) result.errors.push(`Commerce billing profile ${row.id} has an invalid non-VAT policy`)
    if (row.walkInDocumentPolicy !== null && row.walkInDocumentPolicy !== undefined && !BILLING_WALK_IN_POLICIES.includes(row.walkInDocumentPolicy)) result.errors.push(`Commerce billing profile ${row.id} has an invalid walk-in policy`)
    if (row.promptPayProvider !== null && row.promptPayProvider !== undefined && row.promptPayProvider !== BILLING_PROMPTPAY_PROVIDER) result.errors.push(`Commerce billing profile ${row.id} has an invalid PromptPay provider`)
    if (row.promptPayTargetType !== null && row.promptPayTargetType !== undefined && !BILLING_TARGET_TYPES.includes(row.promptPayTargetType)) result.errors.push(`Commerce billing profile ${row.id} has an invalid PromptPay target type`)
  }
  for (const row of tables.commerceDocumentSequence) {
    const label = row?.id || '<unknown>'
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.errors.push(`Commerce billing sequence ${label} is not an object`)
      continue
    }
    const business = businesses.get(row.businessId)
    const tenant = tenants.get(row.tenantId)
    if (!business || business.tenantId !== row.tenantId || !tenant) result.errors.push(`Commerce billing sequence ${row.id} has inconsistent Business/Tenant references`)
    if (!BILLING_DOCUMENT_TYPES.includes(row.documentType)) result.errors.push(`Commerce billing sequence ${row.id} has an invalid documentType`)
    if (!Number.isInteger(row.calendarYear) || row.calendarYear <= 0 || row.calendarYear > 2_147_483_647) result.errors.push(`Commerce billing sequence ${row.id} has an invalid calendarYear`)
    if (!Number.isInteger(row.lastSequence) || row.lastSequence < 0 || row.lastSequence > 2_147_483_647) result.errors.push(`Commerce billing sequence ${row.id} has an invalid lastSequence`)
    sequences.set(`${row.businessId}|${row.documentType}|${row.calendarYear}`, row)
  }
  const documentKeys = new Set()
  for (const row of tables.commerceDocument) {
    const label = row?.id || '<unknown>'
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.errors.push(`Commerce document ${label} is not an object`)
      continue
    }
    const business = businesses.get(row.businessId)
    const tenant = tenants.get(row.tenantId)
    const order = orders.get(row.orderId)
    const branch = branches.get(row.branchId)
    if (!business || business.tenantId !== row.tenantId || !tenant) result.errors.push(`Commerce document ${row.id} has inconsistent Business/Tenant references`)
    if (!order || order.businessId !== row.businessId || order.tenantId !== row.tenantId) result.errors.push(`Commerce document ${row.id} has an inconsistent SalesOrder reference`)
    if (!branch || branch.businessId !== row.businessId || branch.tenantId !== row.tenantId) result.errors.push(`Commerce document ${row.id} has an inconsistent Branch reference`)
    if (!BILLING_DOCUMENT_TYPES.includes(row.documentType)) result.errors.push(`Commerce document ${row.id} has an invalid documentType`)
    if (!COMMERCE_BILLING_DOCUMENT_STATUSES.includes(row.status)) result.errors.push(`Commerce document ${row.id} has an invalid status`)
    if (!Number.isInteger(row.calendarYear) || row.calendarYear <= 0 || row.calendarYear > 2_147_483_647) result.errors.push(`Commerce document ${row.id} has an invalid calendarYear`)
    if (!row.requestHash || typeof row.requestHash !== 'string') result.errors.push(`Commerce document ${row.id} is missing requestHash`)
    if (!Number.isInteger(row.sequenceNumber) || row.sequenceNumber <= 0 || row.sequenceNumber > 2_147_483_647) result.errors.push(`Commerce document ${row.id} has an invalid sequenceNumber`)
    if (!row.idempotencyKey || typeof row.idempotencyKey !== 'string') result.errors.push(`Commerce document ${row.id} is missing idempotencyKey`)
    if (!row.documentNumber || typeof row.documentNumber !== 'string') result.errors.push(`Commerce document ${row.id} is missing documentNumber`)
    if (typeof row.snapshotJson !== 'string') {
      result.errors.push(`Commerce document ${row.id} has an invalid snapshotJson`)
    } else {
      try {
        const parsed = JSON.parse(row.snapshotJson)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) result.errors.push(`Commerce document ${row.id} has an invalid snapshotJson`)
      } catch {
        result.errors.push(`Commerce document ${row.id} has an invalid snapshotJson`)
      }
    }
    const sequenceKey = `${row.businessId}|${row.documentType}|${row.calendarYear}`
    const sequence = sequences.get(sequenceKey)
    if (!sequence) result.errors.push(`Commerce document ${row.id} has no matching sequence row`)
    else if (row.sequenceNumber > sequence.lastSequence) result.errors.push(`Commerce document ${row.id} exceeds its restored sequence counter`)
    const duplicateKey = `${row.businessId}|${row.documentType}|${row.calendarYear}|${row.sequenceNumber}`
    if (documentKeys.has(duplicateKey)) result.errors.push(`Commerce documents reuse sequence ${duplicateKey}`)
    documentKeys.add(duplicateKey)
  }
  return result
}

/**
 * Stocktake is a feature-specific recovery boundary for the same reason as
 * Commerce billing: a legacy snapshot may predate these tables, but a newly
 * declared manifest must be complete and structurally safe before the global
 * replacement transaction is allowed to delete anything.
 */
function inventoryStocktakeRecovery(snapshot) {
  const tables = snapshot?.tables || {}
  const missing = INVENTORY_STOCKTAKE_RECOVERY_TABLES.filter((model) => !Array.isArray(tables[model]))
  const manifest = snapshot?.inventoryStocktakeRecovery
  const result = {
    status: 'AVAILABLE',
    manifestVersion: manifest?.schemaVersion || null,
    errors: [],
    warnings: [],
  }

  // Presence of the two arrays alone is not provenance. A legacy artifact may
  // contain ad-hoc keys, but only the declared manifest makes their completeness
  // part of the recovery contract.
  if (manifest === undefined) {
    result.status = 'UNAVAILABLE'
    result.warnings.push('INVENTORY_STOCKTAKE_RECOVERY_UNAVAILABLE: snapshot has no stocktake recovery manifest')
    return result
  }

  if (
    !manifest || typeof manifest !== 'object' || Array.isArray(manifest)
    || manifest.schemaVersion !== INVENTORY_STOCKTAKE_RECOVERY_MANIFEST_VERSION
    || JSON.stringify(manifest.requiredTables) !== JSON.stringify(INVENTORY_STOCKTAKE_RECOVERY_TABLES)
  ) {
    result.errors.push(`Invalid Inventory stocktake recovery manifest (expected ${INVENTORY_STOCKTAKE_RECOVERY_MANIFEST_VERSION})`)
  }
  if (missing.length) {
    for (const model of missing) result.errors.push(`Inventory stocktake recovery snapshot is missing required table: ${model}`)
  }
  if (result.errors.length) {
    result.status = 'INVALID'
    return result
  }
  if (missing.length) {
    result.status = 'UNAVAILABLE'
    result.warnings.push(`INVENTORY_STOCKTAKE_RECOVERY_UNAVAILABLE: snapshot is missing ${missing.join(', ')}`)
    return result
  }

  const tenants = new Map((tables.tenant || []).map((row) => [row?.id, row]))
  const businesses = new Map((tables.business || []).map((row) => [row?.id, row]))
  const fences = new Map()
  const uuid = (value) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  const nonEmpty = (value, max = 200) => typeof value === 'string' && value.length > 0 && value.length <= max
  const int32 = (value, minimum = 0) => Number.isInteger(value) && value >= minimum && value <= INT32_MAX
  const signedInt32 = (value) => int32(value, -INT32_MAX - 1)
  const aggregateInt = (value) => Number.isSafeInteger(value)
    && value >= (-INT32_MAX - 1) * INVENTORY_STOCKTAKE_MAX_LINES
    && value <= INT32_MAX * INVENTORY_STOCKTAKE_MAX_LINES
  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  const stocktakeLineKey = (line) => JSON.stringify([line?.productId, line?.locationId ?? null, line?.lotId ?? null])
  const addIdentityError = (row, label, fields) => {
    for (const field of fields) if (!uuid(row?.[field])) result.errors.push(`Inventory stocktake ${label} ${field} is not a UUID`)
  }
  const movementById = new Map()
  if (Array.isArray(tables.stockMovement)) {
    for (const movement of tables.stockMovement) {
      if (!isObject(movement) || !uuid(movement.id)) continue
      if (movementById.has(movement.id)) result.errors.push(`Inventory stocktake recovery reuses StockMovement id ${movement.id}`)
      movementById.set(movement.id, movement)
    }
  }

  for (const row of tables.inventoryLedgerFence) {
    const label = row?.id || '<unknown>'
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.errors.push(`Inventory ledger fence ${label} is not an object`)
      continue
    }
    addIdentityError(row, 'ledger fence', ['id', 'tenantId', 'businessId'])
    if (!int32(row.mutationRevision)) result.errors.push(`Inventory ledger fence ${row.id} has an invalid mutationRevision`)
    const business = businesses.get(row.businessId)
    const tenant = tenants.get(row.tenantId)
    if (business && business.tenantId !== row.tenantId) result.errors.push(`Inventory ledger fence ${row.id} has an inconsistent Business/Tenant reference`)
    if (tenants.size && !tenant) result.errors.push(`Inventory ledger fence ${row.id} references a missing Tenant`)
    if (businesses.size && !business) result.errors.push(`Inventory ledger fence ${row.id} references a missing Business`)
    const key = `${row.tenantId}|${row.businessId}`
    if (fences.has(key)) result.errors.push(`Inventory ledger fences reuse scope ${key}`)
    fences.set(key, row)
  }

  const stocktakeKeys = new Set()
  for (const row of tables.inventoryStocktake) {
    const label = row?.id || '<unknown>'
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.errors.push(`Inventory stocktake ${label} is not an object`)
      continue
    }
    addIdentityError(row, 'stocktake', ['id', 'tenantId', 'businessId'])
    if (!nonEmpty(row.idempotencyKey)) result.errors.push(`Inventory stocktake ${row.id} is missing idempotencyKey`)
    if (!nonEmpty(row.payloadHash, 128)) result.errors.push(`Inventory stocktake ${row.id} is missing payloadHash`)
    if (!nonEmpty(row.snapshotHash, 128)) result.errors.push(`Inventory stocktake ${row.id} is missing snapshotHash`)
    if (!int32(row.snapshotVersion)) result.errors.push(`Inventory stocktake ${row.id} has an invalid snapshotVersion`)
    if (!int32(row.version, 1)) result.errors.push(`Inventory stocktake ${row.id} has an invalid version`)
    if (!INVENTORY_STOCKTAKE_STATUSES.includes(row.status)) result.errors.push(`Inventory stocktake ${row.id} has an invalid status`)
    const business = businesses.get(row.businessId)
    const tenant = tenants.get(row.tenantId)
    if (business && business.tenantId !== row.tenantId) result.errors.push(`Inventory stocktake ${row.id} has an inconsistent Business/Tenant reference`)
    if (tenants.size && !tenant) result.errors.push(`Inventory stocktake ${row.id} references a missing Tenant`)
    if (businesses.size && !business) result.errors.push(`Inventory stocktake ${row.id} references a missing Business`)
    const scopeKey = `${row.tenantId}|${row.businessId}|${row.idempotencyKey}`
    if (stocktakeKeys.has(scopeKey)) result.errors.push(`Inventory stocktakes reuse idempotency key ${scopeKey}`)
    stocktakeKeys.add(scopeKey)

    let parsed = null
    if (typeof row.normalizedLinesJson !== 'string') {
      result.errors.push(`Inventory stocktake ${row.id} has an invalid normalizedLinesJson`)
    } else {
      try {
        parsed = JSON.parse(row.normalizedLinesJson)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object')
      } catch {
        result.errors.push(`Inventory stocktake ${row.id} has an invalid normalizedLinesJson`)
      }
    }
    if (parsed) {
      if (!Array.isArray(parsed.requestLines) || !parsed.requestLines.length || !Array.isArray(parsed.lines) || !parsed.lines.length || !Array.isArray(parsed.missingBuckets) || typeof parsed.complete !== 'boolean') {
        result.errors.push(`Inventory stocktake ${row.id} has an invalid normalized snapshot shape`)
      }
      if (Array.isArray(parsed.requestLines) && Array.isArray(parsed.lines) && parsed.requestLines.length !== parsed.lines.length) {
        result.errors.push(`Inventory stocktake ${row.id} has mismatched request and snapshot line counts`)
      }
      if (parsed.snapshotVersion !== row.snapshotVersion || parsed.snapshotHash !== row.snapshotHash) result.errors.push(`Inventory stocktake ${row.id} has an inconsistent snapshot token`)
      const { snapshotHash, ...hashable } = parsed
      if (snapshotHash && uuid(row.businessId) && hashStocktake({ businessId: row.businessId, snapshotVersion: row.snapshotVersion, ...hashable }) !== row.snapshotHash) result.errors.push(`Inventory stocktake ${row.id} has an invalid snapshot hash`)
      for (const line of (Array.isArray(parsed.requestLines) ? parsed.requestLines : [])) {
        if (!isObject(line)) {
          result.errors.push(`Inventory stocktake ${row.id} has a malformed request line`)
          continue
        }
        addIdentityError(line, 'request line', ['productId'])
        if (line.locationId !== null && !uuid(line.locationId)) result.errors.push(`Inventory stocktake ${row.id} has an invalid request locationId`)
        if (line.lotId !== null && !uuid(line.lotId)) result.errors.push(`Inventory stocktake ${row.id} has an invalid request lotId`)
        if (!int32(line.countedQuantity)) result.errors.push(`Inventory stocktake ${row.id} has an invalid countedQuantity`)
      }
      for (const line of (Array.isArray(parsed.lines) ? parsed.lines : [])) {
        if (!isObject(line)) {
          result.errors.push(`Inventory stocktake ${row.id} has a malformed snapshot line`)
          continue
        }
        addIdentityError(line, 'snapshot line', ['productId'])
        if (line.locationId !== null && !uuid(line.locationId)) result.errors.push(`Inventory stocktake ${row.id} has an invalid snapshot locationId`)
        if (line.lotId !== null && !uuid(line.lotId)) result.errors.push(`Inventory stocktake ${row.id} has an invalid snapshot lotId`)
        if (!int32(line.countedQuantity) || !signedInt32(line.expectedQuantity) || !signedInt32(line.variance)) result.errors.push(`Inventory stocktake ${row.id} has invalid snapshot quantities`)
      }
    }

    let resultJson = null
    if (row.resultJson !== null && row.resultJson !== undefined) {
      if (typeof row.resultJson !== 'string') result.errors.push(`Inventory stocktake ${row.id} has an invalid resultJson`)
      else {
        try {
          resultJson = JSON.parse(row.resultJson)
          if (!resultJson || typeof resultJson !== 'object' || Array.isArray(resultJson)) throw new Error('not an object')
        } catch {
          result.errors.push(`Inventory stocktake ${row.id} has an invalid resultJson`)
        }
      }
    }
    if (row.status === 'COMMITTED' && !resultJson) result.errors.push(`Inventory stocktake ${row.id} is COMMITTED without resultJson`)
    if (row.status === 'PREVIEWED' && resultJson) result.errors.push(`Inventory stocktake ${row.id} is PREVIEWED with a commit result`)
    if (row.status === 'COMMITTED' && !row.committedAt) result.errors.push(`Inventory stocktake ${row.id} is COMMITTED without committedAt`)
    if (row.status === 'PREVIEWED' && row.committedAt) result.errors.push(`Inventory stocktake ${row.id} is PREVIEWED with committedAt`)
    if (resultJson) {
      const movementIdsValid = Array.isArray(resultJson.movementIds)
      const movementCountValid = int32(resultJson.movementCount)
      const varianceTotalValid = aggregateInt(resultJson.varianceTotal)
      const lineBalancesValid = Array.isArray(resultJson.lineBalances)
      const fenceRevisionValid = int32(resultJson.fenceRevision)
      if (!movementIdsValid || !movementCountValid || !varianceTotalValid || !lineBalancesValid || !fenceRevisionValid) {
        result.errors.push(`Inventory stocktake ${row.id} has an invalid commit result`)
      }
      const movementIds = movementIdsValid ? resultJson.movementIds : []
      const seenMovementIds = new Set()
      for (const movementId of movementIds) {
        if (!uuid(movementId)) {
          result.errors.push(`Inventory stocktake ${row.id} has an invalid StockMovement id`)
          continue
        }
        if (seenMovementIds.has(movementId)) result.errors.push(`Inventory stocktake ${row.id} has duplicate StockMovement id ${movementId}`)
        seenMovementIds.add(movementId)
      }
      if (movementCountValid && resultJson.movementCount !== movementIds.length) {
        result.errors.push(`Inventory stocktake ${row.id} has movementCount inconsistent with movementIds`)
      }

      const snapshotLines = Array.isArray(parsed?.lines) ? parsed.lines : []
      const validSnapshotLines = snapshotLines.length > 0 && snapshotLines.every((line) => (
        isObject(line)
        && uuid(line.productId)
        && (line.locationId === null || uuid(line.locationId))
        && (line.lotId === null || uuid(line.lotId))
        && int32(line.countedQuantity)
        && signedInt32(line.expectedQuantity)
        && signedInt32(line.variance)
      ))
      const snapshotLineByKey = new Map(validSnapshotLines ? snapshotLines.map((line) => [stocktakeLineKey(line), line]) : [])
      const resultLineByKey = new Map()
      let varianceSum = 0
      if (lineBalancesValid) {
        if (validSnapshotLines && resultJson.lineBalances.length !== snapshotLines.length) {
          result.errors.push(`Inventory stocktake ${row.id} has a result line count inconsistent with its snapshot`)
        }
        for (const line of resultJson.lineBalances) {
          if (!isObject(line)) {
            result.errors.push(`Inventory stocktake ${row.id} has a malformed result line`)
            continue
          }
          addIdentityError(line, 'result line', ['productId'])
          if (line.locationId !== null && !uuid(line.locationId)) result.errors.push(`Inventory stocktake ${row.id} has an invalid result locationId`)
          if (line.lotId !== null && !uuid(line.lotId)) result.errors.push(`Inventory stocktake ${row.id} has an invalid result lotId`)
          const quantitiesValid = int32(line.countedQuantity)
            && signedInt32(line.expectedQuantity)
            && signedInt32(line.variance)
            && int32(line.postCommitQuantity)
          if (!quantitiesValid) result.errors.push(`Inventory stocktake ${row.id} has invalid result quantities`)
          if (quantitiesValid && line.postCommitQuantity !== line.countedQuantity) result.errors.push(`Inventory stocktake ${row.id} has an invalid post-commit quantity`)
          const key = stocktakeLineKey(line)
          if (resultLineByKey.has(key)) result.errors.push(`Inventory stocktake ${row.id} reuses a result line identity`)
          resultLineByKey.set(key, line)
          if (quantitiesValid) {
            varianceSum += line.variance
          }
          const snapshotLine = snapshotLineByKey.get(key)
          if (!snapshotLine) result.errors.push(`Inventory stocktake ${row.id} has a result line absent from its snapshot`)
          else if (
            line.expectedQuantity !== snapshotLine.expectedQuantity
            || line.countedQuantity !== snapshotLine.countedQuantity
            || line.variance !== snapshotLine.variance
          ) result.errors.push(`Inventory stocktake ${row.id} has a result line inconsistent with its snapshot`)
        }
        if (validSnapshotLines) {
          for (const line of snapshotLines) {
            if (!resultLineByKey.has(stocktakeLineKey(line))) result.errors.push(`Inventory stocktake ${row.id} is missing a result line`)
          }
        }
        if (varianceTotalValid && (!aggregateInt(varianceSum) || resultJson.varianceTotal !== varianceSum)) {
          result.errors.push(`Inventory stocktake ${row.id} has a varianceTotal inconsistent with its result lines`)
        }
      }

      if (row.status === 'COMMITTED') {
        if (!Array.isArray(tables.stockMovement)) {
          result.errors.push(`Inventory stocktake ${row.id} is COMMITTED without a StockMovement snapshot`)
        }
        const referencedMovements = []
        for (const movementId of movementIds) {
          const movement = movementById.get(movementId)
          if (!movement) {
            result.errors.push(`Inventory stocktake ${row.id} references missing StockMovement ${movementId}`)
            continue
          }
          if (movement.tenantId !== row.tenantId || movement.businessId !== row.businessId) {
            result.errors.push(`Inventory stocktake ${row.id} references a StockMovement outside its Tenant/Business scope`)
          }
          if (movement.kind !== 'ADJUSTMENT') result.errors.push(`Inventory stocktake ${row.id} references a non-ADJUSTMENT StockMovement`)
          if (movement.reference !== `STOCKTAKE:${row.id}`) result.errors.push(`Inventory stocktake ${row.id} references a StockMovement with an inconsistent reference`)
          if (!uuid(movement.productId) || (movement.lotId !== null && !uuid(movement.lotId))) result.errors.push(`Inventory stocktake ${row.id} references a StockMovement with an invalid product or lot identity`)
          if ((movement.sourceLocationId !== null && !uuid(movement.sourceLocationId)) || (movement.targetLocationId !== null && !uuid(movement.targetLocationId))) {
            result.errors.push(`Inventory stocktake ${row.id} references a StockMovement with an invalid location identity`)
          }
          if (!signedInt32(movement.quantity) || movement.quantity === 0) {
            result.errors.push(`Inventory stocktake ${row.id} references a StockMovement with an invalid quantity`)
          } else referencedMovements.push(movement)
        }
        if (referencedMovements.length === movementIds.length && varianceTotalValid) {
          const movementVarianceTotal = referencedMovements.reduce((sum, movement) => sum + movement.quantity, 0)
          if (!aggregateInt(movementVarianceTotal) || movementVarianceTotal !== resultJson.varianceTotal) {
            result.errors.push(`Inventory stocktake ${row.id} has StockMovement quantities inconsistent with varianceTotal`)
          }
        }
        if (validSnapshotLines && lineBalancesValid) {
          const movementsByLine = new Map()
          for (const movement of referencedMovements) {
            const positive = movement.quantity > 0
            const locationId = positive ? movement.targetLocationId : movement.sourceLocationId
            const oppositeLocation = positive ? movement.sourceLocationId : movement.targetLocationId
            if (oppositeLocation !== null) result.errors.push(`Inventory stocktake ${row.id} has a StockMovement with two locations`)
            const key = stocktakeLineKey({ productId: movement.productId, locationId: locationId ?? null, lotId: movement.lotId ?? null })
            const line = resultLineByKey.get(key)
            if (!line) {
              result.errors.push(`Inventory stocktake ${row.id} has a StockMovement absent from its result lines`)
              continue
            }
            movementsByLine.set(key, (movementsByLine.get(key) || 0) + 1)
            if (movement.quantity !== line.variance) result.errors.push(`Inventory stocktake ${row.id} has a StockMovement quantity inconsistent with its result line`)
          }
          for (const line of snapshotLines) {
            const movementCount = movementsByLine.get(stocktakeLineKey(line)) || 0
            if (line.variance === 0 && movementCount !== 0) result.errors.push(`Inventory stocktake ${row.id} has a movement for a zero-variance line`)
            if (line.variance !== 0 && movementCount !== 1) result.errors.push(`Inventory stocktake ${row.id} has an incorrect movement count for a nonzero line`)
          }
        }
      }
    }
    const fence = fences.get(`${row.tenantId}|${row.businessId}`)
    if (fence && row.snapshotVersion > fence.mutationRevision) result.errors.push(`Inventory stocktake ${row.id} exceeds its restored fence revision`)
    if (fence && resultJson && (resultJson.fenceRevision < row.snapshotVersion || resultJson.fenceRevision > fence.mutationRevision)) result.errors.push(`Inventory stocktake ${row.id} has an inconsistent fence revision`)
  }
  if (result.errors.length) result.status = 'INVALID'
  return result
}

function lineWorkerMemoryRecovery(snapshot) {
  const tables = snapshot?.tables || {}
  const manifest = snapshot?.lineWorkerMemoryRecovery
  const rows = Array.isArray(tables.lineConversationJob) ? tables.lineConversationJob : []
  const result = { status: 'UNAVAILABLE', manifestVersion: manifest?.schemaVersion || null, errors: [], warnings: [] }
  if (manifest === undefined) {
    result.warnings.push('LINE_WORKER_MEMORY_RECOVERY_UNAVAILABLE: snapshot has no memory recovery manifest; pending memory receipts are not claimed as preserved')
    if (rows.some((row) => row?.memorySyncOptIn === true || row?.episodicMemoryOptIn === true
      || (typeof row?.memoryDeliveryState === 'string' && row.memoryDeliveryState !== 'NONE'))) {
      result.warnings.push('LINE_WORKER_MEMORY_RECOVERY_UNAVAILABLE: memory fields in a legacy snapshot are untrusted and will be restored as opt-out defaults')
    }
    return result
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)
    || ![LINE_WORKER_MEMORY_RECOVERY_MANIFEST_VERSION, PREVIOUS_LINE_WORKER_MEMORY_RECOVERY_MANIFEST_VERSION].includes(manifest.schemaVersion)
    || JSON.stringify(manifest.requiredTables) !== JSON.stringify(LINE_WORKER_MEMORY_RECOVERY_TABLES)) {
    result.errors.push(`Invalid LINE worker memory recovery manifest (expected ${LINE_WORKER_MEMORY_RECOVERY_MANIFEST_VERSION} or ${PREVIOUS_LINE_WORKER_MEMORY_RECOVERY_MANIFEST_VERSION})`)
  }
  for (const model of LINE_WORKER_MEMORY_RECOVERY_TABLES) {
    if (!Array.isArray(tables[model])) result.errors.push(`LINE worker memory recovery snapshot is missing required table: ${model}`)
  }
  for (const row of rows) {
    const label = row?.id || '<unknown>'
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.errors.push(`LINE worker memory recovery job ${label} is not an object`)
      continue
    }
    if (typeof row.memorySyncOptIn !== 'boolean') result.errors.push(`LINE worker memory recovery job ${label} has an invalid memorySyncOptIn`)
    if (row.episodicMemoryOptIn !== undefined && typeof row.episodicMemoryOptIn !== 'boolean') result.errors.push(`LINE worker memory recovery job ${label} has an invalid episodicMemoryOptIn`)
    if (!LINE_WORKER_MEMORY_STATES.includes(row.memoryDeliveryState)) result.errors.push(`LINE worker memory recovery job ${label} has an invalid memoryDeliveryState`)
    if (!Number.isInteger(row.memoryDeliveryAttempts) || row.memoryDeliveryAttempts < 0) result.errors.push(`LINE worker memory recovery job ${label} has an invalid memoryDeliveryAttempts`)
    if (!LINE_WORKER_MEMORY_AUDIENCES.includes(row.audienceKind)) result.errors.push(`LINE worker memory recovery job ${label} has an invalid audienceKind`)
    for (const field of ['memoryDeliveryNextAttemptAt', 'memoryDeliveryLeaseUntil']) {
      const value = row[field]
      const validDate = value === null || validSnapshotDate(value)
      if (!validDate) result.errors.push(`LINE worker memory recovery job ${label} has an invalid ${field}`)
    }
    if (row.memorySyncOptIn === false && row.memoryDeliveryState !== 'NONE') {
      result.errors.push(`LINE worker memory recovery job ${label} has opt-out memory with non-NONE state`)
    }
    if (row.episodicMemoryOptIn === true && (row.audienceKind !== 'DIRECT'
      || typeof row.episodicWorkspaceId !== 'string' || !row.episodicWorkspaceId.trim()
      || typeof row.episodicProjectId !== 'string' || !row.episodicProjectId.trim())) {
      result.errors.push(`LINE worker memory recovery job ${label} has episodic memory without DIRECT trusted workspace/project scope`)
    }
    if (row.memoryDeliveryState === 'NONE'
      && (row.memoryDeliveryAttempts !== 0 || row.memoryDeliveryNextAttemptAt !== null || row.memoryDeliveryLeaseUntil !== null)) {
      result.errors.push(`LINE worker memory recovery job ${label} has operational memory fields with NONE state`)
    }
    if (row.memoryDeliveryState !== 'PENDING'
      && (row.memoryDeliveryNextAttemptAt !== null || row.memoryDeliveryLeaseUntil !== null)) {
      result.errors.push(`LINE worker memory recovery job ${label} has a retry cursor on a terminal state`)
    }
    if (row.memoryDeliveryState === 'PENDING') {
      if (row.status !== 'RECORDED') result.errors.push(`LINE worker memory recovery job ${label} has pending memory without RECORDED status`)
      if (!validSnapshotDate(row.acceptedAt)) result.errors.push(`LINE worker memory recovery job ${label} has pending memory without provider acceptance time`)
      if (!hasMemoryPendingCheckpoint(snapshot, row)) {
        result.errors.push(`LINE worker memory recovery job ${label} has no matching scoped MEMORY_DELIVERY_PENDING checkpoint`)
      }
    }
  }
  const jobById = new Map(rows.filter(row => row && typeof row.id === 'string').map(row => [row.id, row]))
  for (const receipt of Array.isArray(tables.memoryProjectionReceipt) ? tables.memoryProjectionReceipt : []) {
    const label = receipt?.id || '<unknown>'
    if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) {
      result.errors.push(`LINE worker memory projection ${label} is not an object`)
      continue
    }
    const job = jobById.get(receipt.lineConversationJobId)
    if (!job || job.tenantId !== receipt.tenantId || job.businessId !== receipt.businessId) {
      result.errors.push(`LINE worker memory projection ${label} has no matching scoped job`)
    }
    for (const field of ['tenantId', 'businessId', 'lineConversationJobId', 'principalId', 'mspThreadId',
      'mspSessionId', 'mspMessageId', 'mspExchangeId']) {
      if (typeof receipt[field] !== 'string' || !receipt[field].trim()) result.errors.push(`LINE worker memory projection ${label} has an invalid ${field}`)
    }
    if (!['INBOUND', 'OUTBOUND'].includes(receipt.direction)) result.errors.push(`LINE worker memory projection ${label} has an invalid direction`)
    if (typeof receipt.episodicMemoryOptIn !== 'boolean') result.errors.push(`LINE worker memory projection ${label} has an invalid episodicMemoryOptIn`)
    if (!['PENDING', 'ACKNOWLEDGED', 'CLOSED'].includes(receipt.deliveryState)) result.errors.push(`LINE worker memory projection ${label} has an invalid deliveryState`)
    if (!['ACTIVE', 'PENDING_MSP', 'ERASED'].includes(receipt.erasureStatus)) result.errors.push(`LINE worker memory projection ${label} has an invalid erasureStatus`)
    if (!validSnapshotDate(receipt.acknowledgedAt)) result.errors.push(`LINE worker memory projection ${label} has an invalid acknowledgedAt`)
    if (receipt.deliveryAcknowledgedAt !== null && !validSnapshotDate(receipt.deliveryAcknowledgedAt)) {
      result.errors.push(`LINE worker memory projection ${label} has an invalid deliveryAcknowledgedAt`)
    }
    if (receipt.direction === 'INBOUND' && (typeof receipt.crmMessageId !== 'string' || !receipt.crmMessageId.trim())) {
      result.errors.push(`LINE worker inbound projection ${label} has no CRM message ID`)
    }
    if (receipt.direction === 'OUTBOUND' && receipt.deliveryState === 'ACKNOWLEDGED'
      && (typeof receipt.crmMessageId !== 'string' || !receipt.crmMessageId.trim() || !validSnapshotDate(receipt.deliveryAcknowledgedAt))) {
      result.errors.push(`LINE worker acknowledged outbound projection ${label} has no CRM delivery receipt`)
    }
    if (receipt.erasureStatus === 'ERASED' && (typeof receipt.erasureReceiptId !== 'string' || !receipt.erasureReceiptId.trim())) {
      result.errors.push(`LINE worker erased projection ${label} has no MSP erasure receipt`)
    }
  }
  if (result.errors.length) result.status = 'INVALID'
  else result.status = 'AVAILABLE'
  return result
}

function agentMissionEvidenceRecovery(snapshot) {
  const tables = snapshot?.tables || {}
  const manifest = snapshot?.agentMissionEvidenceRecovery
  const rows = Array.isArray(tables.agentMissionEvidence) ? tables.agentMissionEvidence : []
  const draftRows = Array.isArray(tables.agentMissionDraft) ? tables.agentMissionDraft : []
  const result = { status: 'UNAVAILABLE', manifestVersion: manifest?.schemaVersion || null, errors: [], warnings: [] }
  if (manifest === undefined) {
    result.warnings.push('AGENT_MISSION_EVIDENCE_RECOVERY_UNAVAILABLE: snapshot has no mission evidence manifest')
    return result
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)
    || manifest.schemaVersion !== AGENT_MISSION_EVIDENCE_RECOVERY_VERSION
    || JSON.stringify(manifest.requiredTables) !== JSON.stringify(AGENT_MISSION_EVIDENCE_RECOVERY_TABLES)) {
    result.errors.push(`Invalid Agent mission evidence recovery manifest (expected ${AGENT_MISSION_EVIDENCE_RECOVERY_VERSION})`)
  }
  for (const model of AGENT_MISSION_EVIDENCE_RECOVERY_TABLES) {
    if (!Array.isArray(tables[model])) result.errors.push(`Agent mission evidence recovery snapshot is missing required table: ${model}`)
  }
  const workItems = new Map((Array.isArray(tables.workItem) ? tables.workItem : []).map(row => [row?.id, row]))
  const jobs = new Map((Array.isArray(tables.lineConversationJob) ? tables.lineConversationJob : []).map(row => [row?.id, row]))
  const auditEvents = new Map((Array.isArray(tables.auditEvent) ? tables.auditEvent : []).map(row => [row?.id, row]))
  const traceEvents = new Map((Array.isArray(tables.agentTraceEvent) ? tables.agentTraceEvent : []).map(row => [row?.id, row]))
  const workstreams = new Map((Array.isArray(tables.workstream) ? tables.workstream : []).map(row => [row?.id, row]))
  const projects = new Map((Array.isArray(tables.project) ? tables.project : []).map(row => [row?.id, row]))
  const workspaces = new Map((Array.isArray(tables.workspace) ? tables.workspace : []).map(row => [row?.id, row]))
  const businesses = new Map((Array.isArray(tables.business) ? tables.business : []).map(row => [row?.id, row]))
  const drafts = new Map(draftRows.map(row => [row?.id, row]))
  const seenDraftRevisions = new Set()
  for (const draft of draftRows) {
    const label = draft?.id || '<unknown>'
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
      result.errors.push(`Agent mission draft ${label} is not an object`)
      continue
    }
    for (const field of ['id', 'schemaVersion', 'tenantId', 'businessId', 'workspaceId', 'projectId', 'workstreamId', 'status']) {
      if (typeof draft[field] !== 'string' || !draft[field].trim()) result.errors.push(`Agent mission draft ${label} has an invalid ${field}`)
    }
    if (draft.schemaVersion !== 'agent-mission-draft.v1') result.errors.push(`Agent mission draft ${label} has an unsupported schemaVersion`)
    if (!['ACTIVE', 'REVOKED', 'ERASED'].includes(draft.status)) result.errors.push(`Agent mission draft ${label} has an invalid status`)
    if (!Number.isInteger(draft.revision) || draft.revision < 1) result.errors.push(`Agent mission draft ${label} has an invalid revision`)
    if (!validSnapshotDate(draft.createdAt)) result.errors.push(`Agent mission draft ${label} has an invalid createdAt`)
    const sourceKey = draft.sourceAgentRef && draft.missionId ? `${draft.sourceAgentRef}|${draft.missionId}|${draft.revision}` : null
    if (draft.status === 'ACTIVE') {
      for (const field of ['sourceAgentRef', 'missionId', 'sourceTurnId', 'executionId', 'sourceEventId', 'sourceTraceEventId']) {
        if (typeof draft[field] !== 'string' || !draft[field].trim()) result.errors.push(`Agent mission draft ${label} has no ${field}`)
      }
      if (typeof draft.digest !== 'string' || !/^[a-f0-9]{64}$/i.test(draft.digest)) result.errors.push(`Agent mission draft ${label} has an invalid digest`)
      try {
        const body = JSON.parse(draft.snapshotJson)
        if (!body || typeof body !== 'object' || Array.isArray(body)
          || typeof body.title !== 'string' || typeof body.summary !== 'string'
          || Object.keys(body).some(key => !['title', 'summary'].includes(key))) throw new Error('invalid bounded draft snapshot')
      } catch {
        result.errors.push(`Agent mission draft ${label} has an invalid bounded snapshot`)
      }
      const stream = workstreams.get(draft.workstreamId)
      const project = projects.get(draft.projectId)
      const workspace = workspaces.get(draft.workspaceId)
      const business = businesses.get(draft.businessId)
      if (!stream || stream.projectId !== draft.projectId || !project || project.businessId !== draft.businessId
        || project.workspaceId !== draft.workspaceId || !workspace || workspace.businessId !== draft.businessId
        || workspace.tenantId !== draft.tenantId || !business || business.tenantId !== draft.tenantId) {
        result.errors.push(`Agent mission draft ${label} has inconsistent Workspace/Project/Workstream scope`)
      }
      const sourceJob = jobs.get(draft.sourceTurnId)
      const sourceEvent = auditEvents.get(draft.sourceEventId)
      const trace = traceEvents.get(draft.sourceTraceEventId)
      if (!sourceJob || sourceJob.tenantId !== draft.tenantId || sourceJob.businessId !== draft.businessId
        || sourceJob.errorCode === 'PDPA_ERASURE' || sourceJob.executionId !== draft.executionId) {
        result.errors.push(`Agent mission draft ${label} has no matching retained source turn`)
      }
      if (!missionDraftCreatedEventMatches(sourceEvent, draft)) {
        result.errors.push(`Agent mission draft ${label} has no matching MISSION_DRAFT_CREATED event`)
      }
      if (!trace || trace.tenantId !== draft.tenantId || trace.businessId !== draft.businessId
        || trace.turnId !== draft.sourceTurnId || trace.executionId !== draft.executionId
        || trace.kind === 'RETENTION_TOMBSTONE') {
        // FR-230 may redact the payload after 90 days while retaining this
        // immutable envelope. Mission recovery needs the exact linked metadata,
        // not the expired context payload itself.
        result.errors.push(`Agent mission draft ${label} has no matching source trace event`)
      }
    } else if (sourceKey === null && draft.status !== 'ERASED') {
      result.errors.push(`Agent mission draft ${label} has no stable source identity`)
    }
    if (sourceKey && seenDraftRevisions.has(sourceKey)) result.errors.push(`Agent mission draft ${label} duplicates a source revision`)
    if (sourceKey) seenDraftRevisions.add(sourceKey)
    if (draft.status === 'REVOKED' && !validSnapshotDate(draft.revokedAt)) result.errors.push(`Agent mission draft ${label} has no revocation timestamp`)
    if (draft.status === 'ERASED') {
      if (!validSnapshotDate(draft.erasedAt)) result.errors.push(`Agent mission draft ${label} has no erasure timestamp`)
      for (const field of ['sourceAgentRef', 'missionId', 'sourceTurnId', 'executionId', 'sourceEventId', 'sourceTraceEventId', 'digest', 'actorPersonId']) {
        if (draft[field] !== null) result.errors.push(`Agent mission draft ${label} retains erased ${field}`)
      }
      if (draft.snapshotJson !== '{}') result.errors.push(`Agent mission draft ${label} retains erased snapshot data`)
    }
  }
  const seenWorkItems = new Set()
  const seenTurns = new Set()
  const seenIdempotencyKeys = new Set()
  const seenSourceMissions = new Set()
  for (const row of rows) {
    const label = row?.id || '<unknown>'
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.errors.push(`Agent mission evidence ${label} is not an object`)
      continue
    }
    for (const field of ['id', 'schemaVersion', 'tenantId', 'businessId', 'workspaceId', 'projectId', 'workstreamId', 'workItemId', 'origin', 'status']) {
      if (typeof row[field] !== 'string' || !row[field].trim()) result.errors.push(`Agent mission evidence ${label} has an invalid ${field}`)
    }
    if (row.schemaVersion !== 'agent-mission-evidence.v1') result.errors.push(`Agent mission evidence ${label} has an unsupported schemaVersion`)
    if (!['LINE_JOB', 'PM_SUBMISSION'].includes(row.confirmationKind)) result.errors.push(`Agent mission evidence ${label} has an invalid confirmationKind`)
    const sourceDraft = drafts.get(row.draftId)
    if (typeof row.draftId !== 'string' || !sourceDraft) {
      result.errors.push(`Agent mission evidence ${label} has no matching Mission draft receipt`)
    } else if (row.status === 'ACTIVE' && (sourceDraft.status !== 'ACTIVE'
      || sourceDraft.sourceAgentRef !== row.sourceAgentRef || sourceDraft.missionId !== row.missionId
      || sourceDraft.revision !== row.sourceRevision || sourceDraft.digest !== row.sourceDigest)) {
      result.errors.push(`Agent mission evidence ${label} does not match its active Mission draft receipt`)
    } else if (row.status === 'ERASED' && sourceDraft.status !== 'ERASED') {
      result.errors.push(`Agent mission evidence ${label} has an active draft after evidence erasure`)
    }
    if (!AGENT_MISSION_EVIDENCE_ORIGINS.includes(row.origin)) result.errors.push(`Agent mission evidence ${label} has an invalid origin`)
    if (!AGENT_MISSION_EVIDENCE_STATES.includes(row.status)) result.errors.push(`Agent mission evidence ${label} has an invalid status`)
    if (!Number.isInteger(row.sourceRevision) || row.sourceRevision < 1) result.errors.push(`Agent mission evidence ${label} has an invalid sourceRevision`)
    if (!validSnapshotDate(row.createdAt)) result.errors.push(`Agent mission evidence ${label} has an invalid createdAt`)
    const work = workItems.get(row.workItemId)
    if (!work || work.workstreamId !== row.workstreamId || work.deletedAt !== null) {
      result.errors.push(`Agent mission evidence ${label} has no matching active WorkItem/workstream`)
    }
    const stream = workstreams.get(row.workstreamId)
    const project = projects.get(row.projectId)
    const workspace = workspaces.get(row.workspaceId)
    const business = businesses.get(row.businessId)
    if (!stream || stream.projectId !== row.projectId || !project || project.businessId !== row.businessId
      || project.workspaceId !== row.workspaceId || !workspace || workspace.businessId !== row.businessId
      || workspace.tenantId !== row.tenantId || !business || business.tenantId !== row.tenantId) {
      result.errors.push(`Agent mission evidence ${label} has inconsistent Workspace/Project/Workstream scope`)
    }
    if (seenWorkItems.has(row.workItemId)) result.errors.push(`Agent mission evidence ${label} duplicates a WorkItem`)
    seenWorkItems.add(row.workItemId)
    if (row.sourceAgentRef && row.missionId) {
      const sourceMission = `${row.sourceAgentRef}|${row.missionId}`
      if (seenSourceMissions.has(sourceMission)) result.errors.push(`Agent mission evidence ${label} duplicates a source Mission`)
      seenSourceMissions.add(sourceMission)
    }
    if (row.status === 'ACTIVE') {
      if (!Number.isInteger(row.workItemVersion) || row.workItemVersion < 1) result.errors.push(`Agent mission evidence ${label} has an invalid workItemVersion`)
      if (typeof row.sourceDigest !== 'string' || !/^[a-f0-9]{64}$/i.test(row.sourceDigest)) result.errors.push(`Agent mission evidence ${label} has an invalid sourceDigest`)
      if (typeof row.missionSnapshotDigest !== 'string' || !/^[a-f0-9]{64}$/i.test(row.missionSnapshotDigest)) result.errors.push(`Agent mission evidence ${label} has an invalid missionSnapshotDigest`)
      if (row.confirmationKind === 'PM_SUBMISSION' && (!validSnapshotDate(row.submittedAt)
        || typeof row.submittedByPersonId !== 'string' || !row.submittedByPersonId.trim())) {
        result.errors.push(`Agent mission evidence ${label} has no accountable PM submitter`)
      }
      if (typeof row.actorId !== 'string' || !row.actorId.trim()) result.errors.push(`Agent mission evidence ${label} has no authenticated actor`)
      if (typeof row.idempotencyKey !== 'string' || !row.idempotencyKey.trim()) result.errors.push(`Agent mission evidence ${label} has no idempotency key`)
      const idempotencyKey = `${row.tenantId}|${row.businessId}|${row.idempotencyKey}`
      if (row.idempotencyKey && seenIdempotencyKeys.has(idempotencyKey)) result.errors.push(`Agent mission evidence ${label} duplicates an idempotency key`)
      if (row.idempotencyKey) seenIdempotencyKeys.add(idempotencyKey)
      try {
        const missionSnapshot = JSON.parse(row.missionSnapshotJson)
        if (!missionSnapshot || typeof missionSnapshot !== 'object' || Array.isArray(missionSnapshot)) throw new Error('not an object')
      } catch {
        result.errors.push(`Agent mission evidence ${label} has invalid missionSnapshotJson`)
      }
      if (row.origin === 'AGENT_DRAFT_HUMAN_CONFIRMED'
        && (typeof row.sourceTurnId !== 'string' || typeof row.sourceEventId !== 'string'
          || typeof row.sourceTraceEventId !== 'string' || typeof row.executionId !== 'string'
          || !['LINE_JOB', 'PM_SUBMISSION'].includes(row.confirmationKind)
          || (row.confirmationKind === 'LINE_JOB'
            && (typeof row.confirmationJobId !== 'string' || typeof row.confirmationInboundMessageId !== 'string'
              || typeof row.confirmationActorId !== 'string' || row.actorId !== row.confirmationActorId
              || !Number.isInteger(row.confirmationIdentityVersion)))
          || (row.confirmationKind === 'PM_SUBMISSION'
            && (typeof row.submittedByPersonId !== 'string' || !row.submittedByPersonId.trim()
              || !validSnapshotDate(row.submittedAt))))) {
        result.errors.push(`Agent mission evidence ${label} has no Agent draft and distinct human confirmation turn/proposal reference`)
      }
      if (row.sourceTurnId) {
        const key = `${row.tenantId}|${row.businessId}|${row.sourceTurnId}|${row.origin}`
        if (seenTurns.has(key)) result.errors.push(`Agent mission evidence ${label} duplicates a source turn`)
        seenTurns.add(key)
      }
      if (row.origin === 'AGENT_DRAFT_HUMAN_CONFIRMED' && row.status !== 'ERASED') {
        const sourceJob = jobs.get(row.sourceTurnId)
        const sourceEvent = auditEvents.get(row.sourceEventId)
        if (!sourceJob || sourceJob.tenantId !== row.tenantId || sourceJob.businessId !== row.businessId
          || sourceJob.errorCode === 'PDPA_ERASURE' || sourceJob.executionId !== row.executionId) {
          result.errors.push(`Agent mission evidence ${label} has no matching retained source turn`)
        }
        if (row.confirmationKind === 'LINE_JOB') {
          const confirmationJob = jobs.get(row.confirmationJobId)
          if (!confirmationJob || confirmationJob.tenantId !== row.tenantId || confirmationJob.businessId !== row.businessId
            || confirmationJob.errorCode === 'PDPA_ERASURE' || confirmationJob.inboundMessageId !== row.confirmationInboundMessageId
            || confirmationJob.executionId !== row.confirmationExecutionId) {
            result.errors.push(`Agent mission evidence ${label} has no matching retained human confirmation job`)
          }
        } else if (row.confirmationKind === 'PM_SUBMISSION' && row.submittedByPersonId === row.actorId) {
          // A PM submitter may be the source actor, but accountability is recorded
          // separately and must not be inferred from the Agent draft author.
        }
        if (row.confirmationKind === 'LINE_JOB') {
          // Legacy LINE confirmation evidence remains tied to its original proposal event.
          if (!sourceEvent || sourceEvent.entityType !== 'LINE_WORK_PROPOSAL' || sourceEvent.requestId !== row.sourceTurnId
            || sourceEvent.tenantId !== row.tenantId || sourceEvent.businessId !== row.businessId || sourceEvent.actorId !== row.actorId) {
            result.errors.push(`Agent mission evidence ${label} has no matching legacy LINE proposal event`)
          }
        } else {
          const draft = drafts.get(row.draftId)
          if (!draft || draft.status === 'ERASED' || draft.id !== row.draftId
            || draft.sourceEventId !== row.sourceEventId || draft.sourceTraceEventId !== row.sourceTraceEventId
            || draft.sourceTurnId !== row.sourceTurnId || draft.executionId !== row.executionId
            || draft.sourceAgentRef !== row.sourceAgentRef || draft.missionId !== row.missionId
            || draft.actorPersonId !== row.actorId || draft.tenantId !== row.tenantId
            || draft.businessId !== row.businessId || draft.workspaceId !== row.workspaceId
            || draft.projectId !== row.projectId || draft.workstreamId !== row.workstreamId
            || draft.digest !== row.sourceDigest || draft.revision !== row.sourceRevision
            || !missionDraftCreatedEventMatches(sourceEvent, draft)) {
            result.errors.push(`Agent mission evidence ${label} has no matching persisted MISSION_DRAFT_CREATED event and draft`)
          }
        }
        const trace = traceEvents.get(row.sourceTraceEventId)
        if (!trace || trace.tenantId !== row.tenantId || trace.businessId !== row.businessId
          || trace.turnId !== row.sourceTurnId || trace.executionId !== row.executionId
          || trace.kind === 'RETENTION_TOMBSTONE') {
          // Retention keeps source-event identity/scope as provenance; an
          // expired payload is not needed to validate this linked envelope.
          result.errors.push(`Agent mission evidence ${label} has no matching source execution trace event`)
        }
      }
    }
    if (row.status === 'REVOKED' && !validSnapshotDate(row.revokedAt)) result.errors.push(`Agent mission evidence ${label} has no revocation timestamp`)
    if (row.status === 'ERASED') {
      if (!validSnapshotDate(row.erasedAt)) result.errors.push(`Agent mission evidence ${label} has no erasure tombstone timestamp`)
      for (const field of ['sourceTurnId', 'executionId', 'sourceEventId', 'sourceTraceEventId', 'confirmationJobId',
        'confirmationInboundMessageId', 'confirmationExecutionId', 'sourceDigest', 'missionSnapshotDigest',
        'idempotencyKey', 'sourceAgentRef', 'missionId', 'actorId', 'submittedByPersonId', 'submittedAt',
        'confirmationActorId', 'channelIdentityId', 'confirmationIdentityVersion',
        'channelIdentityLinkedAt', 'revokedAt', 'revokedByPersonId']) {
        if (row[field] !== null) result.errors.push(`Agent mission evidence ${label} retains erased ${field}`)
      }
      if (row.missionSnapshotJson !== '{}') result.errors.push(`Agent mission evidence ${label} retains erased mission snapshot data`)
    }
  }
  const referencedMissionEventIds = new Set(draftRows
    .filter(draft => draft && draft.status !== 'ERASED' && typeof draft.sourceEventId === 'string')
    .map(draft => draft.sourceEventId))
  for (const event of (Array.isArray(tables.auditEvent) ? tables.auditEvent : [])) {
    if (event?.entityType !== 'AGENT_MISSION_DRAFT' || event?.action !== 'MISSION_DRAFT_CREATED'
      || referencedMissionEventIds.has(event.id)) continue
    if (!missionDraftTombstoneEventMatches(event)) {
      result.errors.push(`Agent mission source event ${event?.id || '<unknown>'} is neither linked to a draft nor a minimal erasure tombstone`)
    }
  }
  if (!result.errors.length) result.status = 'AVAILABLE'
  return result
}

function missionDraftCreatedEventMatches(event, draft) {
  if (!event || !draft || event.entityType !== 'AGENT_MISSION_DRAFT'
    || event.entityId !== draft.missionId || event.action !== 'MISSION_DRAFT_CREATED'
    || event.actorType !== 'LINE_USER' || event.requestId !== draft.sourceTurnId
    || event.tenantId !== draft.tenantId || event.businessId !== draft.businessId
    || event.actorId !== draft.actorPersonId) return false
  let payload
  try { payload = JSON.parse(event.payloadJson) } catch { return false }
  const expectedKeys = ['schemaVersion', 'eventType', 'missionId', 'draftId', 'revision', 'sourceAgentRef',
    'sourceTurnId', 'executionId', 'sourceTraceEventId', 'actorPersonId', 'scope', 'digest']
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || Object.keys(payload).length !== expectedKeys.length
    || Object.keys(payload).some(key => !expectedKeys.includes(key))) return false
  const scope = payload.scope
  return event.id === draft.sourceEventId
    && payload.schemaVersion === 'agent-mission-draft-event.v1' && payload.eventType === 'MISSION_DRAFT_CREATED'
    && payload.draftId === draft.id && payload.missionId === draft.missionId
    && payload.revision === draft.revision && payload.sourceAgentRef === draft.sourceAgentRef
    && payload.actorPersonId === draft.actorPersonId && payload.sourceTurnId === draft.sourceTurnId
    && payload.executionId === draft.executionId
    && payload.sourceTraceEventId === draft.sourceTraceEventId && payload.digest === draft.digest
    && scope && typeof scope === 'object' && !Array.isArray(scope)
    && Object.keys(scope).length === 5
    && scope.tenantId === draft.tenantId && scope.businessId === draft.businessId
    && scope.workspaceId === draft.workspaceId && scope.projectId === draft.projectId
    && scope.workstreamId === draft.workstreamId
}

function missionDraftTombstoneEventMatches(event) {
  if (!event || event.entityType !== 'AGENT_MISSION_DRAFT' || event.action !== 'MISSION_DRAFT_CREATED'
    || typeof event.entityId !== 'string' || !event.entityId.trim() || event.actorType !== 'SYSTEM'
    || event.reason !== 'PERSON_ERASED'
    || event.actorId !== null || event.requestId !== null || event.sessionId !== null
    || event.beforeJson !== null || event.afterJson !== null) return false
  let payload
  try { payload = JSON.parse(event.payloadJson) } catch { return false }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || Object.keys(payload).length !== 3
    || Object.keys(payload).some(key => !['eventType', 'missionId', 'scope'].includes(key))) return false
  const scope = payload.scope
  return payload.eventType === 'MISSION_DRAFT_CREATED' && payload.missionId === event.entityId
    && scope && typeof scope === 'object' && !Array.isArray(scope) && Object.keys(scope).length === 5
    && scope.tenantId === event.tenantId && scope.businessId === event.businessId
    && ['tenantId', 'businessId', 'workspaceId', 'projectId', 'workstreamId'].every(key =>
      typeof scope[key] === 'string' && scope[key].trim().length > 0)
}

// @tested tests/unit/agent-mission-recovery.test.js — focused validator fixture surface.
export function validateAgentMissionEvidenceRecovery(snapshot) {
  return agentMissionEvidenceRecovery(snapshot)
}

function marketingBroadcastRecovery(snapshot) {
  const tables = snapshot?.tables || {}
  const missing = MARKETING_BROADCAST_RECOVERY_TABLES.filter((model) => !Array.isArray(tables[model]))
  const manifest = snapshot?.marketingBroadcastRecovery
  const result = {
    status: 'AVAILABLE',
    manifestVersion: manifest?.schemaVersion || null,
    errors: [],
    warnings: [],
  }
  if (manifest === undefined) {
    result.status = 'UNAVAILABLE'
    result.warnings.push('MARKETING_BROADCAST_RECOVERY_UNAVAILABLE: snapshot has no broadcast recovery manifest')
    return result
  }
  if (manifest !== undefined && (
    !manifest || typeof manifest !== 'object' || Array.isArray(manifest)
    || manifest.schemaVersion !== MARKETING_BROADCAST_RECOVERY_MANIFEST_VERSION
    || JSON.stringify(manifest.requiredTables) !== JSON.stringify(MARKETING_BROADCAST_RECOVERY_TABLES)
  )) result.errors.push(`Invalid Marketing broadcast recovery manifest (expected ${MARKETING_BROADCAST_RECOVERY_MANIFEST_VERSION})`)
  if (manifest !== undefined && missing.length) for (const model of missing) result.errors.push(`Marketing broadcast recovery snapshot is missing required table: ${model}`)
  if (result.errors.length) {
    result.status = 'INVALID'
    return result
  }
  if (missing.length) {
    result.status = 'UNAVAILABLE'
    result.warnings.push(`MARKETING_BROADCAST_RECOVERY_UNAVAILABLE: snapshot is missing ${missing.join(', ')}`)
    return result
  }

  const tenants = new Map((tables.tenant || []).map((row) => [row.id, row]))
  const businesses = new Map((tables.business || []).map((row) => [row.id, row]))
  const accounts = new Map((tables.lineOaAccount || []).map((row) => [row.id, row]))
  const content = new Map((tables.marketingContentVersion || []).map((row) => [row.id, row]))
  const briefs = new Map((tables.marketingContentBrief || []).map((row) => [row.id, row]))
  const intents = new Map()
  const idempotency = new Set()
  const codes = new Set()
  for (const row of tables.marketingBroadcastIntent) {
    const label = row?.id || '<unknown>'
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.errors.push(`Marketing broadcast intent ${label} is not an object`)
      continue
    }
    if (intents.has(row.id)) result.errors.push(`Marketing broadcast intents reuse id ${row.id}`)
    intents.set(row.id, row)
    const business = businesses.get(row.businessId)
    const tenant = tenants.get(row.tenantId)
    if (!business || business.tenantId !== row.tenantId || !tenant) result.errors.push(`Marketing broadcast intent ${row.id} has inconsistent Business/Tenant references`)
    if (!row.code || !row.idempotencyKey || !row.createdBy) result.errors.push(`Marketing broadcast intent ${row.id} is missing identity fields`)
    if (!BROADCAST_INTENT_STATUSES.includes(row.status)) result.errors.push(`Marketing broadcast intent ${row.id} has invalid status`)
    if (!Number.isInteger(row.currentRevision) || row.currentRevision < 1) result.errors.push(`Marketing broadcast intent ${row.id} has invalid currentRevision`)
    if (!Number.isInteger(row.version) || row.version < 1) result.errors.push(`Marketing broadcast intent ${row.id} has invalid version`)
    const idempotencyKey = `${row.businessId}|${row.idempotencyKey}`
    const codeKey = `${row.businessId}|${row.code}`
    if (idempotency.has(idempotencyKey)) result.errors.push(`Marketing broadcast intents reuse idempotency key ${idempotencyKey}`)
    if (codes.has(codeKey)) result.errors.push(`Marketing broadcast intents reuse code ${codeKey}`)
    idempotency.add(idempotencyKey)
    codes.add(codeKey)
  }
  const revisions = new Map()
  for (const row of tables.marketingBroadcastIntentVersion) {
    const label = row?.id || '<unknown>'
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.errors.push(`Marketing broadcast version ${label} is not an object`)
      continue
    }
    const intent = intents.get(row.intentId)
    if (!intent) {
      result.errors.push(`Marketing broadcast version ${row.id} references a missing intent`)
      continue
    }
    const key = `${row.intentId}|${row.revision}`
    if (revisions.has(key)) result.errors.push(`Marketing broadcast versions reuse revision ${key}`)
    revisions.set(key, row)
    if (!Number.isInteger(row.revision) || row.revision < 1) result.errors.push(`Marketing broadcast version ${row.id} has invalid revision`)
    try {
      const value = parseMarketingBroadcastPayload(row.payloadJson, row.payloadHash)
      if (hashMarketingBroadcastPayload(value) !== row.payloadHash) result.errors.push(`Marketing broadcast version ${row.id} has a non-canonical payload hash`)
      const brief = briefs.get(value.content.briefId)
      const contentVersion = content.get(value.content.contentVersionId)
      if (!brief || brief.businessId !== intent.businessId) result.errors.push(`Marketing broadcast version ${row.id} references content outside its Business`)
      if (!contentVersion || contentVersion.briefId !== value.content.briefId || contentVersion.payloadHash !== value.content.payloadHash) result.errors.push(`Marketing broadcast version ${row.id} references stale content evidence`)
      if (value.account) {
        const account = accounts.get(value.account.lineOaAccountId)
        // The snapshot is historical evidence. An account version or status
        // can legitimately advance after the planning revision was recorded;
        // current freshness is resolved by the read DTO as UNAVAILABLE. The
        // recovery gate validates only that the referenced identity remains in
        // the same Business and that the immutable payload/hash is coherent.
        if (!account || account.businessId !== intent.businessId) result.errors.push(`Marketing broadcast version ${row.id} references LINE account outside its Business`)
      }
    } catch {
      result.errors.push(`Marketing broadcast version ${row.id} has an invalid payload or hash`)
    }
  }
  for (const intent of intents.values()) {
    const rows = tables.marketingBroadcastIntentVersion.filter((row) => row.intentId === intent.id).sort((a, b) => a.revision - b.revision)
    if (!rows.some((row) => row.revision === 1)) result.errors.push(`Marketing broadcast intent ${intent.id} is missing revision 1`)
    if (!rows.some((row) => row.revision === intent.currentRevision)) result.errors.push(`Marketing broadcast intent ${intent.id} is missing current revision ${intent.currentRevision}`)
    for (let index = 0; index < rows.length; index += 1) if (rows[index].revision !== index + 1) result.errors.push(`Marketing broadcast intent ${intent.id} has a non-contiguous revision history`)
  }
  if (result.errors.length) result.status = 'INVALID'
  return result
}

// @req FR-252 — offline protected export shares extraction/redaction without
// writing an audit or selecting an ambient application database.
// @tested tests/integration/phase-b-web-recovery.test.js
function assertNoReservedRecoveryRefs(snapshot, transferPermit = null) {
  if (managedBlobTransferSnapshotPermitJob(transferPermit)
    || managedBlobTransferImportState(snapshot, transferPermit)) return
  for (const model of ['fileAsset', 'projectFile']) for (const row of snapshot?.tables?.[model] || []) {
    if (typeof row.blobRef !== 'string' || !row.blobRef.startsWith('s3-business:')) continue
    let decoded
    try { decoded = decodeURIComponent(row.blobRef) } catch { throw recoveryError(409, 'MANAGED_BLOB_TRANSFER_REQUIRED') }
    if (/^s3-business:\/\/(asset|catalog)\/[^/]+\/(asset-evidence|business-catalog)\/[^/]+\/[^/]+\/recovery(?:\/|\?)/.test(decoded)) {
      throw recoveryError(409, 'MANAGED_BLOB_TRANSFER_REQUIRED')
    }
  }
}

async function assertTransferRetentionSafeInTransaction(tx, snapshot) {
  const tables = snapshot?.tables
  const refusal = () => { throw new BackupRestoreSafetyError('MANAGED_BLOB_TRANSFER_RETENTION_UNPROVEN', 'Managed blob transfer refused') }
  if (!tables || !Array.isArray(tables.person) || !Array.isArray(tables.customerLegalHold)
    || !Array.isArray(tables.legalHoldArchiveKey)) refusal()

  // This bounded TEST lane does not merge target tombstones or retained legal
  // evidence. If either exists on the target or in the source package, there is
  // no approved disposition contract for replacing it, so stop before writes.
  const now = new Date()
  const [erasedTargetCount, activeHoldCount, targetHoldKeyCount] = await Promise.all([
    tx.person.count({ where: { accessDisabledReason: 'ERASED' } }),
    tx.customerLegalHold.count({ where: { endDate: { gt: now } } }),
    tx.legalHoldArchiveKey.count(),
  ])
  const sourceHolds = tables.customerLegalHold.some(row => row?.endDate && new Date(row.endDate) > now)
  const sourceErased = tables.person.filter(row => row?.accessDisabledReason === 'ERASED')
  if (erasedTargetCount || activeHoldCount || targetHoldKeyCount || sourceHolds || tables.legalHoldArchiveKey.length) refusal()

  const erasedIds = new Set(sourceErased.map(row => row.id))
  if (sourceErased.some(row => row.displayName !== '[erased]' || row.email != null || row.accessDisabledAt == null)) refusal()
  for (const model of ['personCredential', 'passwordResetToken']) {
    if (!Array.isArray(tables[model]) || tables[model].some(row => erasedIds.has(row.personId))) refusal()
  }
  for (const model of ['session', 'membership', 'roleBinding']) {
    if (!Array.isArray(tables[model])) refusal()
    if (tables[model].some(row => erasedIds.has(row.personId)
      && (model === 'session' ? row.status === 'ACTIVE' && row.revokedAt == null
        : LIVE_GRANT_STATUSES.includes(row.status)))) refusal()
  }
  for (const model of ['externalIdentity', 'channelIdentity']) {
    if (!Array.isArray(tables[model])) refusal()
    if (tables[model].some(row => erasedIds.has(row.personId)
      && (model === 'externalIdentity' ? row.revokedAt == null : row.status !== 'REVOKED'))) refusal()
  }
  return true
}

export async function assertManagedBlobTransferRetentionSafe(db, snapshot) {
  const run = tx => assertTransferRetentionSafeInTransaction(tx, snapshot)
  return typeof db?.$transaction === 'function'
    ? db.$transaction(run, { isolationLevel: 'Serializable', maxWait: 10_000, timeout: 30_000 })
    : run(db)
}

export async function extractSnapshot({
  db,
  includeBinaryContent = false,
  env = process.env,
  filesystemPort = createLocalFilesystemPort({ env }),
  transferPermit = null,
} = {}) {
  if (!db) throw new Error('SNAPSHOT_DATABASE_REQUIRED')
  const transferJobId = managedBlobTransferSnapshotPermitJob(transferPermit)
  await assertOfficeDesignBackupSafe(db)
  await assertRecoverySnapshotQuiescent(db, isPostgres(db) || db._activeProvider === 'postgresql',
    transferJobId ? { ignoreTransferJobId: transferJobId } : {})
  await assertMarketingReportBackupSafe(db)
  const visibility = await readPhaseBCounts(db)
  if (visibility.status !== 'FULL') throw new PhaseBRecoveryError(
    'PHASE_B_EXPORT_COMPLETENESS_UNAVAILABLE',
    'Complete Phase B visibility is unavailable; use the protected offline export command',
  )
  const snapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    phaseBRecovery: {
      version: PHASE_B_RECOVERY_MANIFEST_VERSION,
      requiredTables: [...PHASE_B_FAMILY_DELEGATES],
    },
    genesisRag17Recovery: {
      schemaVersion: GENESIS_RAG17_RECOVERY_MANIFEST_VERSION,
      requiredTables: [...GENESIS_RAG17_RECOVERY_TABLES],
    },
    knowledgeAdmissionRecovery: { schemaVersion: 'knowledge-admission-recovery.v1', requiredTables: [...KNOWLEDGE_ADMISSION_TABLES] },
    knowledgeArtifactStorageRecovery: { schemaVersion: KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_MANIFEST_VERSION, requiredTables: [...KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_TABLES] },
    marketingBroadcastRecovery: {
      schemaVersion: MARKETING_BROADCAST_RECOVERY_MANIFEST_VERSION,
      requiredTables: [...MARKETING_BROADCAST_RECOVERY_TABLES],
    },
    commerceBillingRecovery: {
      schemaVersion: COMMERCE_BILLING_RECOVERY_MANIFEST_VERSION,
      requiredTables: [...COMMERCE_BILLING_RECOVERY_TABLES],
    },
    inventoryStocktakeRecovery: {
      schemaVersion: INVENTORY_STOCKTAKE_RECOVERY_MANIFEST_VERSION,
      requiredTables: [...INVENTORY_STOCKTAKE_RECOVERY_TABLES],
    },
    lineWorkerMemoryRecovery: {
      schemaVersion: LINE_WORKER_MEMORY_RECOVERY_MANIFEST_VERSION,
      requiredTables: [...LINE_WORKER_MEMORY_RECOVERY_TABLES],
    },
    agentMissionEvidenceRecovery: {
      schemaVersion: AGENT_MISSION_EVIDENCE_RECOVERY_VERSION,
      requiredTables: [...AGENT_MISSION_EVIDENCE_RECOVERY_TABLES],
    },
    pricingRecovery: { schemaVersion: PRICING_RECOVERY_MANIFEST_VERSION, requiredTables: [...PRICING_RECOVERY_TABLES] },
    tables: {},
  }
  for (const model of SNAPSHOT_MODELS) {
    const rows = await db[model].findMany()
    // Ciphertext is still a credential capability on the installation that has
    // its key. It has no place in a portable business snapshot.
    snapshot.tables[model] = model === 'lineConversationJob'
      ? rows.map(({ sealedReplyToken, ...row }) => row)
      : rows
  }
  assertNoReservedRecoveryRefs(snapshot, transferPermit)

  const mounts = includeBinaryContent
    ? await db.localWorkspaceMount.findMany({ where: { status: 'ACTIVE' }, orderBy: { updatedAt: 'desc' } })
    : []
  const mountByBusiness = new Map()
  for (const mount of mounts) if (!mountByBusiness.has(mount.businessId)) mountByBusiness.set(mount.businessId, mount)
  snapshot.fileContentManifest = []
  for (const asset of localAssets(snapshot)) {
    const entry = {
      fileId: asset.id, businessId: asset.businessId, relativePath: asset.relativePath,
      sha256: asset.sha256 || null, size: asset.size, contentIncluded: false,
    }
    if (includeBinaryContent) {
      const mount = mountByBusiness.get(asset.businessId)
      if (mount) {
        try {
          assertLocalMountRootApproved(mount.rootPath, { env })
          const content = await filesystemPort.read({ mountRoot: mount.rootPath, relativePath: asset.relativePath })
          entry.contentIncluded = true
          entry.contentBase64 = content.toString('base64')
        } catch (error) {
          // The manifest travels with the snapshot; it never carries a host path.
          entry.contentError = pathFreeLocalFileError(error)?.message || 'Content unavailable'
        }
      } else entry.contentError = 'Active remount unavailable'
    }
    snapshot.fileContentManifest.push(entry)
  }
  return snapshot
}

export async function exportSnapshot({
  db = prisma,
  includeBinaryContent = false,
  env = process.env,
  filesystemPort = createLocalFilesystemPort({ env }),
} = {}) {
  const extract = tx => extractSnapshot({ db: tx, includeBinaryContent, env, filesystemPort })
  const snapshot = typeof db.$transaction === 'function'
    ? await db.$transaction(extract, { isolationLevel: 'Serializable', maxWait: 10_000, timeout: 120_000 })
    : await extract(db)
  await recordAudit(db, {
    entityType: 'SNAPSHOT', entityId: 'local', action: 'EXPORTED',
    payload: { counts: Object.fromEntries(Object.entries(snapshot.tables).map(([key, rows]) => [key, rows.length])), includeBinaryContent },
  })
  return snapshot
}

const BUSINESS_PROVISIONING_FIELDS = Object.freeze([
  'provisioningTemplateId', 'provisioningTemplateVersion',
  'provisioningTemplateDigest', 'provisioningSnapshotJson',
])

// Missing properties are legacy unavailable evidence. Explicit null values and
// explicit empty arrays retain the established operator-confirmed replacement
// semantics. Neither form causes this reader to provision a template.
function businessProvisioningRecovery(snapshot) {
  const tables = snapshot?.tables || {}
  const businesses = Array.isArray(tables.business) ? tables.business : []
  const workspaces = Array.isArray(tables.workspace) ? tables.workspace : []
  const tenants = new Map((Array.isArray(tables.tenant) ? tables.tenant : []).map(row => [row?.id, row]))
  const portfolioIds = new Set((Array.isArray(tables.portfolio) ? tables.portfolio : []).map(row => row?.id))
  const businessById = new Map(businesses.map(row => [row?.id, row]))
  const owns = (row, key) => row != null && Object.prototype.hasOwnProperty.call(row, key)
  const fieldsAvailable = Array.isArray(tables.business) && Array.isArray(tables.workspace)
    && businesses.every(row => BUSINESS_PROVISIONING_FIELDS.every(key => owns(row, key)))
    && workspaces.every(row => owns(row, 'provisioningKey'))
  const errors = []
  try {
    for (const workspace of workspaces) {
      if (workspace?.provisioningKey == null) continue
      const business = businessById.get(workspace.businessId)
      if (workspace.provisioningKey !== 'STANDARD_DEFAULT' || !business
        || !BUSINESS_PROVISIONING_FIELDS.every(key => business[key] != null)) {
        throw new Error('Keyed Business Space has no complete matching Business template')
      }
    }
    for (const business of businesses) {
      const keyed = workspaces.filter(row => row?.businessId === business?.id && row.provisioningKey != null)
      if (!BUSINESS_PROVISIONING_FIELDS.some(key => business?.[key] != null) && keyed.length === 0) continue
      if (keyed.length !== 1) throw new Error('Marked Business requires exactly one default Space')
      const tenant = tenants.get(business.tenantId)
      if (!tenant || !portfolioIds.has(tenant.portfolioId)) throw new Error('Marked Business has no recoverable Tenant/Portfolio ancestry')
      validateStoredBusinessProvisioning({ ...business, tenant }, keyed[0])
    }
  } catch (error) {
    errors.push(`Business provisioning recovery is invalid: ${error.code || error.message}`)
  }
  return { status: errors.length ? 'INVALID' : fieldsAvailable ? 'AVAILABLE' : 'UNAVAILABLE', errors }
}

async function liveBusinessProvisioningCounts(db) {
  return {
    business: await db.business.count({ where: { OR: BUSINESS_PROVISIONING_FIELDS.map(key => ({ [key]: { not: null } })) } }),
    workspace: await db.workspace.count({ where: { provisioningKey: { not: null } } }),
  }
}

export function previewSnapshot(snapshot, { remounts = [] } = {}) {
  const errors = dependencyHandoffRecoveryErrors(snapshot)
  if (unsupportedMarketingReportSnapshot(snapshot)) errors.push('MARKETING_REPORT_LEGACY_BACKUP_UNSUPPORTED')
  const warnings = []
  const retentionOverrideRecoveryResult = tenantRetentionOverrideRecovery(snapshot)
  errors.push(...retentionOverrideRecoveryResult.errors)
  let recovery = { status: 'UNKNOWN', manifestVersion: null }
  let artifactStorageRecovery = { status: 'UNKNOWN', manifestVersion: null }
  if (!snapshot || typeof snapshot !== 'object') errors.push('Snapshot is not an object')
  else {
    if (snapshot.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) errors.push(`Unsupported snapshot schemaVersion: ${snapshot.schemaVersion} (expected ${SNAPSHOT_SCHEMA_VERSION})`)
    if (!snapshot.tables || typeof snapshot.tables !== 'object') errors.push('Snapshot has no tables')
    const manifest = recoveryManifest(snapshot)
    const admission = admissionRecoveryManifest(snapshot)
    const artifactStorage = knowledgeArtifactStorageRecoveryManifest(snapshot)
    errors.push(...admission.errors)
    warnings.push(...admission.warnings)
    errors.push(...artifactStorage.errors)
    errors.push(...manifest.errors)
    warnings.push(...manifest.warnings)
    recovery = manifest.recovery
    artifactStorageRecovery = artifactStorage.recovery
  }
  const provisioning = businessProvisioningRecovery(snapshot)
  errors.push(...provisioning.errors)
  if (errors.length) return {
    valid: false, errors, warnings, recovery, artifactStorageRecovery, counts: null,
    businessProvisioningRecovery: provisioning,
    retentionOverrideRecovery: retentionOverrideRecoveryResult,
    ...(retentionOverrideRecoveryResult.errors.length
      ? { errorCode: 'BACKUP_RETENTION_OVERRIDE_INVALID' }
      : provisioning.errors.length ? { errorCode: 'BACKUP_BUSINESS_PROVISIONING_RECOVERY_INVALID' } : {}),
  }
  const counts = Object.fromEntries(SNAPSHOT_MODELS.map((model) => [model, Array.isArray(snapshot.tables[model]) ? snapshot.tables[model].length : 0]))
  const remounted = new Set(remounts.map((mount) => mount.businessId))
  const businessIds = [...new Set(localAssets(snapshot).map((asset) => asset.businessId))]
  const included = new Set(contentManifest(snapshot).filter((entry) => entry.contentIncluded).map((entry) => entry.fileId))
  return {
    valid: true, errors: [], warnings, recovery, artifactStorageRecovery, businessProvisioningRecovery: provisioning, counts, exportedAt: snapshot.exportedAt || null,
    retentionOverrideRecovery: retentionOverrideRecoveryResult,
    mountRequiredBusinessIds: businessIds.filter((businessId) => !remounted.has(businessId)).sort(),
    missingContentFileIds: localAssets(snapshot).filter((asset) => !included.has(asset.id)).map((asset) => asset.id).sort(),
  }
}

// Offline recovery reuses every existing protected-family validator and the
// archive chain's normalized order without invoking the web authority wrapper.
export function validateSnapshotRecovery(snapshot, { remounts = [] } = {}) {
  try { assertNoReservedRecoveryRefs(snapshot) } catch (error) {
    if (error?.code !== 'MANAGED_BLOB_TRANSFER_REQUIRED') throw error
    return { valid: false, errorCode: 'MANAGED_BLOB_TRANSFER_REQUIRED',
      errors: ['Managed recovery references require supported backup transfer'], warnings: [] }
  }
  const base = previewSnapshot(snapshot, { remounts })
  if (!base.valid) return base
  const recoveries = {
    billingRecovery: commerceBillingRecovery(snapshot),
    inventoryStocktakeRecovery: inventoryStocktakeRecovery(snapshot),
    lineWorkerMemoryRecovery: lineWorkerMemoryRecovery(snapshot),
    agentMissionEvidenceRecovery: agentMissionEvidenceRecovery(snapshot),
    marketingBroadcastRecovery: marketingBroadcastRecovery(snapshot),
    archiveRecovery: archiveRecovery(snapshot),
    usageEventRollupRecovery: usageRollupRecovery(snapshot),
    pricingRecovery: pricingRecovery(snapshot),
  }
  const errors = [...base.errors, ...Object.values(recoveries).flatMap(result => result.errors)]
  return {
    ...base, ...recoveries, valid: errors.length === 0, errors,
    warnings: [...base.warnings, ...Object.values(recoveries).flatMap(result => result.warnings)],
  }
}

export async function previewImport(snapshot, { remounts = [], db = prisma, viewer, nested = false, transferPermit = null } = {}) {
  // `nested` is importSnapshot's own dry run — the caller already proved
  // authority and will record one BACKUP_RESTORE use, so a second
  // BACKUP_PREVIEW row here would double-count one act.
  requireViewer(viewer, 'backup restore')
  assertOperator(viewer, RESTORE_DENIED)
  await assertOfficeDesignBackupSafe(db,snapshot)
  assertNoReservedRecoveryRefs(snapshot, transferPermit)
  await assertMarketingReportBackupSafe(db, snapshot)
  const base = previewSnapshot(snapshot, { remounts })
  if (!base.valid) {
    if (!nested) await assertRestoreOperator(viewer, 'BACKUP_PREVIEW')
    return base
  }
  // A legacy 1.0 artifact can be read and restored on an installation that has
  // no Business agent config yet. Once rows exist, silently treating the
  // absent table as [] would erase the config and its attributed audit event.
  // Refuse before destructive replacement; the authorized preview still
  // records operator use under FR-197, including a protected-data refusal.
  if (!Array.isArray(snapshot?.tables?.businessAgentConfig)) {
    const liveConfigCount = await db.businessAgentConfig.count()
    if (liveConfigCount > 0) {
      if (!nested) await assertRestoreOperator(viewer, 'BACKUP_PREVIEW')
      const message = 'Business agent configuration recovery is unavailable while the installation contains configuration rows; refusing a restore that would erase them'
      return {
        ...base,
        valid: false,
        errorCode: 'BACKUP_BUSINESS_AGENT_CONFIG_RECOVERY_UNAVAILABLE',
        errors: [message],
        businessAgentConfigRecovery: { status: 'UNAVAILABLE', liveConfigCount },
        current: { businessAgentConfig: liveConfigCount },
        wouldReplace: true,
      }
    }
  }
  if (base.businessProvisioningRecovery.status === 'UNAVAILABLE') {
    const live = await liveBusinessProvisioningCounts(db)
    if (live.business > 0 || live.workspace > 0) {
      if (!nested) await assertRestoreOperator(viewer, 'BACKUP_PREVIEW')
      return {
        ...base, valid: false, errorCode: 'BACKUP_BUSINESS_PROVISIONING_RECOVERY_UNAVAILABLE',
        errors: ['Legacy provisioning fields are unavailable while live Business templates or default Space keys exist; refusing replacement'],
        businessProvisioningRecovery: { ...base.businessProvisioningRecovery, live },
        wouldReplace: true,
      }
    }
  }
  if (!nested) await assertRestoreOperator(viewer, 'BACKUP_PREVIEW')
  const billing = commerceBillingRecovery(snapshot)
  const marketingBroadcast = marketingBroadcastRecovery(snapshot)
  const inventory = inventoryStocktakeRecovery(snapshot)
  const lineWorkerMemory = lineWorkerMemoryRecovery(snapshot)
  const missionEvidence = agentMissionEvidenceRecovery(snapshot)
  const archive = archiveRecovery(snapshot)
  const usageRollup = usageRollupRecovery(snapshot)
  const pricing = pricingRecovery(snapshot)
  const artifactStorage = knowledgeArtifactStorageRecoveryManifest(snapshot)
  const current = {}
  for (const model of SNAPSHOT_MODELS) {
    if (!PHASE_B_FAMILY_DELEGATES.includes(model)) current[model] = await db[model].count()
  }
  if (artifactStorage.recovery.status === 'UNAVAILABLE' && KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_TABLES.some((model) => current[model] > 0)) {
    artifactStorage.errors.push('Knowledge artifact storage recovery is unavailable while the installation contains object references or operation rows; refusing a restore that would erase recovery evidence')
    artifactStorage.recovery.status = 'INVALID'
  }
  const currentMemoryJobs = await db.lineConversationJob.count({ where: {
    OR: [{ memorySyncOptIn: true }, { episodicMemoryOptIn: true }, { memoryDeliveryState: { not: 'NONE' } }],
  } })
  const currentMemoryEvidence = await db.agentTraceEvent.count({ where: { kind: { in: [...LINE_WORKER_MEMORY_TRACE_KINDS] } } })
  const currentMemoryProjections = await db.memoryProjectionReceipt.count()
  const currentMissionEvidence = (current.agentMissionEvidence ?? 0) + (current.agentMissionDraft ?? 0)
  // An older snapshot may be useful for read-only inspection, but importing it
  // while any billing row exists would silently turn omitted arrays into deletes.
  // An installation with no billing rows can still restore the older snapshot;
  // the explicit UNAVAILABLE status tells the operator that this feature had no
  // recoverable source in that artifact.
  if (billing.status === 'UNAVAILABLE' && COMMERCE_BILLING_RECOVERY_TABLES.some((model) => current[model] > 0)) {
    billing.errors.push('Commerce billing recovery is unavailable while the installation contains billing rows; refusing a restore that would erase evidence')
  }
  // A legacy snapshot can still be previewed on an empty installation, but it
  // cannot replace an installation that already contains stocktake evidence.
  // That would erase pending observations and the fence revision that protects
  // later ledger reads without giving the operator an explicit refusal.
  if (inventory.status === 'UNAVAILABLE' && INVENTORY_STOCKTAKE_RECOVERY_TABLES.some((model) => current[model] > 0)) {
    inventory.errors.push('Inventory stocktake recovery is unavailable while the installation contains stocktake rows; refusing a restore that would erase evidence')
  }
  if (marketingBroadcast.status === 'UNAVAILABLE' && MARKETING_BROADCAST_RECOVERY_TABLES.some(model => current[model] > 0)) {
    marketingBroadcast.errors.push('Marketing broadcast recovery is unavailable while the installation contains broadcast rows; refusing a restore that would erase planning evidence')
  }
  if (lineWorkerMemory.status === 'UNAVAILABLE' && (currentMemoryJobs > 0 || currentMemoryEvidence > 0 || currentMemoryProjections > 0)) {
    lineWorkerMemory.errors.push('LINE worker memory recovery is unavailable while the installation contains enrolled jobs or memory evidence; refusing a restore that would erase evidence')
  }
  if (missionEvidence.status === 'UNAVAILABLE' && currentMissionEvidence > 0) {
    missionEvidence.errors.push('Agent mission evidence recovery is unavailable while the installation contains mission evidence; refusing a restore that would erase provenance or tombstones')
    missionEvidence.status = 'INVALID'
  }
  if (archive.status === 'UNAVAILABLE' && ARCHIVE_RECOVERY_TABLES.some((model) => current[model] > 0)) {
    archive.errors.push('Chat evidence archive recovery is unavailable while the installation contains archive keys or manifests; refusing a restore that would erase evidence')
    archive.status = 'INVALID'
  }
  if (archive.status === 'AVAILABLE' && archive.holdKeysMissing && current.legalHoldArchiveKey > 0) {
    archive.errors.push('Legal hold archive key recovery is unavailable while the installation contains legal hold keys; refusing a restore that would erase retained evidence')
    archive.status = 'INVALID'
  }
  if (usageRollup.status === 'UNAVAILABLE' && current[USAGE_ROLLUP_RECOVERY_TABLE] > 0) {
    usageRollup.errors.push('Usage event rollup recovery is unavailable while the installation contains rollup rows; refusing a restore that would erase aggregate evidence')
    usageRollup.status = 'INVALID'
  }
  if (pricing.status === 'UNAVAILABLE' && PRICING_RECOVERY_TABLES.some((model) => current[model] > 0)) {
    pricing.errors.push('Pricing recovery is unavailable while the installation contains pricing rows; refusing a restore that would erase evidence')
    pricing.status = 'INVALID'
  }
  try {
    const check = tx => assertPhaseBWebRestoreSafe(tx, snapshot)
    if (typeof db.$transaction === 'function') {
      await db.$transaction(check, { isolationLevel: 'Serializable', maxWait: 10_000, timeout: 30_000 })
    } else await check(db)
    // The guard proves both complete visibility and global zero. Never derive
    // these six counts from an unbound query that might silently filter rows.
    for (const model of PHASE_B_FAMILY_DELEGATES) current[model] = 0
  } catch (error) {
    if (!(error instanceof PhaseBRecoveryError)) throw error
    return { ...base, valid: false, errorCode: error.code, errors: [error.message], phaseBRecovery: { status: 'REFUSED' } }
  }
  return {
    ...base,
    valid: base.valid && billing.errors.length === 0 && inventory.errors.length === 0 && lineWorkerMemory.errors.length === 0 && missionEvidence.errors.length === 0 && marketingBroadcast.errors.length === 0 && archive.errors.length === 0 && usageRollup.errors.length === 0 && pricing.errors.length === 0 && artifactStorage.errors.length === 0,
    errors: [...base.errors, ...billing.errors, ...inventory.errors, ...lineWorkerMemory.errors, ...missionEvidence.errors, ...marketingBroadcast.errors, ...archive.errors, ...usageRollup.errors, ...pricing.errors, ...artifactStorage.errors],
    warnings: [...base.warnings, ...billing.warnings, ...inventory.warnings, ...lineWorkerMemory.warnings, ...missionEvidence.warnings, ...marketingBroadcast.warnings, ...archive.warnings, ...usageRollup.warnings, ...pricing.warnings],
    billingRecovery: billing,
    inventoryStocktakeRecovery: inventory,
    lineWorkerMemoryRecovery: lineWorkerMemory,
    agentMissionEvidenceRecovery: missionEvidence,
    marketingBroadcastRecovery: marketingBroadcast,
    archiveRecovery: archive,
    usageEventRollupRecovery: usageRollup,
    pricingRecovery: pricing,
    knowledgeArtifactStorageRecovery: artifactStorage,
    current,
    wouldReplace: Object.values(current).some((count) => count > 0),
  }
}

/**
 * A preview is necessarily outside the replacement transaction. Recheck the
 * only legacy omissions that can strand evidence immediately before the first
 * delete, using the transaction client so a row appearing after preview cannot
 * turn into a silent wipe.
 */
async function assertProtectedRecoveryStillSafe(tx, snapshot, preview) {
  await assertOfficeDesignBackupSafe(tx,snapshot)
  const retentionOverrides = tenantRetentionOverrideRecovery(snapshot)
  if (retentionOverrides.errors.length) {
    throw new BackupRestoreSafetyError('BACKUP_RETENTION_OVERRIDE_INVALID', retentionOverrides.errors.join('; '))
  }
  const provisioning = businessProvisioningRecovery(snapshot)
  if (provisioning.errors.length) {
    throw new BackupRestoreSafetyError('BACKUP_BUSINESS_PROVISIONING_RECOVERY_INVALID', provisioning.errors.join('; '))
  }
  if (provisioning.status === 'UNAVAILABLE') {
    const live = await liveBusinessProvisioningCounts(tx)
    if (live.business > 0 || live.workspace > 0) {
      throw new BackupRestoreSafetyError('BACKUP_BUSINESS_PROVISIONING_LIVE_DATA_APPEARED',
        'Business template or default Space evidence appeared after preview; refusing legacy replacement before deletion')
    }
  }
  if (!Array.isArray(snapshot?.tables?.businessAgentConfig) && await tx.businessAgentConfig.count() > 0) {
    throw new BackupRestoreSafetyError(
      'BACKUP_BUSINESS_AGENT_CONFIG_LIVE_DATA_APPEARED',
      'Business agent configuration recovery became unavailable while BusinessAgentConfig gained live rows; refusing to erase them',
    )
  }
  const artifactStorage = knowledgeArtifactStorageRecoveryManifest(snapshot)
  if (artifactStorage.errors.length) throw new BackupRestoreSafetyError('BACKUP_KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_INVALID', artifactStorage.errors.join('; '))
  if (artifactStorage.recovery.status === 'UNAVAILABLE') {
    for (const model of KNOWLEDGE_ARTIFACT_STORAGE_RECOVERY_TABLES) if (await tx[model].count() > 0) throw new BackupRestoreSafetyError('BACKUP_KNOWLEDGE_ARTIFACT_STORAGE_LIVE_DATA_APPEARED', `Knowledge artifact storage recovery became unavailable while ${model} gained live rows; refusing to erase evidence`)
  }
  if (preview.pricingRecovery?.status === 'UNAVAILABLE') {
    for (const model of PRICING_RECOVERY_TABLES) if (await tx[model].count() > 0) throw new BackupRestoreSafetyError('BACKUP_PRICING_RECOVERY_LIVE_DATA_APPEARED', `Pricing recovery became unavailable while ${model} gained live rows; refusing to erase evidence`)
  }
  const pricing = pricingRecovery(snapshot)
  if (pricing.errors.length) throw new BackupRestoreSafetyError('BACKUP_PRICING_RECOVERY_INVALID', pricing.errors.join('; '))
  const missionEvidence = agentMissionEvidenceRecovery(snapshot)
  if (missionEvidence.errors.length) {
    throw new BackupRestoreSafetyError('BACKUP_MISSION_EVIDENCE_RECOVERY_INVALID', missionEvidence.errors.join('; '))
  }
  if (missionEvidence.status === 'UNAVAILABLE'
    && ((await tx.agentMissionEvidence.count()) > 0 || (await tx.agentMissionDraft.count()) > 0)) {
    throw new BackupRestoreSafetyError('BACKUP_MISSION_EVIDENCE_RECOVERY_LIVE_DATA_APPEARED',
      'Agent mission evidence appeared after preview while the snapshot lacks its recovery manifest; refusing to erase provenance or tombstones')
  }
  const holdKeysMissing = preview.archiveRecovery?.status === 'AVAILABLE' && preview.archiveRecovery?.holdKeysMissing
  if (holdKeysMissing && await tx.legalHoldArchiveKey.count() > 0) {
    throw new BackupRestoreSafetyError(
      'BACKUP_ARCHIVE_RECOVERY_LIVE_DATA_APPEARED',
      'Legal hold archive key recovery is unavailable while legalHoldArchiveKey gained live rows; refusing to erase evidence',
    )
  }
  if (preview.archiveRecovery?.status === 'UNAVAILABLE') {
    for (const model of ARCHIVE_RECOVERY_TABLES) {
      const count = await tx[model].count()
      if (count > 0) {
        throw new BackupRestoreSafetyError(
          'BACKUP_ARCHIVE_RECOVERY_LIVE_DATA_APPEARED',
          `Chat evidence archive recovery became unavailable while ${model} gained live rows; refusing to erase evidence`,
        )
      }
    }
  }
  if (preview.usageEventRollupRecovery?.status === 'UNAVAILABLE') {
    const count = await tx[USAGE_ROLLUP_RECOVERY_TABLE].count()
    if (count > 0) {
      throw new BackupRestoreSafetyError(
        'BACKUP_USAGE_ROLLUP_RECOVERY_LIVE_DATA_APPEARED',
        'Usage event rollup recovery became unavailable while live rollup rows appeared; refusing to erase aggregate evidence',
      )
    }
  }
  // Re-run the pure chain check inside the transaction as well. It is cheap,
  // makes the destructive boundary self-contained and prevents a future caller
  // from bypassing preview's normalized order.
  const archive = archiveRecovery(snapshot)
  if (archive.errors.length) {
    throw new BackupRestoreSafetyError('BACKUP_ARCHIVE_MANIFEST_INVALID', archive.errors.join('; '))
  }
}

/** Restore is recovery of evidence, never authorization to repeat an external send. */
export function restoredRow(model, row, { lineWorkerMemoryRecovery } = {}) {
  if (model === 'agentApprovalRequest') {
    const terminal = new Set(['REJECTED', 'EXPIRED', 'STALE', 'EXECUTED', 'RESTORE_INVALIDATED'])
    if (terminal.has(row.status)) return row
    return { ...row, status: 'RESTORE_INVALIDATED', version: (row.version ?? 1) + 1 }
  }
  if (model === 'lineOaAccount') return {
    ...row, serverEnabled: false, transportEpoch: (row.transportEpoch ?? 1) + 1,
    version: (row.version ?? 1) + 1,
  }
  if (model !== 'lineConversationJob') return row
  const { sealedReplyToken, ...rest } = row
  const preserveMemoryRecovery = lineWorkerMemoryRecovery?.status === 'AVAILABLE'
  const memory = preserveMemoryRecovery
    ? { memorySyncOptIn: row.memorySyncOptIn, episodicMemoryOptIn: row.episodicMemoryOptIn === true,
      episodicWorkspaceId: row.episodicWorkspaceId ?? null, episodicProjectId: row.episodicProjectId ?? null,
      memoryDeliveryState: row.memoryDeliveryState,
      memoryDeliveryAttempts: row.memoryDeliveryAttempts, memoryDeliveryNextAttemptAt: row.memoryDeliveryNextAttemptAt,
      memoryDeliveryLeaseUntil: null }
    : { audienceKind: 'DIRECT', memorySyncOptIn: false, episodicMemoryOptIn: false, episodicWorkspaceId: null,
      episodicProjectId: null, memoryDeliveryState: 'NONE', memoryDeliveryAttempts: 0,
      memoryDeliveryNextAttemptAt: null, memoryDeliveryLeaseUntil: null }
  const restored = { ...rest, sealedReplyToken: null, claimantId: null, leaseExpiresAt: null,
    // A restored account is disabled above. Preserve the durable pending receipt
    // and its retry cursor for inspection/recovery, but never restore an active
    // scanner lease that could cause an external MSP effect automatically.
    ...memory,
    version: (row.version ?? 1) + 1 }
  // A send in progress at export may have reached LINE. Keep that uncertainty
  // visible and blocking cutover rather than inventing a safe failure.
  if (row.status === 'SENDING' || (row.status === 'READY' && row.firstSendAt)) return { ...restored, status: 'UNKNOWN', errorCode: 'RESTORED_SEND_OUTCOME_UNKNOWN' }
  if (row.status === 'QUEUED' || row.status === 'CLAIMED' || row.status === 'READY') {
    return { ...restored, status: 'CANCELLED', errorCode: 'RESTORED_REQUIRES_REVIEW' }
  }
  // ACCEPTED is persisted provider evidence; its only next step is CRM repair.
  // Existing UNKNOWN and all terminal outcomes remain exactly as recorded.
  return restored
}

async function restoreFileAssetPostpass(snapshot, { db, filesystemPort, normalizedRemounts, env }) {
  // A remount the installation does not approve restores no content: its assets
  // are reported unresolved exactly like a business that was given no remount.
  const usableRemounts = normalizedRemounts.filter((mount) => {
    try { assertLocalMountRootApproved(mount.rootPath, { env }); return true } catch { return false }
  })
  const remountByBusiness = new Map(usableRemounts.map(mount => [mount.businessId, mount]))
  const manifestByFile = new Map(contentManifest(snapshot).map(entry => [entry.fileId, entry]))
  const unresolvedContentFileIds = []
  for (const asset of localAssets(snapshot)) {
    const mount = remountByBusiness.get(asset.businessId)
    const manifest = manifestByFile.get(asset.id)
    let active = false
    if (mount && manifest?.contentIncluded && manifest.contentBase64) {
      const stagingRoot = resolveLexicalContainedPath({ mountRoot: mount.rootPath, relativePath: '.zuri/temp' }).absolutePath
      const stagingName = `restore-${randomUUID()}.tmp`
      try {
        await filesystemPort.stageWrite({ mountRoot: mount.rootPath, stagingRoot, stagingName, content: Buffer.from(manifest.contentBase64, 'base64') })
        await filesystemPort.promote({ mountRoot: mount.rootPath, stagingRoot, stagingName, relativePath: asset.relativePath })
        active = true
      } catch {
        try { await filesystemPort.cleanupStaged({ mountRoot: mount.rootPath, stagingRoot, stagingName }) }
        catch { /* failed content remains unresolved after the committed metadata restore */ }
      }
    } else if (mount) {
      try { await filesystemPort.stat({ mountRoot: mount.rootPath, relativePath: asset.relativePath }); active = true }
      catch { /* missing content is reported, not guessed */ }
    }
    if (!active) unresolvedContentFileIds.push(asset.id)
    let restoredStatus = active ? 'ACTIVE' : 'MISSING'
    if (asset.status === 'QUARANTINED') restoredStatus = 'QUARANTINED'
    await db.fileAsset.update({ where: { id: asset.id }, data: { status: restoredStatus } })
  }
  return { unresolvedContentFileIds }
}

function normalizedRestoreMounts(remounts) {
  return remounts.map(mount => {
    if (!mount.businessId || !mount.deviceKey) throw new Error('Each remount requires businessId, deviceKey and an absolute Windows or POSIX rootPath')
    try { return { ...mount, rootPath: normalizeMountRoot(mount.rootPath) }
    } catch { throw new Error('Each remount requires businessId, deviceKey and an absolute Windows or POSIX rootPath') }
  })
}

/**
 * `env` is passed when a new remount plan is being accepted: every root must
 * then be operator-approved. A plan already persisted by an earlier accepted
 * step is re-read without it and is still re-checked wherever it is used.
 */
export function normalizeManagedBlobTransferRemounts(snapshot, remounts, { env } = {}) {
  if (!Array.isArray(remounts) || remounts.length > 128) throw new Error('Invalid target-local remount plan')
  const availableBusinessIds = new Set(localAssets(snapshot).map(asset => asset.businessId))
  const normalized = normalizedRestoreMounts(remounts)
  if (env) for (const mount of normalized) assertLocalMountRootApproved(mount.rootPath, { env })
  const seen = new Set()
  for (const mount of normalized) {
    if (!availableBusinessIds.has(mount.businessId) || seen.has(mount.businessId)) {
      throw new Error('Each target-local remount must name one source business at most once')
    }
    seen.add(mount.businessId)
  }
  return normalized.map(({ businessId, deviceKey, rootPath }) => ({ businessId, deviceKey, rootPath }))
}

export async function completeManagedBlobTransferPostpass(snapshot, { db = prisma, restoreClaim,
  env = process.env, filesystemPort = createLocalFilesystemPort({ env }), remounts = [] } = {}) {
  if (!restoreClaim?.transferJobId || typeof restoreClaim.restoreAttemptId !== 'string') {
    throw new BackupRestoreSafetyError('MANAGED_BLOB_TRANSFER_REQUIRED', 'Managed blob transfer refused')
  }
  let normalizedRemounts
  try { normalizedRemounts = normalizeManagedBlobTransferRemounts(snapshot, remounts) }
  catch { throw new BackupRestoreSafetyError('MANAGED_BLOB_TRANSFER_REQUIRED', 'Managed blob transfer refused') }
  const postpass = await restoreFileAssetPostpass(snapshot, { db, filesystemPort, normalizedRemounts, env })
  await finishRecoverySnapshotRestore(db, restoreClaim, { transferJobId: restoreClaim.transferJobId, postpass })
  return postpass
}

export async function importSnapshot(snapshot, {
  confirm = false,
  remounts = [],
  db = prisma,
  viewer,
  env = process.env,
  filesystemPort = createLocalFilesystemPort({ env }),
  transferPermit = null,
} = {}) {
  // @req FR-197 — authority now, the use record later. Recording it here would
  // write an OPERATOR_ACTION row that the transaction below deletes: restore
  // clears every snapshot model, AuditEvent among them, before re-inserting the
  // snapshot's own rows. The evidence of the most powerful operation in the
  // product was being erased by that operation (SEC-027).
  requireViewer(viewer, 'backup restore')
  assertOperator(viewer, RESTORE_DENIED)
  const transferState = managedBlobTransferImportState(snapshot, transferPermit)
  if (transferPermit && !transferState) throw new BackupRestoreSafetyError('MANAGED_BLOB_TRANSFER_REQUIRED', 'Managed blob transfer refused')
  const preview = await previewImport(snapshot, { remounts, db, viewer, nested: true, transferPermit })
  if (!preview.valid) return { restored: false, ...preview }
  if (!confirm) return { restored: false, needsConfirmation: true, ...preview }
  const normalizedRemounts = normalizedRestoreMounts(remounts)
  // Refused before the restore claim and before any row is replaced: a restore
  // never registers a mount the installation operator has not approved.
  for (const mount of normalizedRemounts) assertLocalMountRootApproved(mount.rootPath, { env })

  const recoveryRestore = transferState?.restoreClaim ?? await beginRecoverySnapshotRestore(db)
  try {
    await withPipelineTransaction(db, async (tx) => {
      if (transferState) await assertManagedBlobTransferOperator(tx, transferState.operatorProof)
      await assertRecoveryRestoreClaim(tx, db, recoveryRestore)
      if (transferState) await assertTransferRetentionSafeInTransaction(tx, snapshot)
      // Probe the additive field even on an empty target before any replacement.
      try { await tx.dependency.findFirst({select:{id:true,contractJson:true}}) }
      catch { throw new BackupRestoreSafetyError('DEPENDENCY_HANDOFF_SCHEMA_UNAVAILABLE','Dependency handoff target schema is unavailable') }

      await assertMarketingReportBackupSafe(tx, snapshot)
      // This is the commit-side half of the legacy protected-table guard. It
      // must run before plugin/mount/model deletion so a row that appeared
      // after preview can never be erased by an omitted snapshot array.
      await assertProtectedRecoveryStillSafe(tx, snapshot, preview)
      await assertPhaseBWebRestoreSafe(tx, snapshot)
      // @req FR-123 — excluded plugin auth records are revoked at the recovery
      // boundary rather than left active beside a restored business snapshot.
      // Deleting the installation cascades to its codes and sessions, so one
      // statement clears all three; leaving them would mean a token minted before
      // the restore still authenticates against the data that replaced it.
      await tx.pluginInstallation.deleteMany()
      await tx.localWorkspaceMount.deleteMany()
      // Immutable Phase B families are never replaced by the web runtime, even
      // when empty. The fresh guard above proves this restore will not need them.
      const replaceableModels = SNAPSHOT_MODELS.filter(model => !PHASE_B_FAMILY_DELEGATES.includes(model))
      for (const model of [...replaceableModels].reverse()) {
        if (model === 'pricingRuleSet') {
          const errors = [], rows = pricingRuleRestoreRows(await tx.pricingRuleSet.findMany(), errors)
          if (errors.length) throw new BackupRestoreSafetyError('BACKUP_PRICING_LIVE_CHAIN_INVALID', errors.join('; '))
          for (const row of rows.reverse()) await tx.pricingRuleSet.delete({ where: { id: row.id } })
        } else await tx[model].deleteMany()
      }
      for (const model of replaceableModels) {
        const rows = model === 'archiveManifest'
          ? preview.archiveRecovery.manifestRows
          : model === 'pricingRuleSet' ? preview.pricingRecovery.ruleRows
            : model === 'bookableResource' ? parentsFirst(snapshot.tables[model] || [])
              : model === 'timePunch' ? parentsFirst(snapshot.tables[model] || [], 'replacesId') : snapshot.tables[model] || []
        for (const row of rows) await tx[model].create({ data: restoredRow(model, row, { lineWorkerMemoryRecovery: preview.lineWorkerMemoryRecovery }) })
      }
      for (const mount of normalizedRemounts) {
        const business = await tx.business.findUnique({ where: { id: mount.businessId }, select: { tenantId: true } })
        if (!business) throw new Error(`Remount Business not found: ${mount.businessId}`)
        await tx.localWorkspaceMount.create({ data: { tenantId: business.tenantId, businessId: mount.businessId, deviceKey: mount.deviceKey, rootPath: mount.rootPath } })
      }
      await recordAudit(tx, { entityType: 'SNAPSHOT', entityId: 'local', action: 'RESTORED', payload: { exportedAt: snapshot.exportedAt || null, counts: preview.counts } })
      // @req FR-197 — inside the transaction and after the re-insert, so the
      // record of who used operator power survives the wipe that use performed
      // (SEC-027). Same placement, same reason, as the RESTORED event above.
      await recordAudit(tx, {
        entityType: 'OPERATOR_ACTION', entityId: 'local', action: 'BACKUP_RESTORE',
        actorId: viewer?.principal?.id ?? null,
        payload: { counts: preview.counts, exportedAt: snapshot.exportedAt || null },
      })
      if (transferState) await recordAudit(tx, { entityType: 'OPERATOR_ACTION', entityId: 'local',
        action: 'TRANSFER_RESTORE_CONFIRM', actorId: viewer?.principal?.id ?? null,
        payload: { transferJobId: transferState.jobId, generation: transferState.restoreClaim.generation,
          sourceGeneration: transferState.restoreClaim.generation - 1 } })
      if (transferState) await recordAudit(tx, {
        entityType: 'SNAPSHOT', entityId: transferState.jobId, action: 'TRANSFER_METADATA_COMMITTED',
        actorId: viewer?.principal?.id ?? null,
        payload: { snapshotSha256: transferState.snapshotSha256 ?? null,
          packageSha256: transferState.packageSha256 ?? null,
          admissionSha256: transferState.admissionSha256 ?? null,
          generation: transferState.restoreClaim.generation, postpass: 'PENDING' },
      })
      if (transferState) {
        const committed = await tx.managedBlobBackupTransferJob.updateMany({ where: {
          id: transferState.jobId, state: 'RESTORING', version: transferState.expectedJobVersion,
          workerId: transferState.workerId, epoch: transferState.workerEpoch,
          restoreAttemptId: transferState.restoreClaim.restoreAttemptId, generation: transferState.restoreClaim.generation,
        }, data: { state: 'METADATA_COMMITTED', unresolved: true, workerId: null, leaseExpiresAt: null,
          resultJson: JSON.stringify({ restored: true, state: 'METADATA_COMMITTED', generation: transferState.restoreClaim.generation,
            snapshotSha256: transferState.snapshotSha256, packageSha256: transferState.packageSha256 }),
          outcomeJson: JSON.stringify({ outcome: 'METADATA_COMMITTED', postpass: 'PENDING' }), version: { increment: 1 } } })
        if (committed.count !== 1) throw new BackupRestoreSafetyError('MANAGED_BLOB_TRANSFER_JOB_CHANGED', 'Managed blob transfer refused')
      }
    }, {
      isolationLevel: 'Serializable',
      // Prisma's default interactive-transaction budget is 5s, and the loop above
      // is one `create` per row across every model in SNAPSHOT_MODELS — so its
      // cost grows with the schema itself, not with anything a caller passes. It
      // crossed the default once FR-089's three models and the plan-import
      // receipt joined the list, and the error it produced said "Transaction not
      // found", which reads like a dropped connection rather than a clock running
      // out. That misleading message is most of why this deserves a comment.
      //
      // The budget is raised rather than the transaction split: a restore that
      // committed halfway would leave the installation holding a mixture of two
      // snapshots, and there is no meaningful state between "every table
      // replaced" and "none of them". Whole-or-nothing is the property worth
      // paying for, and it is the one BR-008 relies on.
      maxWait: 10_000,
      timeout: 120_000,
    })
  } catch (error) {
    if (error instanceof BackupRestoreSafetyError || error instanceof PhaseBRecoveryError) {
      return {
        restored: false,
        valid: false,
        errors: [error.message],
        warnings: preview.warnings,
        counts: preview.counts,
        wouldReplace: preview.wouldReplace,
        recovery: preview.recovery,
        billingRecovery: preview.billingRecovery,
        inventoryStocktakeRecovery: preview.inventoryStocktakeRecovery,
        lineWorkerMemoryRecovery: preview.lineWorkerMemoryRecovery,
        marketingBroadcastRecovery: preview.marketingBroadcastRecovery,
        archiveRecovery: preview.archiveRecovery,
        usageEventRollupRecovery: preview.usageEventRollupRecovery,
        pricingRecovery: preview.pricingRecovery,
        errorCode: error.code,
      }
    }
    throw error
  }

  const postpass = await restoreFileAssetPostpass(snapshot, { db, filesystemPort, normalizedRemounts, env })
  if (transferState) {
    await finishRecoverySnapshotRestore(db, recoveryRestore, { transferJobId: transferState.jobId, postpass })
  } else await finishRecoverySnapshotRestore(db, recoveryRestore)
  return {
    restored: true,
    counts: preview.counts,
    warnings: preview.warnings,
    recovery: preview.recovery,
    billingRecovery: preview.billingRecovery,
    inventoryStocktakeRecovery: preview.inventoryStocktakeRecovery,
    lineWorkerMemoryRecovery: preview.lineWorkerMemoryRecovery,
    marketingBroadcastRecovery: preview.marketingBroadcastRecovery,
    archiveRecovery: preview.archiveRecovery,
    usageEventRollupRecovery: preview.usageEventRollupRecovery,
    pricingRecovery: preview.pricingRecovery,
    unresolvedContentFileIds: postpass.unresolvedContentFileIds,
  }
}
