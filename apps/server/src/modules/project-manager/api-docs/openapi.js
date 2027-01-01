import { registerPipelineAdapters, zDeltaPreview, zDeltaCommit, zPipelineFailure } from './pipeline-contract'
import { zFullPlanEnvelope } from '../import/plan-schema'
import { zHandoffContractV1 } from '../application/handoff-contract'
import { z } from 'zod'
import { OpenAPIRegistry, OpenApiGeneratorV3, extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi'
import { zPlanEnvelope, zExternalRef } from '../import/plan-schema'
import { zDomainRow, zDomainViewError, zProjectDomainView } from '../application/project-domain-read-model'
import {
  zFeatureReadError, zFeatureView, zFeatureRecord, zDeletedFeatureRecord,
  zFeatureRecordPage, zGovernanceSnapshotMetadata, zGovernanceSnapshotPage,
} from '../application/project-feature-read-model'
import {
  zFeatureCreateInput, zFeaturePatchInput, zContributionInput, zContributionsReplaceInput,
  zWorkLinkInput, zWorkLinksReplaceInput, zFeatureWorkSet, zFeatureWorkGraphInput,
  zRequirementBindingInput, zRequirementBindingsReplaceInput, zMutationReceipt, zMutationError,
} from '../application/project-feature-service'
import {
  zSourceManifestEntry, zSourceManifest, zCaptureSnapshotInput,
  zGovernanceVerificationProof, zGovernanceSnapshot,
} from '../application/governance-source-verifier'
import { zSnapshotCaptureResult } from '../application/governance-snapshot-service'
import { EXECUTION_MODES, MODEL_ID_PATTERN, PROGRESS_STRATEGIES } from '@/lib/validation/enums'
import { zAssetIntakeEnvelope } from '@/modules/asset-management/domain/asset-intake'
import { AUTH_SESSION_COOKIE } from '@/modules/identity/auth-service'
import { zApiWriteCsrfToken, zApiWriteCsrfError } from '@/modules/identity/api-write-csrf'
import { knowledgeReplayInput } from '@/modules/knowledge/knowledge-replay-contract'
import { zAgentMissionSubmission } from '../application/agent-mission-intake'
import { CUSTOMER_SURFACE_KEYS, CUSTOMER_SURFACE_TAGS, registerCustomerSurface } from './customer-surface'

// @req FR-019 — OpenAPI 3 generated FROM the Zod schemas that actually run at
// request time, so the integration docs cannot drift from validation.
// @spec docs/features/FR-019-enterprise-api.md
// @tested tests/integration/openapi-docs.test.js

extendZodWithOpenApi(z)

const FEATURE_MUTATIONS = [
  { method: 'post', path: '/api/projects/{id}/features', operationId: 'createProjectFeature', schema: zFeatureCreateInput, summary: 'Create a Project Feature draft', create: true },
  { method: 'patch', path: '/api/projects/{id}/features/{featureId}', operationId: 'updateProjectFeature', schema: zFeaturePatchInput, summary: 'Edit Feature fields and lifecycle', cas: true },
  { method: 'put', path: '/api/projects/{id}/features/{featureId}/contributions', operationId: 'replaceProjectFeatureContributions', schema: zContributionsReplaceInput, summary: 'Replace supporting Domain contributions', cas: true },
  { method: 'put', path: '/api/projects/{id}/features/{featureId}/work-links', operationId: 'replaceProjectFeatureWorkLinks', schema: zWorkLinksReplaceInput, summary: 'Replace one Feature WorkItem relationship set', cas: true },
  { method: 'put', path: '/api/projects/{id}/feature-work-links', operationId: 'redistributeProjectFeatureWorkLinks', schema: zFeatureWorkGraphInput, summary: 'Replace named Feature WorkItem sets atomically', cas: true },
  { method: 'put', path: '/api/projects/{id}/features/{featureId}/requirement-bindings', operationId: 'replaceProjectFeatureRequirementBindings', schema: zRequirementBindingsReplaceInput, summary: 'Replace verified requirement revision bindings', cas: true },
  { method: 'delete', path: '/api/projects/{id}/features/{featureId}', operationId: 'deleteProjectFeature', summary: 'Soft-delete one Feature and its active relationship cohort', cas: true },
  { method: 'post', path: '/api/projects/{id}/features/{featureId}/restore', operationId: 'restoreProjectFeature', summary: 'Restore the matching Feature deletion cohort', cas: true },
  { method: 'post', path: '/api/projects/{id}/governance-snapshots', operationId: 'captureProjectGovernanceSnapshot', schema: zCaptureSnapshotInput, summary: 'Capture server-verified bound-commit evidence', create: true, capture: true },
]

const RETENTION_SWEEP_PATHS = new Set([
  '/api/crm/retention-sweep',
  '/api/integration/raw-retention-sweep',
  '/api/agent/trace-retention-sweep',
])

// This is the machine-readable mirror of the current Next route tree. The
// integration test enumerates src/app/api/**/route.js and fails when this
// inventory or the generated document falls behind a route change.
export const CURRENT_API_ROUTE_INVENTORY = [
  // @req FR-318 — the public surface; its typed contract is /api/v1/openapi.json.
  ['/api/v1/businesses', ['GET']],
  ['/api/v1/openapi.json', ['GET']],
  ['/api/v1/{...path}', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']],
  // @req FR-294, FR-295 — scoped Visual Office design registration and selection.
  ['/api/office-design-targets', ['GET']],
  ['/api/businesses/{id}/office-designs', ['GET', 'POST']],
  ['/api/businesses/{id}/office-designs/assets/{sha256}', ['GET']],
  // @req FR-252 — Identity-owned session-bound API-write CSRF issuance.
  ['/api/auth/csrf', ['GET']],
  // @req FR-026 — authenticated human OWNER queue and decision routes for Agent writes.
  ['/api/agent/approval-requests', ['GET']],
  ['/api/agent/approval-requests/{id}/decision', ['POST']],
  // @req FR-026 — recipient-only in-app approval notifications and read acknowledgement.
  ['/api/agent/approval-notifications', ['GET']],
  ['/api/agent/approval-notifications/{id}', ['POST']],
  // @req FR-127 — bounded read-only analysis projection for an existing Inbox thread.
  ['/api/crm/conversations/{id}/analysis', ['GET']],
  ['/api/control/knowledge-studio/graph', ['GET']],
  ['/api/control/knowledge-studio/document', ['GET']],
  ['/api/projects/{id}/feature-view', ['GET']],
  ['/api/projects/{id}/features', ['GET', 'POST']],
  ['/api/projects/{id}/features/{featureId}', ['GET', 'PATCH', 'DELETE']],
  ['/api/projects/{id}/features/{featureId}/contributions', ['PUT']],
  ['/api/projects/{id}/features/{featureId}/work-links', ['PUT']],
  ['/api/projects/{id}/features/{featureId}/requirement-bindings', ['PUT']],
  ['/api/projects/{id}/features/{featureId}/restore', ['POST']],
  ['/api/projects/{id}/feature-work-links', ['PUT']],
  ['/api/projects/{id}/governance-snapshots', ['GET', 'POST']],
  // @req FR-253 — private Commerce rules and explicit sell-side admission.
  ['/api/commerce/pricing-rules', ['GET', 'POST']],
  ['/api/commerce/pricing-rules/{id}', ['PATCH']],
  ['/api/commerce/pricing-rules/{id}/actions', ['POST']],
  ['/api/commerce/pricing-rules/preview', ['POST']],
  ['/api/commerce/pricing-rules/calculate', ['POST']],
  ['/api/commerce/pricing-rules/catalog', ['POST']],
  // @req FR-173 — shared source admission and scoped corpus retrieval.
  ['/api/knowledge/ingestions', ['GET', 'POST']], ['/api/knowledge/ingestions/{runId}', ['GET']],
  ['/api/knowledge/ingestions/{runId}/replay', ['POST']],
  ['/api/knowledge/queries', ['POST']], ['/api/knowledge/citations/{citationId}', ['GET']],
  // @req FR-254 — enumerate the Console read contracts alongside existing admission.
  ['/api/knowledge/sources/{sourceId}', ['GET', 'DELETE']],
  ['/api/knowledge/sources', ['GET']], ['/api/knowledge/console/runs', ['GET']],
  ['/api/knowledge/console/runs/{executionRunId}', ['GET']],
  ['/api/knowledge/corpora', ['GET']], ['/api/knowledge/corpora/{corpusId}/generations', ['GET']],
  ['/api/knowledge/citations/{citationId}/artifact', ['GET']],
  // @req FR-236 — LINE FAQ knowledge candidates (ADR-090 D6).
  ['/api/knowledge/candidates', ['GET', 'POST']], ['/api/knowledge/candidates/{id}', ['GET', 'PATCH']],
  ['/api/knowledge/candidates/{id}/decision', ['POST']],
  // @req FR-237 — LINE knowledge gap report (ADR-090 D7).
  ['/api/knowledge/gap-report', ['GET']],
  // @req FR-159, FR-158 — Business-scoped Strategy lifecycle and PM handoff.
  ['/api/growth/plans', ['GET', 'POST']], ['/api/growth/plans/{id}', ['GET', 'PATCH']],
  ['/api/growth/plans/{id}/handoff', ['POST']],
  ['/api/growth/campaigns', ['GET', 'POST']], ['/api/growth/campaigns/{id}', ['GET', 'PATCH']],
  // @req FR-161 — one Operations aggregate, audited Intake mutations and
  // read-only handoff detail.
  ['/api/growth/operations', ['GET', 'POST']], ['/api/growth/operations/intake/{intakeId}', ['GET', 'PATCH']],
  ['/api/growth/operations/handoffs/{handoffId}', ['GET']],
  // @req FR-275 — Marketing Insights reads; 503 INSIGHTS_NOT_CONFIGURED until a reporting source exists.
  ['/api/insights/brands', ['GET']], ['/api/insights/summary', ['GET']], ['/api/insights/content', ['GET']],
  ['/api/insights/metric/{metricKey}', ['GET']], ['/api/insights/metric/{metricKey}/export', ['GET']],
  // @req FR-157 — scoped Content lifecycle and owner reference choices.
  ['/api/growth/content', ['GET', 'POST']], ['/api/growth/content/briefs/{id}', ['GET', 'PATCH']],
  ['/api/growth/content/assets/{id}', ['GET']], ['/api/growth/content/references', ['GET']],
  // @req FR-185 — Business-scoped broadcast planning identities and
  // read-only Marketing projections. These handlers never send to a provider.
  ['/api/growth/ask-marketing', ['POST']],
  ['/api/growth/broadcast-intents', ['GET', 'POST']], ['/api/growth/broadcast-intents/{id}', ['GET', 'PATCH']],
  ['/api/growth/paid-media', ['GET']],
  // @req FR-278 — weekly executive summary uses Commerce and aggregate CRM owner reads only.
  ['/api/growth/line-sales', ['GET']],
  // @req FR-281, FR-282 — dedicated reported-evidence intake, no session fallback.
  ['/api/growth/external-marketing-reports', ['POST']],
  // @req FR-149, FR-150 — ADR-061 native ingress and optional executor.
  ['/api/line-oa/accounts/{id}/webhook', ['POST']], ['/api/line-oa/accounts/{id}/jobs', ['GET']],
  ['/api/line-oa/accounts/{id}/transport-health', ['GET']],
  ['/api/line-oa/worker', ['POST']], ['/api/line-oa/connections', ['POST']],
  // @req FR-149 — private ADR-106/SDD-110 runtime adapter; Core remains authoritative.
  ['/api/internal/conversation-runtime/v1/{operation}', ['GET', 'POST']],
  // @req FR-291 — versioned fixed product-facts turn; v1 remains unchanged.
  ['/api/internal/conversation-runtime/v2/{operation}', ['GET', 'POST']],
  // @req FR-291 — explicit Business OWNER grant for per-account, per-product
  // LINE availability disclosure; absent policy means disabled.
  ['/api/inventory/line-stock-disclosure', ['POST']],
  // @req FR-223, FR-224 — write-only credential rotation, revocation and live
  // validation (ADR-089); nothing they answer carries material.
  ['/api/line-oa/connections/{id}/credential', ['POST']],
  ['/api/line-oa/connections/{id}/credential/revoke', ['POST']],
  ['/api/line-oa/connections/{id}/credential/validate', ['POST']],
  // @req FR-266 — the Business owner's model provider API key (ADR-100 D4): the
  // same write-only vault lifecycle as the LINE channel credential above, for the
  // key every server answer now calls a model with. GET carries status only.
  ['/api/integration/model-providers', ['GET', 'POST']],
  ['/api/integration/model-providers/{id}/revoke', ['POST']],
  ['/api/integration/model-providers/{id}/validate', ['POST']],
  // @req FR-079, FR-080 — default-off, owner-scoped main-dev local model test profile.
  ['/api/integration/local-ollama/models', ['GET']],
  ['/api/integration/local-ollama/selection', ['POST']],
  // @req FR-273 — Business-scoped Notion OAuth, including its exact unprefixed callback.
  ['/api/integrations/notion/connect', ['GET']], ['/oauth/notion/callback', ['GET']],
  // @req FR-274 — signed, receipt-only Notion webhook and operator challenge controls.
  ['/api/integrations/notion/webhook', ['POST']],
  ['/api/platform/integrations/notion/webhook-verification/reveal', ['POST']],
  ['/api/platform/integrations/notion/webhook-verification/reset', ['POST']],
  ['/api/line-oa/jobs/{id}/acknowledge-unknown', ['POST']],
  ['/api/line-oa/jobs/{id}/trace', ['GET']],
  ['/api/line-oa/jobs/failures', ['GET']],
  // @req ADR-110 — retired Edge Device and harness routes are absent from the
  // active inventory; historical rows and Prisma records remain preserved.
  // @req FR-146 — LINE OA Studio accounts: list/connect on the collection,
  // read and versioned actions (pause, resume, archive, set default, switch
  // transport mode) on the item. Archive is a PATCH action, never a DELETE.
  ['/api/line-oa/accounts', ['GET', 'POST']], ['/api/line-oa/accounts/{id}', ['GET', 'PATCH']],
  // @req FR-235 — owner-scoped per-account product disclosure chooser and policy actions.
  ['/api/line-oa/accounts/{id}/product-disclosure', ['GET', 'POST']],
  ['/api/line-oa/rich-menus', ['GET', 'POST']], ['/api/line-oa/rich-menus/{id}', ['GET', 'PATCH']],
  ['/api/line-oa/rich-menus/{id}/jobs', ['GET', 'POST', 'PATCH']], ['/api/line-oa/rich-menu-worker', ['POST']], ['/api/platform/programme-usage-reports', ['POST']], ['/api/platform/task-usage-ledger', ['GET']],
  // @req FR-247 — the deduplicated error list (GET) and resolving one (PATCH).
  ['/api/platform/error-events', ['GET']], ['/api/platform/error-events/{id}', ['PATCH']],
  // @req FR-248, FR-249 — record one's own usage (POST), read the breakdown
  // (GET), and the deployment-authenticated 90-day rollup.
  ['/api/platform/usage-events', ['GET', 'POST']], ['/api/platform/usage-events/rollup', ['POST']],
  ['/api/line-oa/liff-apps', ['GET', 'POST']], ['/api/line-oa/liff-apps/{id}', ['GET', 'PATCH']],
  // @req FR-154, FR-155 — the Inventory domain: six catalogue collections
  // (list + create), the product item (read + versioned action; archive is an
  // action, never a DELETE), the lot collection, the read-only serial-unit
  // list, the append-only ledger (list + record) and the recomputed summary.
  ['/api/inventory/categories', ['GET', 'POST']], ['/api/inventory/families', ['GET', 'POST']], ['/api/inventory/factories', ['GET', 'POST']],
  ['/api/inventory/product-masters', ['GET', 'POST']], ['/api/inventory/products', ['GET', 'POST']], ['/api/inventory/products/{id}', ['GET', 'PATCH']],
  ['/api/inventory/bundles', ['GET', 'POST']], ['/api/inventory/lots', ['GET', 'POST']], ['/api/inventory/serial-units', ['GET']],
  ['/api/inventory/stock-movements', ['GET', 'POST']], ['/api/inventory/stock', ['GET']],
  // @req FR-156 — recipes (bill of materials at a batch size): collection
  // (list + create), item (read exploded to a quantity + versioned action)
  // and the atomic build (POST only).
  ['/api/inventory/recipes', ['GET', 'POST']], ['/api/inventory/recipes/{id}', ['GET', 'PATCH']], ['/api/inventory/recipes/{id}/build', ['POST']],
  // ADR-111 D5 — private scm-core.v1 façade for the SCM service (POST only).
  ['/api/internal/scm/v1/{operation}', ['POST']],
  // @req FR-182 — the SCM operations surface (ADR-074): locations and the
  // atomic transfer, both work orders with their versioned action, reservations
  // and ATP, the shelf-life audit and de-kitting. Every one is a thin handler
  // over the service FR-174..FR-181 already shipped.
  ['/api/inventory/locations', ['GET', 'POST']], ['/api/inventory/locations/{id}', ['GET', 'PATCH']],
  ['/api/inventory/location-stock', ['GET']], ['/api/inventory/transfers', ['POST']],
  ['/api/inventory/customization-work-orders', ['GET', 'POST']], ['/api/inventory/customization-work-orders/{id}', ['GET', 'PATCH']],
  ['/api/inventory/kitting-work-orders', ['GET', 'POST']], ['/api/inventory/kitting-work-orders/{id}', ['GET', 'PATCH']],
  ['/api/inventory/reservations', ['GET', 'POST']], ['/api/inventory/reservations/{id}', ['PATCH']],
  ['/api/inventory/atp', ['GET']], ['/api/inventory/shelf-life', ['GET', 'POST']],
  ['/api/inventory/de-kitting', ['POST']],
  // @req FR-184 — strict NONE/LOT physical stocktake preview, atomic commit
  // and read-only durable detail; SERIAL and unconfigured locations remain
  // explicit service refusals rather than hidden ledger writes.
  ['/api/inventory/stocktakes/preview', ['POST']], ['/api/inventory/stocktakes/commit', ['POST']],
  ['/api/inventory/stocktakes/{id}', ['GET']],
  // @req FR-203, FR-204, FR-206, FR-207 — SKU governance (ADR-083): resolve an
  // identifier to its SKU before creating one, the identifier and unit
  // conversion collections of a SKU (list + add + versioned action), the
  // read-only catalogue hygiene report and the replenishment suggestion.
  ['/api/inventory/products/resolve', ['GET']],
  ['/api/inventory/products/{id}/identifiers', ['GET', 'POST', 'PATCH']],
  ['/api/inventory/products/{id}/unit-conversions', ['GET', 'POST', 'PATCH']],
  ['/api/inventory/catalog-hygiene', ['GET']], ['/api/inventory/replenishment', ['GET']],
  // @req FR-208, FR-209 — catalogue intake (ADR-084): the recent-intakes list, the
  // JSON preview and commit, one intake (read + CANCEL action, never a DELETE),
  // the Business-specific workbook template and the workbook upload preview.
  ['/api/inventory/catalog-intakes', ['GET']], ['/api/inventory/catalog-intakes/preview', ['POST']],
  ['/api/inventory/catalog-intakes/commit', ['POST']], ['/api/inventory/catalog-intakes/{id}', ['GET', 'PATCH']],
  ['/api/inventory/catalog-intakes/template', ['GET']], ['/api/inventory/catalog-intakes/xlsx', ['POST']],
  ['/api/assets/evidence', ['POST']], ['/api/assets/evidence/{id}/extract', ['POST']], ['/api/assets/evidence/{id}/review', ['POST']], ['/api/assets/import/sheets', ['POST']], ['/api/assets/import/template', ['GET']], ['/api/assets/import/xlsx', ['POST']], ['/api/assets/intakes', ['GET', 'POST']], ['/api/assets/intakes/export', ['GET']], ['/api/assets/intakes/validate', ['POST']], ['/api/assets/lookup', ['GET']], ['/api/assets/register', ['GET', 'POST']], ['/api/assets/register/{id}', ['GET']], ['/api/assets/register/{id}/depreciation', ['GET']], ['/api/assets/register/{id}/dispose', ['GET', 'POST']], ['/api/assets/register/{id}/maintenance', ['GET', 'POST']], ['/api/assets/register/{id}/responsibility', ['POST']], ['/api/assets/register/{id}/relocate', ['POST']], ['/api/assets/register/{id}/allocate', ['POST']], ['/api/assets/register/{id}/return', ['POST']], ['/api/assets/register/{id}/verify', ['POST']], ['/api/audit', ['GET']], ['/api/backup/export', ['GET']], ['/api/backup/import', ['POST']],
  // @req FR-293 — PM-owned transfer workflow, private package and explicit actions.
  ['/api/backup/transfers', ['GET']],
  ['/api/backup/transfers/export', ['POST']], ['/api/backup/transfers/preview', ['POST']],
  ['/api/backup/transfers/{jobId}', ['GET']], ['/api/backup/transfers/{jobId}/package', ['GET']],
  ['/api/backup/transfers/{jobId}/confirm', ['POST']], ['/api/backup/transfers/{jobId}/inspect', ['POST']],
  ['/api/backup/transfers/{jobId}/abandon', ['POST']],
  // @req FR-298 — OWNER-only read-only Tenant data export (allowlisted fields, paged).
  ['/api/tenant/export', ['GET']],
  ['/api/business/files', ['GET']], ['/api/business/goals', ['POST']], ['/api/business/goals/{id}', ['PATCH']], ['/api/business/goals/{id}/projects', ['POST']], ['/api/business/goals/{id}/projects/{projectId}', ['DELETE']],
  // @req FR-268 (ADR-101) — Business Key Results: create under a goal, patch
  // (including archive via status), and the weekly check-in.
  ['/api/business/goals/{id}/key-results', ['POST']], ['/api/business/key-results/{id}', ['PATCH']], ['/api/business/key-results/{id}/check-ins', ['POST']],
  // @req FR-269 — OWNER-scoped manual KPI create/update and append-only
  // observation; reads are additive on /api/business/strategy.
  ['/api/business/kpis', ['POST']], ['/api/business/kpis/{id}', ['PATCH']], ['/api/business/kpis/{id}/observations', ['POST']],
  // @req FR-270 — OWNER-scoped 4DX WIG designation, lead-measure setup and
  // values, weekly commitments, and explicit report/scoreboard/plan steps.
  ['/api/business/goals/{id}/wig', ['PATCH']], ['/api/business/goals/{id}/lead-measures', ['POST']],
  ['/api/business/lead-measures/{id}', ['PATCH']], ['/api/business/lead-measures/{id}/values', ['POST']],
  ['/api/business/weekly-commitments', ['POST']], ['/api/business/weekly-commitments/{id}', ['PATCH']],
  ['/api/business/wig-sessions/steps', ['PUT']],
  ['/api/business/roadmaps', ['POST']], ['/api/business/roadmaps/{id}', ['PATCH']], ['/api/business/strategy', ['GET']],
  // @req FR-169 — the only writer of Business.capabilitiesJson; PATCH only.
  ['/api/businesses/{id}/capabilities', ['PATCH']],
  // @req FR-308, FR-309, FR-310 — restaurant preset, booking, walk-in queue and
  // queue displays (ADR-130). The three /api/display routes take no session.
  ['/api/businesses/{id}/preset', ['POST']],
  ['/api/booking/availability', ['GET']], ['/api/booking/blocks', ['GET']], ['/api/booking/blocks/{id}/end', ['POST']],
  ['/api/booking/branches', ['GET']], ['/api/booking/displays', ['GET', 'POST']], ['/api/booking/displays/{id}/revoke', ['POST']],
  ['/api/booking/queue-tickets', ['GET', 'POST']], ['/api/booking/queue-tickets/{id}', ['PATCH']],
  ['/api/booking/reservations', ['GET', 'POST']], ['/api/booking/reservations/{id}', ['GET', 'PATCH']],
  ['/api/booking/reservations/{id}/status', ['POST']],
  ['/api/booking/resources', ['GET', 'POST']], ['/api/booking/resources/{id}', ['PATCH']], ['/api/booking/resources/{id}/blocks', ['POST']],
  ['/api/booking/service-hours', ['GET', 'PUT']],
  ['/api/display/pair', ['POST']], ['/api/display/queue', ['GET']], ['/api/display/ticket', ['GET']],
  // @req FR-285 — scoped initial template administration; the three other
  // mutation verbs are documented refusal handlers, never config upgrades.
  ['/api/businesses/{id}/agent-template', ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']],
  // @req FR-236 — the only writer of Business.knowledgeCandidatesEnabled
  // (ADR-090 D6, TASK-ZAI-099); PATCH only, OWNER-scoped, same shape as the
  // capability toggle above.
  ['/api/businesses/{id}/knowledge-candidates-toggle', ['PATCH']],
  ['/api/containers', ['POST']], ['/api/containers/{id}', ['PATCH']],
  ['/api/crm/conversations', ['GET']], ['/api/crm/conversations/{id}', ['GET']],
  // @req FR-246 — the staff reply writer: a Business owner sends a reply from the
  // Inbox composer, pushed through the LINE transport and recorded only on
  // acceptance (ADR-093 evidence gap). POST only.
  ['/api/crm/conversations/{id}/reply', ['POST']],
  // @req FR-233 — the third, read-only reader: message search and per-account
  // follow/unfollow counts. GET only, same as the inbox above.
  ['/api/crm/conversations/search', ['GET']], ['/api/crm/conversations/event-counts', ['GET']],
  ['/api/crm/customers/{customerId}/consent', ['POST']],
  // @req FR-022 — the PDPA erasure trigger. POST only: there is no preview of an
  // erasure, and the redacted Customer row survives, so DELETE would misdescribe it.
  ['/api/crm/customers/{customerId}/erasure', ['POST']],
  // @req FR-245 — the chat evidence archive's one retrieval path (ADR-093 D7,
  // TASK-ZAI-112). POST only, same reasoning as the erasure row above: no GET
  // preview, and every call is independently audited regardless of how many
  // times the same range is asked for.
  ['/api/crm/customers/{customerId}/chat-evidence/retrieve', ['POST']],
  // @req SEC-034 — records a legal hold on a Customer's chat evidence archive
  // (ADR-093 D6, TASK-ZAI-113). POST only, same reasoning as the erasure and
  // retrieval rows above: this appends a new history row, never replaces or
  // previews one, and every recording is independently audited.
  ['/api/crm/customers/{customerId}/legal-hold', ['POST']],
  // @req FR-022 — a sales user records / revokes a Customer's retention consent
  // (ADR-093 1.2.0). POST only: each is an audited history write.
  ['/api/crm/customers/{customerId}/retention-consent', ['POST']],
  ['/api/crm/customers/{customerId}/retention-consent/revoke', ['POST']],
  // @req FR-230 — the nightly retention sweep's scheduled entry point (ADR-091 D1,
  // D2). Deployment-authenticated (ZURI_RETENTION_SWEEP_TOKEN), same shape as
  // /api/line-oa/worker and /api/platform/programme-usage-reports below.
  ['/api/crm/retention-sweep', ['POST']],
  // @req FR-245, SEC-034 — chain-safe archive expiry trigger (ADR-093 D5, P7).
  ['/api/crm/archive-expiry', ['POST']],
  // @req FR-230 — Integration and Agent retain ownership of their own payload sweeps.
  ['/api/integration/raw-retention-sweep', ['POST']],
  ['/api/agent/trace-retention-sweep', ['POST']],
  // @req FR-230 — separate Agent-owned MSP maintenance/recovery endpoint.
  ['/api/agent/memory-retention', ['POST']],
  // @req FR-161 — sales tasks: the collection (list + create) and the item
  // (read + versioned action; cancel is an action, never a DELETE).
  ['/api/crm/sales-tasks', ['GET', 'POST']], ['/api/crm/sales-tasks/{id}', ['GET', 'PATCH']],
  // @req FR-166, FR-163 — commerce: the order collection and item (cancel is
  // an action, never a DELETE), the order's payments (list + record), the
  // payment item (read + verify/reject action) and the revenue read model.
  ['/api/commerce/orders', ['GET', 'POST']], ['/api/commerce/orders/{id}', ['GET', 'PATCH']],
  ['/api/commerce/orders/{id}/payments', ['GET', 'POST']], ['/api/commerce/payments/{id}', ['GET', 'PATCH']],
  ['/api/commerce/revenue', ['GET']],
  // @req FR-186 — Business-scoped billing configuration, durable document
  // preview/issuance, and read-only issued-document retrieval.
  ['/api/commerce/billing/config', ['GET', 'PATCH']],
  ['/api/commerce/billing/documents/preview', ['POST']],
  ['/api/commerce/billing/documents', ['POST']],
  ['/api/commerce/billing/documents/{id}', ['GET']],
  // @req FR-183 — POS catalogue reads and atomic checkout composition over
  // existing Commerce payments plus the Inventory append-only ledger.
  ['/api/commerce/pos/catalogue', ['GET']],
  ['/api/commerce/pos/checkout', ['POST']],
  // @req FR-164, FR-165 — procurement: suppliers (list + create; archive is
  // an action, never a DELETE), purchase orders (list + create, read +
  // versioned action) and the goods receipts of one order (list + post —
  // never edited, so no PATCH).
  ['/api/procurement/suppliers', ['GET', 'POST']], ['/api/procurement/suppliers/{id}', ['GET', 'PATCH']],
  ['/api/procurement/purchase-orders', ['GET', 'POST']], ['/api/procurement/purchase-orders/{id}', ['GET', 'PATCH']],
  ['/api/procurement/purchase-orders/{id}/receipts', ['GET', 'POST']],
  ['/api/procurement/receipts', ['GET']], ['/api/procurement/receipts/{id}', ['GET']],
  ['/api/procurement/cost-sheets', ['GET']], ['/api/procurement/cost-sheets/preview', ['POST']],
  ['/api/procurement/cost-sheets/xlsx', ['POST']], ['/api/procurement/cost-sheets/commit', ['POST']],
  ['/api/procurement/cost-sheets/template', ['GET']], ['/api/procurement/cost-sheets/{id}', ['GET']],
  // @req FR-092 — Market Intelligence's surface-reachable endpoints. Reads are GET
  // only; the only writer of MarketObservation rows is the owner-triggered
  // production translation run below.
  ['/api/market/observations', ['GET']],
  ['/api/market/translations', ['POST']],
  // ADR-108 D4 draft — private market-core.v1 façade for the Market service.
  ['/api/internal/market-intelligence/v1/{operation}', ['GET', 'POST']],
  ['/api/dependencies', ['GET', 'POST']], ['/api/dependencies/{id}', ['DELETE']], ['/api/docs', ['GET']],
  // @req FR-019 — the readable, no-dependency HTML rendering of this same document.
  ['/api/docs/reference', ['GET']], ['/api/entry', ['GET']], ['/api/files', ['GET', 'POST']], ['/api/files/{id}', ['DELETE']],
  ['/api/files/{id}/content', ['GET']], ['/api/files/{id}/relink', ['POST']], ['/api/files/{id}/reveal', ['POST']], ['/api/files/cache/rebuild', ['POST']], ['/api/files/migrate', ['POST']], ['/api/files/mounts', ['GET', 'POST']], ['/api/files/reconcile', ['POST']],
  // @req FR-292, FR-293 — inventory is discovery, never recovery activation.
  ['/api/files/{id}/recovery-operations', ['POST']],
  ['/api/files/{id}/recovery-operations/{operationId}', ['GET']],
  ['/api/files/{id}/recovery-operations/{operationId}/{action}', ['POST']],
  ['/api/gates', ['POST']], ['/api/gates/{id}', ['PATCH']], ['/api/health', ['GET']], ['/api/health/deep', ['GET']], ['/api/import/bundle/commit', ['POST']], ['/api/import/bundle/dry-run', ['POST']], ['/api/import/commit', ['POST']], ['/api/import/dry-run', ['POST']], ['/api/import/template', ['GET']], ['/api/import/xlsx', ['POST']], ['/api/ingest/documents', ['GET', 'POST']], ['/api/mcp', ['POST']],
  // @req FR-110, FR-109 — the knowledge ingestion reporter surface (ADR-067):
  // the run read a reporter needs before it can name a step, the Stage 9–16
  // report, the Stage 17 decision, and the close — four paths, four operations.
  ['/api/pipelines/knowledge/{executionRunId}', ['GET']], ['/api/pipelines/knowledge/{executionRunId}/stages', ['POST']],
  ['/api/pipelines/knowledge/{executionRunId}/gate', ['POST']], ['/api/pipelines/knowledge/{executionRunId}/finish', ['POST']],
  // @req FR-110 — the pull half (ADR-068): one operator tick of the evidence
  // importer, zuri-ai → MSP → gks_stage_evidence_export. One path, one operation.
  ['/api/pipelines/knowledge/evidence/pull', ['POST']],
  ['/api/milestones', ['GET', 'POST']], ['/api/milestones/{id}', ['PATCH']], ['/api/people', ['GET']], ['/api/people/employment', ['POST']], ['/api/people/employment/{employmentId}', ['PATCH']], ['/api/pipelines/health', ['GET']], ['/api/pipelines/runs', ['GET', 'POST']], ['/api/pipelines/runs/{executionRunId}', ['GET']], ['/api/pipelines/runs/{executionRunId}/events', ['POST']], ['/api/pipelines/runs/{executionRunId}/replay', ['POST']], ['/api/platform/sot/plan', ['GET']], ['/api/platform/sot/decisions', ['GET', 'POST']], ['/api/platform/sot/decisions/{decisionId}/decide', ['POST']], ['/api/platform/sot/decisions/export', ['GET']],
  // @req FR-106 — GET lists key metadata for the Tenants the caller may govern
  // (never key material); POST mints; DELETE revokes.
  ['/api/platform/api-access-keys', ['GET', 'POST']], ['/api/platform/api-access-keys/{id}', ['DELETE']], ['/api/platform/api-access-keys/{id}/rotate', ['POST']],
  ['/api/platform/integrations', ['GET', 'POST']], ['/api/platform/integrations/line-registry', ['GET', 'POST']], ['/api/platform/users', ['GET', 'PATCH']], ['/api/profile', ['GET']], ['/api/progress/portfolio', ['GET']], ['/api/progress/project/{id}', ['GET']], ['/api/progress/workstream/{id}', ['GET']],
  // @req FR-315, FR-316 — staff shifts (ADR-132): schedule, live board, settings and manager punch entry.
  ['/api/shifts', ['GET', 'POST']], ['/api/shifts/{shiftId}', ['PATCH', 'DELETE']], ['/api/shifts/publish', ['POST']], ['/api/shifts/copy-week', ['POST']], ['/api/shifts/board', ['GET']], ['/api/shifts/setup', ['GET']], ['/api/shifts/policy', ['PUT']], ['/api/shifts/positions', ['POST']], ['/api/shifts/templates', ['POST']], ['/api/shifts/templates/{templateId}', ['PATCH']], ['/api/shifts/terms', ['PUT']], ['/api/shifts/punches', ['POST']],
  ['/api/projects', ['GET', 'POST']], ['/api/projects/{id}', ['GET', 'PATCH', 'DELETE']], ['/api/projects/{id}/dependencies', ['GET']], ['/api/projects/{id}/files', ['GET', 'POST']], ['/api/projects/{id}/files/{fileId}', ['DELETE']], ['/api/projects/{id}/inventory', ['GET']], ['/api/projects/{id}/roadmap', ['GET']], ['/api/projects/{id}/domain-view', ['GET']],
  // @req FR-069, FR-070 — PM-owned execution trace resource and explicit replay command.
  ['/api/projects/{id}/execution-runs/{executionRunId}', ['GET']], ['/api/projects/{id}/execution-runs/{executionRunId}/replay', ['POST']],
  // @req FR-272 — scoped PM approval inbox and two-party decision surface.
  // @req FR-302, FR-304, FR-305 — Delivery Governance read projections.
  ['/api/projects/{id}/approvals', ['GET']], ['/api/projects/{id}/activity', ['GET']], ['/api/projects/governance-overview', ['GET']],
  ['/api/projects/{id}/execution-runs/{executionRunId}/approvals', ['GET']],
  ['/api/projects/{id}/execution-runs/{executionRunId}/approvals/{approvalRequestId}/decision', ['POST']],
  ['/api/projects/{id}/team', ['GET', 'POST', 'PATCH', 'DELETE']], ['/api/projects/{id}/teams', ['GET', 'POST', 'DELETE']], ['/api/projects/{id}/tree', ['GET']], ['/api/projects/overview', ['GET']],
  ['/api/repositories', ['GET', 'POST']], ['/api/repositories/{id}', ['PATCH']], ['/api/repositories/link', ['POST']], ['/api/repositories/link/{id}', ['DELETE']], ['/api/resolve', ['GET']], ['/api/scope', ['GET', 'POST', 'PATCH', 'DELETE']], ['/api/auth/login', ['POST']], ['/api/auth/logout', ['POST']], ['/api/auth/logout-all', ['POST']], ['/api/auth/reset-password', ['POST']], ['/api/auth/signup', ['POST']], ['/api/onboarding/profile', ['POST']], ['/api/onboarding/state', ['GET']], ['/api/onboarding/workspaces', ['POST']], ['/api/workspace-invites', ['POST']], ['/api/workspace-invites/accept', ['POST']], ['/api/workspace-invites/{id}', ['DELETE']], ['/api/workspace-memberships', ['GET', 'DELETE']], ['/api/unknown-route', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']], ['/api/platform/users/password-resets', ['POST']],
  // @req FR-195 — service-backed scoped invitation routes; FR-067 routes above stay unchanged.
  ['/api/access-invites', ['POST']], ['/api/access-invites/accept', ['POST']],
  ['/api/access-invites/decline', ['POST']], ['/api/access-invites/{id}', ['DELETE']],
  // @req FR-038 — the owner attaches an existing Person to a Business they own.
  ['/api/platform/users/memberships', ['POST']],
  // @req FR-191 — the withdrawal half of a grant's life (ADR-077 D2).
  ['/api/platform/users/memberships/{id}/lifecycle', ['POST']],
  ['/api/platform/users/offboard', ['POST']], ['/api/teams', ['GET', 'POST']], ['/api/teams/{id}', ['GET', 'PATCH', 'DELETE']], ['/api/teams/{id}/members', ['POST', 'DELETE']], ['/api/viewer', ['GET']],
  // @req FR-199 — access history a Business owner can read for their own
  // scope (ADR-080), and the current-state grant roster for one Business.
  ['/api/platform/access-history', ['GET']],
  ['/api/platform/businesses/{businessId}/grants', ['GET']],
  // @req FR-123 — the plugin authorization boundary (ADR-052).
  // GET renders the consent screen (it redirects there and mints nothing);
  // POST is the consent form's own submission and the only path that mints.
  ['/api/plugin/auth/authorize', ['GET', 'POST']], ['/api/plugin/auth/capabilities', ['GET']], ['/api/plugin/auth/revoke', ['POST']], ['/api/plugin/auth/token', ['POST']],
  ['/api/work', ['GET', 'POST']], ['/api/work/agent-mission-submissions', ['POST']], ['/api/work/{id}', ['GET', 'PATCH', 'DELETE']], ['/api/workspaces/{id}', ['PATCH', 'DELETE']], ['/api/workstreams', ['GET', 'POST']], ['/api/workstreams/{id}', ['PATCH', 'DELETE']],
  // @req FR-022, FR-097 — verified channel onboarding and identity link tokens (ADR-045).
  ['/api/identity/link-tokens', ['POST']],
  ['/api/identity/link-tokens/redeem', ['POST']],
  ['/api/identity/channel-identities', ['GET']],
  // @req FR-069 — meeting producers are optional callers; PM owns the
  // canonical binding and normalized action intake contract, not either app.
  ['/api/identity/meeting-bindings', ['POST']],
  ['/api/import/meeting-actions/dry-run', ['POST']],
  ['/api/import/meeting-actions/commit', ['POST']],
  // @req FR-094, FR-095 — Multi-Factor Authentication (TOTP) and session step-up elevation (ADR-045).
  ['/api/auth/mfa/totp/enroll', ['POST']],
  ['/api/auth/mfa/totp/verify', ['POST']],
  ['/api/auth/mfa/factors', ['GET', 'DELETE']],
  ['/api/auth/step-up', ['POST']],
  // @req FR-094, FR-095 — FIDO2 WebAuthn Passkey authentication and lifecycle (ADR-045).
  ['/api/auth/webauthn/register/options', ['POST']],
  ['/api/auth/webauthn/register/verify', ['POST']],
  ['/api/auth/webauthn/login/options', ['POST']],
  ['/api/auth/webauthn/login/verify', ['POST']],
  ['/api/auth/webauthn/credentials', ['GET', 'DELETE']],
  ['/api/auth/webauthn/step-up', ['POST']],
  // @req FR-301 — POS screen lock: status, activity, lock, PIN unlock, the
  // owner's per-Business setting and staff PINs (ADR-127).
  ['/api/auth/pos-lock/status', ['GET']],
  ['/api/auth/pos-lock/heartbeat', ['POST']],
  ['/api/auth/pos-lock/lock', ['POST']],
  ['/api/auth/pos-lock/unlock', ['POST']],
  ['/api/auth/pos-lock/settings', ['GET', 'PUT']],
  ['/api/auth/pos-lock/pins', ['GET', 'PUT']],
  // @req FR-311, FR-312, FR-314 — the restaurant floor.
  ['/api/restaurant/floor', ['GET']], ['/api/restaurant/floor-plan', ['GET']],
  ['/api/restaurant/floor-plan/draft', ['POST', 'PUT', 'DELETE']], ['/api/restaurant/floor-plan/publish', ['POST']],
  ['/api/restaurant/sessions', ['POST']], ['/api/restaurant/sessions/{id}', ['PATCH']],
  ['/api/restaurant/staff', ['GET', 'POST']], ['/api/restaurant/staff/{id}', ['DELETE']],
]

const zRouteInventoryRequest = z.record(z.string(), z.unknown()).openapi({
  description: 'Handler-specific request fields are intentionally not inferred here. See Appendix A and live handler validation for the route-specific contract.',
})

const zRouteInventoryResponse = z.any().openapi({
  description: 'Handler-specific response fields are intentionally not inferred here. This operation proves route coverage only; the route and Appendix A remain the detailed contract authority.',
})

const zRetentionSweepResponse = z.object({
  auditEventId: z.string(),
  countsByClass: z.record(z.string(), z.unknown()),
  alreadyRanToday: z.boolean(),
}).strict().openapi({ description: 'Counts-only receipt for one domain-owned daily retention sweep.' })

const zArchiveExpiryResponse = z.object({
  counts: z.object({
    tenantsVisited: z.number().int().nonnegative(),
    keysDestroyed: z.number().int().nonnegative(),
    holdKeysDestroyed: z.number().int().nonnegative(),
    manifestsRetired: z.number().int().nonnegative(),
    filesDeleted: z.number().int().nonnegative(),
    retiredFilesStillPresent: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    failures: z.number().int().nonnegative(),
  }).strict(),
  alreadyRanToday: z.boolean(),
}).strict().openapi({ description: 'Aggregate counts for one daily CRM archive-expiry run; no Customer IDs or file paths.' })

const zLineStockDisclosureRequest = z.object({
  businessId: z.string().trim().min(1).max(200),
  lineOaAccountId: z.string().trim().min(1).max(200),
  productId: z.string().trim().min(1).max(200),
  enabled: z.boolean(),
  expectedVersion: z.number().int().safe().min(0),
  reason: z.string().trim().min(1).max(2000),
}).strict().openapi({ description: 'Strict owner-managed LINE stock-disclosure grant request.' })

const zLocalOllamaModelListResponse = z.object({
  businessId: z.string(),
  accountId: z.string(),
  accountName: z.string(),
  models: z.array(z.string()),
  selectedModelId: z.string().nullable(),
}).strict().openapi({ description: 'Installed model IDs and current selection for the server-derived Business/OA scope.' })
const zLocalOllamaSelectionRequest = z.object({
  modelId: z.string().trim().regex(MODEL_ID_PATTERN),
}).strict().openapi({ description: 'Only an installed model ID; Business, account, endpoint and credential fields are not accepted.' })
const zLocalOllamaSelectionResponse = z.object({
  businessId: z.string(),
  accountId: z.string(),
  modelId: z.string(),
  selected: z.literal(true),
}).strict().openapi({ description: 'The selected local test model in the server-derived Business/OA scope.' })

const zKnowledgeStudioGraphResponse = z.object({
  dataset: z.record(z.string(), z.unknown()),
  nodeIds: z.array(z.string()),
  counts: z.object({ nodes: z.number().int(), edges: z.number().int(), sections: z.number().int() }).strict(),
}).strict()
const zKnowledgeStudioDocumentResponse = z.object({
  nodeId: z.string(),
  path: z.string(),
  markdown: z.string(),
}).strict()
const zKnowledgeStudioError = z.object({ error: z.string() }).strict()

const CONVERSATION_RUNTIME_PATHS = new Set([
  '/api/internal/conversation-runtime/v1/{operation}',
  '/api/internal/conversation-runtime/v2/{operation}',
])
const CONVERSATION_RUNTIME_OPERATIONS = ['claim', 'renew', 'resolve', 'prepare', 'work-tool', 'credential', 'complete', 'fail', 'send', 'trace', 'status', 'memory']
const conversationRuntimeVersion = path => path.endsWith('/v2/{operation}') ? 'conversation-runtime.v2' : 'conversation-runtime.v1'
const zConversationRuntimeEnvelope = contractVersion => z.object({
  contractVersion: z.literal(contractVersion),
  operation: z.enum(CONVERSATION_RUNTIME_OPERATIONS),
  correlationId: z.string().min(1).max(128),
  idempotencyKey: z.string().min(1).max(200),
  deadlineAt: z.string().max(40),
  payload: z.record(z.string(), z.unknown()).refine(value => Object.keys(value).length <= 32),
}).strict().openapi({ description: `Operation-specific payload fields are defined by services/conversation-runtime/contracts/${contractVersion.endsWith('.v2') ? 'v2' : 'v1'}/operation.schema.json.` })
const zConversationRuntimeResponse = contractVersion => z.object({
  contractVersion: z.literal(contractVersion),
  ok: z.boolean(),
  data: z.unknown().optional(),
  error: z.object({ code: z.string(), retryable: z.boolean() }).strict().optional(),
}).strict()
const zConversationRuntimeHealth = contractVersion => z.object({
  contractVersion: z.literal(contractVersion),
  status: z.enum(['READY', 'UNAVAILABLE']),
  runtimeOwner: z.literal('CONVERSATION_RUNTIME'),
}).strict()

const zBinaryResponse = z.string().openapi({ format: 'binary' })

// @req FR-310 — the routes a queue display or a ticket link calls without a session.
const DISPLAY_PATHS = new Set(['/api/display/pair', '/api/display/queue', '/api/display/ticket'])

function pathParameters(path) {
  return [...path.matchAll(/\{([^}]+)\}/g)].map((match) => ({ name: match[1], in: 'path', required: true, schema: z.string() }))
}

function genericRequest(path, method) {
  if (path === '/api/files/{id}/recovery-operations/{operationId}/{action}' && method === 'post') {
    return { body: {
      required: true,
      description: 'Action-specific transport: preview requires descriptor before content in strict multipart, with no extra parts; stage, confirm, inspect and abandon require their strict JSON DTO from Appendix A. Media types are not interchangeable between actions.',
      content: {
        'application/json': { schema: zRouteInventoryRequest },
        'multipart/form-data': { schema: z.object({
          descriptor: z.string().openapi({ description: 'Strict recovery descriptor JSON; first part, without filename or Content-Type.' }),
          content: z.string().openapi({ format: 'binary', description: 'Original bytes; second and final part.' }),
        }).strict() },
      },
    } }
  }
  if (path === '/api/knowledge/ingestions/{runId}/replay' && method === 'post') {
    return { body: { required: true, content: { 'application/json': { schema: knowledgeReplayInput } } } }
  }
  if (path === '/api/inventory/line-stock-disclosure' && method === 'post') {
    return { body: { required: true, content: { 'application/json': { schema: zLineStockDisclosureRequest } } } }
  }
  if (path === '/api/agent/approval-notifications/{id}') return undefined
  if (path === '/api/businesses/{id}/agent-template') {
    return method === 'post'
      ? { body: { required: true, content: { 'application/json': { schema: z.object({}).strict() } } } }
      : undefined
  }
  if (!['post', 'put', 'patch'].includes(method)) return undefined
  if (path === '/api/assets/evidence' || path === '/api/assets/import/xlsx') {
    return { body: { content: { 'multipart/form-data': { schema: z.object({ file: z.string().openapi({ format: 'binary' }) }) } } } }
  }
  if (path === '/api/import/xlsx') {
    return { body: { content: { 'multipart/form-data': { schema: z.object({ file: z.string().openapi({ format: 'binary' }), workspaceId: z.string().optional(), projectId: z.string().optional() }) } } } }
  }
  if (path === '/api/files/{id}/reveal') return undefined
  // @req FR-123 — the consent approval is an HTML form submission, not a JSON
  // call. Documenting it as JSON would describe a request this handler refuses.
  if (path === '/api/plugin/auth/authorize') {
    return {
      body: {
        content: {
          'application/x-www-form-urlencoded': {
            schema: z.object({
              decision: z.enum(['approve', 'deny']),
              csrf_token: z.string(),
              request_token: z.string(),
            }),
          },
        },
      },
    }
  }
  return { body: { content: { 'application/json': { schema: zRouteInventoryRequest } } } }
}

function genericResponses(path, method) {
  if (path.startsWith('/api/backup/transfers')) {
    const accepted = method === 'post' && (path.endsWith('/export') || path.endsWith('/confirm'))
    return {
      ...(!accepted ? { 200: json(zRouteInventoryResponse, 'Authorized transfer result or current durable job state.') } : {}),
      ...(accepted ? { 202: json(zRouteInventoryResponse, 'Durable transfer job/attempt accepted; poll the job status and do not replay provider writes.') } : {}),
      ...Object.fromEntries([400, 401, 403, 404, 409, 410, 413, 429, 503].map(status => [status,
        json(zError, status === 503 ? 'Transfer profile, source-bound TEST admission, or local custody is unavailable.' : 'Typed redacted transfer refusal.'),
      ])),
    }
  }
  if (path.includes('/recovery-operations')) return {
    200: json(zRouteInventoryResponse, 'Controlled transport result only; ordinary recovery remains uncomposed.'),
    202: json(zRouteInventoryResponse, 'STAGING/UNKNOWN outcome; no blind retry PUT.'),
    ...Object.fromEntries([400, 401, 403, 404, 409, 410, 413, 429, 503].map(status => [status,
      json(zApiWriteCsrfError, status === 503 ? 'Recovery NOT_QUALIFIED or unavailable; no activation flag exists.' : 'Typed redacted recovery refusal.'),
    ])),
  }
  if (path === '/api/knowledge/ingestions/{runId}/replay' && method === 'post') return {
    200: json(zRouteInventoryResponse, 'Current admission and attached full-run child identity; repeated keys return the same child. No raw source content or publication success is implied.'),
    400: json(zError, 'Strict idempotencyKey request is invalid.'),
    401: json(zError, 'Authenticated session required.'),
    403: json(zError, 'The associated Project no longer has a governed Business scope.'),
    404: json(zError, 'Admission or current same-Business OWNER authority not found; Enterprise API grants are not accepted.'),
    409: json(zError, 'Not the current terminal benchmark-coverage failure, stale source/file, active lease or concurrent retry conflict; no new source version is created.'),
    500: json(zError, 'Unexpected retry failure.'),
    503: json(zError, 'Configured Knowledge runtime is unavailable.'),
  }
  if (path === '/api/inventory/line-stock-disclosure' && method === 'post') return {
    200: json(zRouteInventoryResponse, 'Current per-LINE-account, per-product stock-disclosure grant and version. This grant covers availability only; it does not grant price disclosure.'),
    400: json(zError, 'The strict request body is malformed or invalid.'),
    401: json(zError, 'Authenticated session required.'),
    404: json(zError, 'Business, LINE account, product, or active Business OWNER authority was not found in the requested scope.'),
    409: json(zError, 'expectedVersion does not match the current grant; no policy mutation is applied.'),
  }
  if (path === '/api/control/knowledge-studio/graph') return {
    200: json(zKnowledgeStudioGraphResponse, 'Bounded projection of the generated Zuri document graph.'),
    401: json(zKnowledgeStudioError, 'Authentication required.'),
    403: json(zKnowledgeStudioError, 'Installation operator access required.'),
    503: json(zKnowledgeStudioError, 'Generated document graph unavailable.'),
  }
  if (path === '/api/control/knowledge-studio/document') return {
    200: json(zKnowledgeStudioDocumentResponse, 'Exact Markdown from the indexed source path for the supplied node ID.'),
    401: json(zKnowledgeStudioError, 'Authentication required.'),
    403: json(zKnowledgeStudioError, 'Installation operator access required.'),
    404: json(zKnowledgeStudioError, 'Unknown document node ID or source.'),
    503: json(zKnowledgeStudioError, 'Generated document graph or source unavailable.'),
  }
  if (path.startsWith('/api/agent/approval-notifications')) return {
    200: json(zRouteInventoryResponse, method === 'get'
      ? 'Authenticated recipient-only notifications and unread count.'
      : 'The authenticated recipient notification marked read; repeated acknowledgement is idempotent.'),
    400: json(zError, 'Invalid notification query or identifier.'),
    401: json(zError, 'Authentication required.'),
    403: json(zError, method === 'post'
      ? 'CSRF token or Origin is invalid.'
      : 'Authenticated principal is not eligible for the requested scope.'),
    404: json(zError, 'Notification was not found for this recipient.'),
    503: json(zError, 'Session or CSRF configuration is unavailable.'),
  }
  if (path.startsWith('/api/agent/approval-requests')) return {
    200: json(zRouteInventoryResponse, 'Queue or authenticated OWNER decision result.'),
    400: json(zError, 'Invalid query or decision input.'),
    401: json(zError, 'Authentication required.'),
    403: json(zError, method === 'post'
      ? 'CSRF token or Origin is invalid, or authenticated viewer is not an eligible same-Business OWNER.'
      : 'Authenticated viewer is not an eligible same-Business OWNER.'),
    404: json(zError, 'Business or approval request was not found.'),
    409: json(zError, 'Approval request is expired, stale, rejected, or no longer open.'),
    503: json(zError, 'Session or CSRF configuration is unavailable.'),
  }
  if (path === '/api/businesses/{id}/agent-template') {
    if (!['get', 'post'].includes(method)) return {
      409: json(zError, 'Typed unsupported customization, upgrade or rollback; no config/provider effects.'),
    }
    return {
      200: json(zRouteInventoryResponse, method === 'get'
        ? 'READY_TO_APPLY with template/digest, or ALREADY_APPLIED with validated persisted config. Preview does not write.'
        : 'APPLIED or ALREADY_APPLIED with validated persisted config. Identical replay preserves the config and single APPLIED audit.'),
      400: json(zError, 'POST object is not empty/strict or another validation error.'),
      401: json(zError, 'Server-resolved authentication required.'),
      404: json(zError, 'Business is absent/inactive or principal has no active scoped OWNER Membership; same response prevents enumeration.'),
      409: json(zError, 'Incompatible persisted template/config version; no overwrite.'),
      500: json(zError, 'Malformed/tampered config or unexpected failure; no successful mutation reported.'),
      503: json(zError, 'Session resolution unavailable.'),
    }
  }
  // @req FR-104 — the public reset consumer: one generic 400, a per-address 429, and a
  // fail-closed 503 when the limiter store is unavailable. No 401/403/404: the token is
  // the credential and every refusal is the same 400.
  if (path === '/api/auth/reset-password') return {
    200: json(zRouteInventoryResponse, 'Password replaced, token burned and every active session revoked.'),
    400: json(zError, 'TOKEN_AND_PASSWORD_REQUIRED, PASSWORD_INVALID, or INVALID_OR_EXPIRED_TOKEN (one generic answer for an unknown, used or expired token).'),
    429: json(zError, 'PASSWORD_RESET_RATE_LIMITED, per client address, with retryAfterSeconds and a Retry-After header.'),
    503: json(zError, 'AUTH_UNAVAILABLE: the rate-limit store could not be consulted; nothing was consumed.'),
  }
  if (path === '/api/files/{id}/content') return { 200: { description: 'Authorized file content stream', content: { 'application/octet-stream': { schema: zBinaryResponse } } } }
  return {
    200: json(zRouteInventoryResponse, 'Route-specific success response; fields are intentionally not generalized here'),
    400: json(zError, 'Route-specific validation or malformed request error'),
    401: json(zError, 'Authentication required'),
    403: json(zError, 'Viewer is not authorized for the requested scope'),
    404: json(zError, 'Resource or route-specific target was not found'),
  }
}

function accessInviteResponses(path) {
  const successDescription = path === '/api/access-invites'
    ? 'AccessInvite minted; the raw single-use token is returned once to the authenticated caller.'
    : path === '/api/access-invites/accept'
      ? 'AccessInvite accepted using the authenticated session principal.'
      : path === '/api/access-invites/decline'
        ? 'AccessInvite declined by the authenticated session principal.'
        : 'Pending AccessInvite revoked.'
  const common = {
    200: json(zRouteInventoryResponse, successDescription),
    401: json(zError, 'Authenticated session required.'),
    403: json(zError, 'CSRF_INVALID: the request Origin or session-bound X-CSRF-Token is missing or invalid.'),
    503: json(zError, 'Session or CSRF configuration is unavailable.'),
  }

  if (path === '/api/access-invites') return {
    ...common,
    400: json(zError, 'The strict mint request, scope, role, or addressee is invalid.'),
    404: json(zError, 'The requested Portfolio, Tenant, or Business scope, scope authority, or target Person was not found; scope refusals are hidden as 404.'),
  }
  if (path === '/api/access-invites/accept' || path === '/api/access-invites/decline') return {
    ...common,
    400: json(zError, 'The strict request is invalid or the invite token is invalid, expired, revoked, or for another target; these token refusals use one generic 400.'),
  }
  return {
    ...common,
    404: json(zError, 'The AccessInvite or its stored scope authority was not found; these refusals are hidden as 404.'),
    409: json(zError, 'The AccessInvite is no longer PENDING and cannot be revoked.'),
  }
}

function conversationRuntimeResponses(method, contractVersion) {
  if (method === 'get') return {
    200: json(zConversationRuntimeHealth(contractVersion), 'Authenticated operational health only; it is not a claim or ownership gate.'),
    401: { description: 'CORE_CREDENTIAL_REQUIRED' },
    503: json(zConversationRuntimeHealth(contractVersion), 'Core is unavailable or the service bearer is not configured.'),
  }
  return {
    200: json(zConversationRuntimeResponse(contractVersion), 'Operation result; payload shape is validated by the operation-specific Core response contract.'),
    400: json(zConversationRuntimeResponse(contractVersion), 'Malformed envelope or operation payload.'),
    401: json(zConversationRuntimeResponse(contractVersion), 'CORE_CREDENTIAL_REQUIRED.'),
    408: json(zConversationRuntimeResponse(contractVersion), 'CONTRACT_DEADLINE_EXPIRED.'),
    409: json(zConversationRuntimeResponse(contractVersion), 'Authority, ownership, lease or operation conflict.'),
    413: json(zConversationRuntimeResponse(contractVersion), 'CONTRACT_REQUEST_TOO_LARGE: request body exceeds 64 KiB.'),
    500: json(zConversationRuntimeResponse(contractVersion), 'Invalid or oversized operation result; no valid success response is returned.'),
    503: json(zConversationRuntimeResponse(contractVersion), 'Core operation unavailable.'),
  }
}

function localOllamaResponse(schemaName, description) {
  return {
    description,
    headers: { 'Cache-Control': { schema: { type: 'string', enum: ['no-store'] } } },
    content: { 'application/json': { schema: { $ref: `#/components/schemas/${schemaName}` } } },
  }
}

function localOllamaError(description) {
  return {
    description,
    headers: { 'Cache-Control': { schema: { type: 'string', enum: ['no-store'] } } },
    content: { 'application/json': { schema: zError } },
  }
}

function registerLocalOllamaOperations(registry) {
  registry.registerPath({
    method: 'get',
    path: '/api/integration/local-ollama/models',
    operationId: 'listMainDevLocalOllamaModels',
    summary: 'List installed main-dev local Ollama models',
    description: 'Session-authenticated Business owner read for the default-off main-dev TEST ONLY profile. The server derives the unique allowlisted Business and connected server-owned LINE OA account from the viewer and persisted state; the request accepts no scope, endpoint or credential. This does not enable the profile outside its configured main-dev scope.',
    tags: ['Local model selection'],
    security: [{ SessionAuth: [] }],
    responses: {
      200: localOllamaResponse('LocalOllamaModelListResponse', 'Installed model IDs and the current selection for the server-derived scope.'),
      401: localOllamaError('AUTH_REQUIRED: a live authenticated session is required.'),
      404: localOllamaError('Profile is default-off, or the authenticated owner has no unique eligible allowlisted Business/OA scope.'),
      409: localOllamaError('A Business model-provider credential exists or the current primary selection is ambiguous/ineligible.'),
      503: localOllamaError('The local model inventory is unavailable; no model selection is changed.'),
    },
  })
  registry.registerPath({
    method: 'post',
    path: '/api/integration/local-ollama/selection',
    operationId: 'selectMainDevLocalOllamaModel',
    summary: 'Select an installed main-dev local Ollama model',
    description: 'Session-authenticated Business owner mutation for the default-off main-dev TEST ONLY profile. The strict request carries only modelId; the server derives the unique allowlisted Business and connected server-owned LINE OA account, re-lists installed models, stores model metadata only and promotes through the existing primary compare-and-swap/uniqueness gate. No endpoint, API key, IntegrationCredential or secret reference is accepted or created.',
    tags: ['Local model selection'],
    security: [{ SessionAuth: [] }],
    request: { body: { required: true, content: { 'application/json': { schema: zLocalOllamaSelectionRequest } } } },
    responses: {
      200: localOllamaResponse('LocalOllamaSelectionResponse', 'The installed local model is selected for the server-derived Business/OA scope.'),
      400: localOllamaError('MALFORMED_REQUEST or OLLAMA_MODEL_NOT_INSTALLED: modelId is invalid or absent from the current installed-model inventory.'),
      401: localOllamaError('AUTH_REQUIRED: a live authenticated session is required.'),
      404: localOllamaError('Profile is default-off, or the authenticated owner has no unique eligible allowlisted Business/OA scope.'),
      409: localOllamaError('Business credential, provider configuration, primary selection or concurrent compare-and-swap conflict; no partial selection is reported.'),
      413: localOllamaError('LOCAL_OLLAMA_INPUT_TOO_LARGE: request body exceeds 16 KiB.'),
      503: localOllamaError('The local model inventory is unavailable; no model selection is changed.'),
    },
  })
}

function registerInventoryOperations(registry) {
  const detailedOperations = new Set(['get /api/auth/csrf', 'get /api/projects/{id}/domain-view', 'get /api/projects/{id}/feature-view', 'get /api/projects/{id}/features', 'get /api/projects/{id}/features/{featureId}', 'get /api/projects/{id}/governance-snapshots', 'post /api/assets/intakes/validate', 'post /api/import/dry-run', 'post /api/import/commit', 'get /api/resolve', 'get /api/import/template'])
  for (const operation of ['post /api/dependencies','delete /api/dependencies/{id}','post /api/import/bundle/dry-run','post /api/import/bundle/commit']) detailedOperations.add(operation)
  detailedOperations.add('post /api/growth/external-marketing-reports')
  detailedOperations.add('get /api/integration/local-ollama/models')
  detailedOperations.add('post /api/integration/local-ollama/selection')
  detailedOperations.add('post /api/agent/memory-retention')
  for (const route of FEATURE_MUTATIONS) detailedOperations.add(`${route.method} ${route.path}`)
  // The customer-facing slice is registered from customer-surface.js with real schemas.
  for (const key of CUSTOMER_SURFACE_KEYS) detailedOperations.add(key)
  for (const [path, methods] of CURRENT_API_ROUTE_INVENTORY) {
    for (const method of methods) {
      const methodName = method.toLowerCase()
      if (detailedOperations.has(`${methodName} ${path}`)) continue
      const retentionSweep = methodName === 'post' && RETENTION_SWEEP_PATHS.has(path)
      const archiveExpiry = methodName === 'post' && path === '/api/crm/archive-expiry'
      const knowledgeStudio = path.startsWith('/api' + '/control/knowledge-studio' + '/')
      const knowledgeReplay = path === '/api/knowledge/ingestions/{runId}/replay'
      const conversationRuntime = CONVERSATION_RUNTIME_PATHS.has(path)
      const lineStockDisclosure = path === '/api/inventory/line-stock-disclosure' && methodName === 'post'
      const runtimeContractVersion = conversationRuntime ? conversationRuntimeVersion(path) : null
      const approvalDecision = path === '/api/agent/approval-requests/{id}/decision' && methodName === 'post'
      const approvalNotificationRead = path === '/api/agent/approval-notifications/{id}' && methodName === 'post'
      const missionSubmission = path === '/api/work/agent-mission-submissions' && methodName === 'post'
      const conversationAnalysis = path === '/api/crm/conversations/{id}/analysis' && methodName === 'get'
      const accessInviteMutation = path.startsWith('/api/access-invites')
      registry.registerPath({
        method: methodName,
        path,
        summary: archiveExpiry ? 'Expire and retire CRM chat archives'
          : accessInviteMutation ? `AccessInvite ${method.toLowerCase()}`
          : retentionSweep ? 'Run one domain-owned retention sweep'
          : conversationAnalysis ? 'Read consent-gated analysis for one CRM Inbox conversation'
          : missionSubmission ? 'Submit a verified Agent draft as one planned WorkItem'
          : conversationRuntime ? `Private Conversation Runtime ${method} adapter`
          : knowledgeReplay ? 'Retry one owner-authorized immutable Knowledge admission'
          : lineStockDisclosure ? 'Set explicit LINE stock-disclosure grant'
          : knowledgeStudio ? `Knowledge Studio ${method} read`
            : `Route inventory: ${method} ${path}`,
        description: archiveExpiry
          ? 'Deployment-authenticated with ZURI_RETENTION_SWEEP_TOKEN; accepts no request body and runs once per UTC day. Verifies each Tenant chain, appends one format-4 retirement file before deleting expired archive files, and returns aggregate counts only. Storage refusal and run-level failure answer 503.'
          : accessInviteMutation
          ? 'Session-authenticated Identity AccessInvite mutation. Requires the configured application Origin and the session-bound X-CSRF-Token issued by GET /api/auth/csrf. The actor comes from the trusted session; see Appendix A for strict bodies, scope authority and refusal behavior.'
          : retentionSweep
          ? 'Deployment-authenticated with the shared ZURI_RETENTION_SWEEP_TOKEN bearer; accepts no request body and returns only the audit event ID, per-class counts and whether this domain already ran today. CRM, Integration and Agent retain separate audit identities and sweep ownership.'
          : conversationAnalysis
          ? 'Session-authenticated, read-only projection for a conversation already visible in the selected Business Inbox. Enforces customer-domain visibility and current consent and erasure state; the response omits raw analysis-provider output. It does not add sibling-Business visibility or inference/provider operations.'
          : missionSubmission
          ? 'An authenticated human with current write access to the selected Workstream submits the current Agent mission revision and digest. The server derives Tenant/Business/Workspace/Project scope, records source provenance in the same transaction as one PLANNED WorkItem, and returns the same item on an identical replay. Submission does not grant Agent execution, approval, or release authority.'
          : conversationRuntime
          ? `Private ADR-106/SDD-110 service boundary. GET permits only health; POST accepts only the fixed ${runtimeContractVersion} operation enum. Core revalidates identity, Tenant/Business, account binding, consent/erasure, transport epoch, lease and ownership from authoritative state.${runtimeContractVersion === 'conversation-runtime.v2' ? ' v2 adds only the typed PRODUCT_FACTS deterministic turn; it does not expose general inventory access.' : ''} Request and response bodies are bounded to 64 KiB. Operation payload fields: services/conversation-runtime/contracts/${runtimeContractVersion.endsWith('.v2') ? 'v2' : 'v1'}/operation.schema.json.`
          : knowledgeReplay
            ? 'An authenticated same-Business OWNER retries only the current terminal Stage 16 benchmark-coverage failure. Revalidate exact source, file bytes and scope; attach one immutable FR-071 FULL_RUN child with CAS and audit. Keep the original source version and failed parent. The normal 17-stage and publication receipt gates still apply. An Enterprise API grant is not OWNER authority.'
          : lineStockDisclosure
            ? 'A session-authenticated active OWNER of the exact Business explicitly enables or disables stock availability disclosure for one LINE OA account and Product. The strict body is businessId, lineOaAccountId, productId, enabled, expectedVersion and reason. expectedVersion 0 creates the initial version; later writes use compare-and-swap. The default is disabled. Enabling requires an active Business, connected cloud LINE account and active Product; scope and OWNER failures are hidden as not found. This policy grants stock availability only, not price disclosure.'
          : approvalDecision
            ? 'An authenticated active direct OWNER of the exact Business submits APPROVE or REJECT. The actor is derived from the session. POST requires the session-bound X-CSRF-Token issued by GET /api/auth/csrf and an Origin matching the configured application origin; the checks run before the decision body is read.'
            : approvalNotificationRead
              ? 'The authenticated recipient marks their own in-app approval notification read. POST requires the session-bound X-CSRF-Token issued by GET /api/auth/csrf and an Origin matching the configured application origin.'
          : knowledgeStudio
            ? path.endsWith('/graph')
              ? 'Installation-operator-only, read-only projection of the generated Zuri document graph. No Business scope or database access is added; see Appendix A for bounds and unavailable states.'
              : 'Installation-operator-only, read-only exact Markdown lookup by a node ID in the generated graph. Source paths are resolved from indexed documents; see Appendix A for bounds and unavailable states.'
          : `Current handler inventory coverage for ${method} ${path}. This generic operation is deliberately transparent: handler-specific request and response fields are not claimed here; use Appendix A and live route validation for the detailed contract.`,
        tags: accessInviteMutation ? ['Identity AccessInvite'] : archiveExpiry || retentionSweep ? ['Data retention'] : conversationRuntime ? ['Internal service'] : lineStockDisclosure ? ['Inventory'] : knowledgeStudio ? ['Platform Control'] : ['Route inventory'],
        parameters: conversationRuntime
          ? [{ name: 'operation', in: 'path', required: true, schema: { type: 'string', enum: methodName === 'get' ? ['health'] : CONVERSATION_RUNTIME_OPERATIONS } }]
          : [
            ...pathParameters(path),
            ...((path.includes('/recovery-operations') || path.startsWith('/api/backup/transfers')) && methodName === 'post' ? [{
              name: 'X-Zuri-API-Write-CSRF', in: 'header', required: true,
              schema: { type: 'string', minLength: 1 },
              description: 'Live-session-bound API-write token issued by GET /api/auth/csrf.',
            }] : []),
            ...(conversationAnalysis ? [{ name: 'businessId', in: 'query', required: true, schema: { type: 'string', minLength: 1 } }] : []),
            ...((approvalDecision || approvalNotificationRead || missionSubmission || accessInviteMutation) ? [{
              name: 'X-CSRF-Token',
              in: 'header',
              required: true,
              schema: { type: 'string', minLength: 1 },
              description: 'Session-bound API-write token issued by GET /api/auth/csrf.',
            }] : []),
          ],
        ...(retentionSweep || archiveExpiry ? {} : { request: missionSubmission
          ? { body: { required: true, content: { 'application/json': { schema: zAgentMissionSubmission } } } }
          : conversationRuntime && methodName === 'post'
          ? { body: { required: true, content: { 'application/json': { schema: zConversationRuntimeEnvelope(runtimeContractVersion) } } } }
          : genericRequest(path, methodName) }),
        responses: archiveExpiry
          ? {
            200: json(zArchiveExpiryResponse, 'Archive expiry completed or already ran today; aggregate counts only.'),
            401: json(zError, 'RETENTION_SWEEP_CREDENTIAL_REQUIRED: valid deployment bearer required.'),
            503: json(zError, 'ARCHIVE_EXPIRY_UNAVAILABLE: storage was refused or the bounded run failed.'),
          }
          : retentionSweep
          ? {
            200: json(zRetentionSweepResponse, 'Sweep completed or already ran today; counts only, no retained payload content.'),
            401: json(zError, 'RETENTION_SWEEP_CREDENTIAL_REQUIRED: valid deployment bearer required.'),
            503: json(zError, 'RETENTION_SWEEP_UNAVAILABLE: the bounded sweep could not complete.'),
          }
          : conversationAnalysis
          ? {
            200: json(zRouteInventoryResponse, 'Read-only analysis projection and selected Inbox scope.'),
            400: json(zError, 'A valid conversation ID and selected Business ID are required.'),
            401: json(zError, 'Authenticated session required.'),
            403: json(zError, 'Selected Business or customer-domain read authority is unavailable.'),
            404: json(zError, 'The conversation is not present in the selected Inbox scope or its customer is erased.'),
            500: json(zError, 'Analysis data is unavailable.'),
          }
          : missionSubmission
          ? {
            200: json(zRouteInventoryResponse, 'The newly created or replayed PLANNED WorkItem and its immutable mission evidence identifiers.'),
            400: json(zError, 'The strict submission body is invalid.'),
            401: json(zError, 'An authenticated human session is required.'),
            403: json(zError, 'The human submitter lacks current write authority for the Workstream.'),
            404: json(zError, 'The Workstream or authorized mission source is unavailable.'),
            409: json(zError, 'The mission revision, digest, scope, or prior submission conflicts with current state.'),
            500: json(zError, 'Unexpected submission failure.'),
            503: json(zError, 'The verified Agent mission source is unavailable.'),
          }
          : accessInviteMutation ? accessInviteResponses(path)
          : conversationRuntime ? conversationRuntimeResponses(methodName, runtimeContractVersion) : genericResponses(path, methodName),
        ...(DISPLAY_PATHS.has(path)
          // FR-310: a one-time pairing code, or an opaque display or ticket bearer; never a session.
          ? { security: [] }
          // FR-318: a service credential on the business read; the contract and the
          // not-found fallback need none.
          : path === '/api/v1/businesses'
          ? { security: [{ ServiceCredential: [] }], 'x-zuri-contract': 'zuri-public/v1' }
          : path.startsWith('/api' + '/v1/')
          ? { security: [], 'x-zuri-contract': 'zuri-public/v1' }
          : archiveExpiry
          ? { security: [{ RetentionSweepOperator: [] }], 'x-zuri-contract': 'chat-evidence-archive-expiry/v1' }
          : retentionSweep
          ? { security: [{ RetentionSweepOperator: [] }], 'x-zuri-contract': 'retention-sweep/v1' }
          : conversationRuntime
          ? { security: [{ ConversationRuntimeService: [] }], 'x-zuri-contract': runtimeContractVersion }
          : conversationAnalysis
            ? { security: [{ SessionAuth: [] }], 'x-zuri-contract': 'crm-conversation-analysis-read/v1' }
          : missionSubmission
            ? { security: [{ SessionAuth: [] }], 'x-zuri-contract': 'agent-mission-intake/v1' }
          : accessInviteMutation
            ? { security: [{ SessionAuth: [] }], 'x-zuri-contract': 'identity-access-invite/v1' }
          : lineStockDisclosure
            ? { security: [{ SessionAuth: [] }], 'x-zuri-contract': 'line-stock-disclosure/v1' }
          : path.startsWith('/api/backup/transfers')
            ? { security: [{ SessionAuth: [] }], 'x-zuri-contract': 'compact-managed-blob-backup.v1' }
          : knowledgeReplay
            ? { security: [{ SessionAuth: [] }], 'x-zuri-contract': 'knowledge-admission-replay/v1' }
          : knowledgeStudio
            ? { security: [{ SessionAuth: [] }], 'x-zuri-contract': 'knowledge-studio/v1' }
          : path === '/api/businesses/{id}/agent-template'
            ? { security: ['get', 'post'].includes(methodName) ? [{ SessionAuth: [] }] : [], 'x-zuri-contract': 'business-agent-config/v1' }
            : path.startsWith('/api/agent/approval-requests') || path.startsWith('/api/agent/approval-notifications')
              ? { security: [{ SessionAuth: [] }], 'x-zuri-contract': 'agent-approval.v1' }
            : { 'x-zuri-contract': 'route-inventory' }),
        ...(path.includes('/recovery-operations') ? {
          security: [{ SessionAuth: [] }], 'x-zuri-activation': 'NOT_QUALIFIED',
          description: 'FR-292 recovery transport is gated pending the supported FR-293 backup transfer round trip. Ordinary routes have no service composition and return a typed 503 after live session/CSRF checks. POST uses X-Zuri-API-Write-CSRF from /api/auth/csrf. The action is preview (strict descriptor-then-content multipart), stage, confirm, inspect or abandon; prepare and status cannot be action-path aliases. Request/DTO details remain in Appendix A and the adopted recovery contract; route-inventory schemas do not claim generalized input semantics or qualification.',
        } : {}),
        ...(path.startsWith('/api/backup/transfers') ? {
          'x-zuri-activation': 'TEST_ADMISSION_ONLY',
          description: 'FR-293 private, no-store operator workflow. POST uses X-Zuri-API-Write-CSRF from /api/auth/csrf before reading JSON or raw application/x-tar. Export and confirm return 202 after durable job/attempt admission; poll status, and download an export package only after COMPLETE. Preview returns a target-local job and one-use confirmation binding; status and package GET reauthorize the current persisted session. Replace-all confirm requires a source-bound disposable TEST admission and leaves the generation NEEDS_ADMISSION. Every other target is refused before provider writes.',
        } : {}),
      })
    }
  }
}

const zImportRequest = z
  .object({
    plan: zPlanEnvelope,
    workspaceId: z.string().optional(),
    projectId: z.string().optional(),
  })
  .strict()

const zPreviewRow = z.object({
  kind: z.string(),
  code: z.string(),
  title: z.string().optional(),
  reason: z.string().optional(),
  matchedBy: z.enum(['externalRef', 'newMapping']).optional(),
  planCode: z.string().optional(),
})

const zDryRunResponse = z.object({
  valid: z.boolean(),
  errors: z.array(z.string()),
  workspace: z.object({ id: z.string(), code: z.string(), name: z.string() }).nullable().optional(),
  preview: z
    .object({
      inserts: z.array(zPreviewRow),
      updates: z.array(zPreviewRow),
      conflicts: z.array(zPreviewRow),
      dependencyCount: z.number(),
      externalRefCount: z.number(),
      matchedByExternalId: z.number(),
      summary: z.object({ insertCount: z.number(), updateCount: z.number(), conflictCount: z.number() }),
    })
    .nullable(),
})

const zCommitResponse = z.object({
  committed: z.boolean(),
  replay: z.boolean().optional().describe('true when the same plan was already committed and nothing was re-applied'),
  projectId: z.string().optional(),
  projectCode: z.string().optional(),
  errors: z.array(z.string()).optional(),
})

const zResolveResponse = z.object({
  id: z.string(),
  code: z.string(),
  type: z.string(),
  externalRef: zExternalRef.partial().optional(),
  externalRefs: z
    .array(z.object({ system: z.string(), value: z.string(), labelAs: z.boolean(), verifiedAt: z.string().nullable() }))
    .optional(),
})

const zAssetValidationIssue = z.object({
  code: z.string(),
  path: z.string(),
  message: z.string(),
})

const zAssetValidationResponse = z.object({
  mode: z.literal('PREVIEW_ONLY'),
  applied: z.literal(false),
  providerActions: z.array(z.string()),
  validation: z.object({
    ok: z.boolean(),
    value: zAssetIntakeEnvelope.nullable(),
    conflicts: z.array(z.unknown()),
    requiresHumanReview: z.boolean(),
    issues: z.array(zAssetValidationIssue),
  }),
  depreciationPreview: z.unknown().nullable(),
  unavailableAdapters: z.array(z.enum([
    'LINE_BINARY',
    'OCR_VISION',
    'GOOGLE_SHEET_SYNC',
    'PROCUREMENT_LOOKUP',
    'FINANCE_POSTING',
  ])),
})

const zError = z.object({ error: z.string(), issues: z.array(z.string()).optional() })

const json = (schema, description) => ({ description, content: { 'application/json': { schema } } })

export function buildOpenApiDocument({ serverUrl = '/' } = {}) {
  const registry = new OpenAPIRegistry()
  registry.register('FullPlanEnvelope', zFullPlanEnvelope)
  registry.register('HandoffContractV1', zHandoffContractV1)
  registry.register('PlanEnvelope', zPlanEnvelope)
  registerPipelineAdapters(registry)
  registry.register('ExternalRef', zExternalRef)
  registry.register('ImportRequest', zImportRequest)
  registry.register('DryRunResponse', zDryRunResponse)
  registry.register('CommitResponse', zCommitResponse)
  registry.register('ResolveResponse', zResolveResponse)
  registry.register('AssetIntakeEnvelope', zAssetIntakeEnvelope)
  registry.register('AssetValidationResponse', zAssetValidationResponse)
  registry.register('DomainRow', zDomainRow)
  registry.register('DomainView', zProjectDomainView)
  registry.register('DomainViewError', zDomainViewError)
  registry.register('CsrfToken', zApiWriteCsrfToken)
  registry.register('ApiWriteCsrfError', zApiWriteCsrfError)
  registry.register('FeatureReadError', zFeatureReadError)
  registry.register('FeatureRecord', zFeatureRecord)
  registry.register('DeletedFeatureRecord', zDeletedFeatureRecord)
  registry.register('FeatureView', zFeatureView)
  registry.register('FeatureRecordPage', zFeatureRecordPage)
  registry.register('GovernanceSnapshotMetadata', zGovernanceSnapshotMetadata)
  registry.register('GovernanceSnapshotPage', zGovernanceSnapshotPage)
  for (const [name, schema] of Object.entries({
    FeatureCreateInput: zFeatureCreateInput, FeaturePatchInput: zFeaturePatchInput,
    ContributionInput: zContributionInput, ContributionsReplaceInput: zContributionsReplaceInput,
    WorkLinkInput: zWorkLinkInput, WorkLinksReplaceInput: zWorkLinksReplaceInput,
    FeatureWorkSet: zFeatureWorkSet, FeatureWorkGraphInput: zFeatureWorkGraphInput,
    RequirementBindingInput: zRequirementBindingInput, RequirementBindingsReplaceInput: zRequirementBindingsReplaceInput,
    MutationReceipt: zMutationReceipt, MutationError: zMutationError,
    SourceManifestEntry: zSourceManifestEntry, SourceManifest: zSourceManifest,
    CaptureSnapshotInput: zCaptureSnapshotInput, GovernanceVerificationProof: zGovernanceVerificationProof,
    GovernanceSnapshot: zGovernanceSnapshot, SnapshotCaptureResult: zSnapshotCaptureResult,
  })) registry.register(name, schema)
  registry.registerComponent('securitySchemes', 'SessionAuth', {
    type: 'apiKey',
    in: 'cookie',
    name: AUTH_SESSION_COOKIE,
    description: 'Current server-resolved session. Authorization is recomputed from live server state; no role is inferred from cookie labels.',
  })
  registry.registerComponent('securitySchemes', 'ServiceCredential', {
    type: 'http', scheme: 'bearer',
    description: 'FR-317 Tenant service credential, accepted only by the /api/v1 surface for the scope the operation names.',
  })
  registry.registerComponent('securitySchemes', 'ConversationRuntimeService', {
    type: 'http', scheme: 'bearer', bearerFormat: 'opaque service token',
    description: 'Authenticates the Conversation Runtime process only. Core derives actor and Business authority from the claimed job and authoritative state.',
  })
  registry.registerComponent('securitySchemes', 'MspRetentionOperator', {
    type: 'http', scheme: 'bearer', bearerFormat: 'opaque maintenance token',
    description: 'ZURI_MSP_RETENTION_SWEEP_TOKEN authenticates the deployment maintenance caller. Recovery additionally requires an expiring host-only Ed25519 stopped-container attestation.',
  })
  registry.registerComponent('securitySchemes', 'RetentionSweepOperator', {
    type: 'http', scheme: 'bearer', bearerFormat: 'opaque deployment token',
      description: 'ZURI_RETENTION_SWEEP_TOKEN authenticates the deployment caller for domain-owned retention sweeps and CRM archive expiry.',
  })
  registry.register('Error', zError)
  registry.register('LocalOllamaModelListResponse', zLocalOllamaModelListResponse)
  registry.register('LocalOllamaSelectionRequest', zLocalOllamaSelectionRequest)
  registry.register('LocalOllamaSelectionResponse', zLocalOllamaSelectionResponse)
  registry.registerComponent('securitySchemes', 'MarketingReportBinding', {
    type: 'http', scheme: 'bearer', bearerFormat: 'zmr_ report-only secret',
    description: 'Current active dedicated source/target binding plus deny-default Business ingest policy. Not a SessionAuth or Enterprise API credential. Rechecked on every intake, replay and contention retry.',
  })
  // @req FR-281, FR-282 — document the approved byte contract without copying
  // its nested whitelist into a second validator. Runtime validation is the
  // strict wire parser; the generic object schema below is inventory only.
  registry.registerPath({
    method: 'post', path: '/api/growth/external-marketing-reports',
    summary: 'Accept immutable reported Marketing evidence', tags: ['Marketing report'],
    security: [{ MarketingReportBinding: [] }],
    description: 'Exact canonical zuri-marketing-report/0.1 UTF-8 JSON bytes, maximum 262144 bytes, identity content encoding. The paired Go contract owns the complete whitelist/hash and strict receipt. Native SQLite evidence/audit commit precedes any receipt; identical authorized replay returns the original receipt. No native plan, review, decision or verified revenue write. PostgreSQL receiver runtime is disabled.',
    request: { body: { required: true, content: { 'application/json': { schema: zRouteInventoryRequest } } } },
    responses: {
      200: json(zRouteInventoryResponse, 'Original committed receipt for identical authorized replay.'),
      201: json(zRouteInventoryResponse, 'Strict reported-evidence receipt after atomic evidence/audit commit.'),
      401: json(zError, 'Generic invalid, missing or revoked report credential.'),
      404: json(zError, 'Current target or crossed source/target scope refusal.'),
      409: json(zError, 'Same binding/report identity with different frozen bytes.'),
      413: json(zError, 'Request exceeds 262144 bytes.'),
      415: json(zError, 'Unsupported JSON media type, charset or content encoding.'),
      422: json(zError, 'Invalid wire bytes, canonicalization, hash or fields.'),
      503: json(zError, 'Receiver unavailable or bounded contention exhausted; no ACK.'),
    },
    'x-zuri-contract': 'zuri-marketing-report/0.1', 'x-maxBytes': 262144,
  })

  // @req FR-252 — detailed read contracts use the same strict runtime DTOs;
  // mutation operations join only when their handlers are implemented.
  const featureFailure = (description) => ({
    description,
    headers: {
      'Cache-Control': { schema: { type: 'string', enum: ['no-store'] } },
      'X-Request-ID': { schema: { type: 'string', format: 'uuid' } },
    },
    content: { 'application/json': { schema: { $ref: '#/components/schemas/FeatureReadError' } } },
  })
  const pageQuery = {
    limit: z.number().int().min(1).max(50).optional(),
    cursor: z.string().min(1).max(4096).optional(),
  }
  const featureReads = [
    {
      path: '/api/projects/{id}/feature-view', operationId: 'getProjectFeatureView',
      summary: 'Read explicit Project Features and distinct WorkItem counts',
      schema: 'FeatureView',
      description: 'Full Project hierarchy is proved before reads. At most 200 active records; shared work counts once. Aggregate snapshot remains UNAVAILABLE. Per-record key/revision evidence requires bound-commit verification. Owners receive the complete graph CAS token in ETag; shared readers do not.',
      etagDescription: 'Owner-only graph CAS token over all Feature ids, versions and deletion instants, including tombstones in the same read transaction.',
      extraResponses: { 413: featureFailure('FEATURE_VIEW_LIMIT_EXCEEDED: the aggregate exceeds its fixed response bound.') },
    },
    {
      path: '/api/projects/{id}/features', operationId: 'listProjectFeatures',
      summary: 'List active Features or owner-visible minimal tombstones',
      schema: 'FeatureRecordPage',
      description: 'Stable code/id ordering and a signed scope-bound cursor. ACTIVE includes non-deleted DRAFT, ACTIVE and RETIRED records. Non-owner DELETED requests receive a redacted 404.',
      query: z.object({ ...pageQuery, visibility: z.enum(['ACTIVE', 'DELETED']).optional(), lifecycle: z.enum(['DRAFT', 'ACTIVE', 'RETIRED']).optional() }).strict(),
      extraResponses: { 400: featureFailure('MALFORMED_REQUEST or INVALID_CURSOR: bounded query or cursor is invalid.') },
    },
    {
      path: '/api/projects/{id}/features/{featureId}', operationId: 'getProjectFeature',
      summary: 'Read one scoped active Feature and its explicit relationships',
      schema: 'FeatureRecord', detail: true,
      description: 'The Feature must belong to the authorized URL Project. Unknown, deleted, foreign and invalid-hierarchy targets share a redacted 404.',
      etagDescription: 'Strong Feature CAS token for the returned id and version.',
    },
    {
      path: '/api/projects/{id}/governance-snapshots', operationId: 'listProjectGovernanceSnapshots',
      summary: 'List owner-authorized Project snapshot metadata',
      schema: 'GovernanceSnapshotPage',
      description: 'Business owner capability is required after Project hierarchy proof. Returns bounded metadata only; no source manifest, verification payload, checkout path or mutation receipt.',
      query: z.object(pageQuery).strict(),
      extraResponses: {
        400: featureFailure('MALFORMED_REQUEST or INVALID_CURSOR: bounded query or cursor is invalid.'),
        403: featureFailure('CAPABILITY_DENIED: an in-scope reader lacks snapshot metadata capability.'),
      },
    },
  ]
  for (const route of featureReads) {
    registry.registerPath({
      method: 'get', path: route.path, operationId: route.operationId,
      summary: route.summary, description: route.description,
      tags: ['Feature view'], security: [{ SessionAuth: [] }],
      request: {
        params: z.object({ id: z.string().uuid(), ...(route.detail ? { featureId: z.string().uuid() } : {}) }).strict(),
        ...(route.query ? { query: route.query } : {}),
      },
      responses: {
        200: {
          description: 'Authorized read; no persistence, audit or progress change.',
          headers: {
            'Cache-Control': { schema: { type: 'string', enum: ['no-store'] } },
            ...(route.etagDescription ? { ETag: { description: route.etagDescription, schema: { type: 'string', maxLength: 4096 } } } : {}),
          },
          content: { 'application/json': { schema: { $ref: '#/components/schemas/' + route.schema } } },
        },
        401: featureFailure('AUTH_REQUIRED: no valid live session.'),
        404: featureFailure('RESOURCE_NOT_FOUND: missing, deleted, foreign or hierarchy-invalid target; identifiers are redacted.'),
        503: featureFailure('SESSION_UNAVAILABLE or DATA_INTEGRITY_UNAVAILABLE: source authority is unavailable; internal details are redacted.'),
        ...route.extraResponses,
      },
    })
  }

  const mutationHeaders = {
    'Cache-Control': { schema: { type: 'string', enum: ['no-store'] } },
    'X-Request-ID': { schema: { type: 'string', format: 'uuid' } },
  }
  const mutationFailure = (description) => ({
    description, headers: mutationHeaders,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/MutationError' } } },
  })
  for (const route of FEATURE_MUTATIONS) {
    const success = (description) => ({
      description,
      headers: { ...mutationHeaders, ETag: { schema: { type: 'string', minLength: 1, maxLength: 4096 } } },
      content: { 'application/json': { schema: { $ref: '#/components/schemas/' + (route.capture ? 'SnapshotCaptureResult' : 'MutationReceipt') } } },
    })
    registry.registerPath({
      method: route.method, path: route.path, operationId: route.operationId,
      summary: route.summary, tags: ['Feature mutations'], security: [{ SessionAuth: [] }],
      description: 'Live session, exact configured Origin, session-bound CSRF and Business mutation authority are required. Project hierarchy is proved and locked before body normalization, receipt lookup or effects. Rows, one receipt and one AuditEvent commit atomically. Same normalized intent replays the original effect with a fresh requestId; a changed hash refuses. ' +
        (route.capture ? 'Input is intent only. The operator-bound Git verifier supplies VALID proof; failed capture inserts nothing. Response is {snapshot,receipt}, without an absolute checkout path.' : 'Response is the direct receipt. Read the current DTO after success. Unknown Domain, invalid allocation, unproven key/revision and cross-scope bindings refuse.') +
        (route.cas ? ' If-Match must equal the current strong Feature or complete graph token.' : ''),
      request: {
        params: z.object({ id: z.string().uuid(), ...(route.path.includes('{featureId}') ? { featureId: z.string().uuid() } : {}) }).strict(),
        headers: z.object({
          Origin: z.string().url(),
          'X-CSRF-Token': z.string().min(1),
          'Idempotency-Key': z.string().min(8).max(128),
          ...(route.cas ? { 'If-Match': z.string().min(1).max(4096) } : {}),
        }),
        ...(route.schema ? { body: { required: true, content: { 'application/json': { schema: route.schema } } } } : {}),
      },
      responses: {
        200: success(route.create ? 'Original committed result replayed after fresh authorization.' : 'Mutation committed, or original committed result replayed after fresh authorization.'),
        ...(route.create ? { 201: success('First successful creation; durable effect and receipt committed.') } : {}),
        400: mutationFailure('MALFORMED_REQUEST: the owned request body or idempotency input is invalid.'),
        401: mutationFailure('AUTH_REQUIRED: missing, expired or revoked live session.'),
        403: mutationFailure('CSRF_INVALID or CAPABILITY_DENIED: origin/token or Business mutation authority refused.'),
        404: mutationFailure('RESOURCE_NOT_FOUND: missing, foreign, deleted or hierarchy-invalid target; no cross-scope details.'),
        409: mutationFailure('Idempotency, duplicate code, relationship or restore allocation conflict; no partial change.'),
        ...(route.cas ? {
          412: mutationFailure('VERSION_MISMATCH: reread currentVersion/currentEtag before a new deliberate intent.'),
          428: mutationFailure('PRECONDITION_REQUIRED: If-Match was not supplied.'),
        } : {}),
        422: mutationFailure('Domain, lifecycle, capacity, graph membership, allocation or verified snapshot/revision invariant refused.'),
        503: mutationFailure('SESSION_UNAVAILABLE or DATA_INTEGRITY_UNAVAILABLE: safe retryable refusal without internal details.'),
      },
    })
  }

  // @req FR-252 — publish the issuer's actual runtime schemas and refusal
  // contract; no Feature mutation route is advertised before it exists.
  const csrfFailure = (description) => ({
    description,
    headers: {
      'Cache-Control': { schema: { type: 'string', enum: ['no-store'] } },
      'X-Request-ID': { schema: { type: 'string', format: 'uuid' } },
    },
    content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiWriteCsrfError' } } },
  })
  registry.registerPath({
    method: 'get',
    path: '/api/auth/csrf',
    operationId: 'getApiWriteCsrfToken',
    summary: 'Issue a live-session-bound API-write CSRF token',
    description:
      'Requires the live persisted zuri_session and the configured PUBLIC_BASE_URL Origin. ' +
      'When this GET has no Origin, Sec-Fetch-Site same-origin or a same-origin Referer is required. ' +
      'The zuri_api_write.v1 token expires within 15 minutes and before its session expires. ' +
      'Keep it in browser memory; no CORS response is provided. It is distinct from plugin consent and grants no Business capability.',
    tags: ['Identity CSRF'],
    security: [{ SessionAuth: [] }],
    responses: {
      200: {
        description: 'Session-bound API-write token; never cache or persist it in browser storage.',
        headers: { 'Cache-Control': { schema: { type: 'string', enum: ['no-store'] } } },
        content: { 'application/json': { schema: { $ref: '#/components/schemas/CsrfToken' } } },
      },
      401: csrfFailure('AUTH_REQUIRED: no valid live persisted session.'),
      403: csrfFailure('CSRF_INVALID: request origin is foreign or unproven.'),
      503: csrfFailure('SESSION_UNAVAILABLE: session store, issuer or explicit configuration is unavailable; details are redacted.'),
    },
  })

  registry.registerPath({
    method: 'post',
    path: '/api/assets/intakes/validate',
    summary: 'Validate one canonical Asset intake envelope without applying it',
    description:
      'Requires a trusted viewer with access to the selected Business and Asset Management domain. ' +
      'This preview performs no upload, OCR/Vision call, LINE retrieval, Sheet synchronization, ' +
      'Procurement lookup, Asset persistence, Finance approval or journal posting.',
    tags: ['Asset Management'],
    request: { body: { content: { 'application/json': { schema: zAssetIntakeEnvelope } } } },
    responses: {
      200: json(zAssetValidationResponse, 'Validation result and optional deterministic depreciation preview'),
      400: json(zError, 'Malformed request'),
      401: json(zError, 'Authentication required'),
      403: json(zError, 'Asset Management is not enabled for this Business'),
      404: json(zError, 'Business not found or not visible'),
    },
  })

  registry.registerPath({
    method: 'get',
    path: '/api/projects/{id}/domain-view',
    operationId: 'getProjectDomainView',
    summary: 'Read the authorized Project Execution Domains projection',
    description:
      'Read-only Phase A projection of FR-070 Workstream domain bindings. ' +
      'Authorization is resolved against the Project Business/Workspace hierarchy before Workstream or WorkItem aggregation. ' +
      'Unknown immutable domain ids remain visible as UNMAPPED; Feature, blocker, contract, gap and snapshot fields remain unavailable in Phase A.',
    tags: ['Domain view'],
    security: [{ SessionAuth: [] }],
    request: { params: z.object({ id: z.string().uuid() }).strict() },
    responses: {
      200: {
        description: 'Successful authorized result.',
        content: { 'application/json': { schema: { $ref: '#/components/schemas/DomainView' } } },
      },
      401: {
        description: 'No valid live session. The redacted body contains no Project, Business or domain identifiers.',
        headers: {
          'X-Request-ID': {
            description: 'Fresh server-generated request UUID; equal to the response body requestId.',
            schema: { type: 'string', format: 'uuid' },
          },
        },
        content: { 'application/json': { schema: { $ref: '#/components/schemas/DomainViewError' } } },
      },
      404: {
        description: 'The Project is unknown, deleted, foreign-scope or hierarchy-invalid. The same redacted response prevents target enumeration.',
        headers: {
          'X-Request-ID': {
            description: 'Fresh server-generated request UUID; equal to the response body requestId.',
            schema: { type: 'string', format: 'uuid' },
          },
        },
        content: { 'application/json': { schema: { $ref: '#/components/schemas/DomainViewError' } } },
      },
      503: {
        description: 'The session or read service is temporarily unavailable; internal details are redacted.',
        headers: {
          'X-Request-ID': {
            description: 'Fresh server-generated request UUID; equal to the response body requestId.',
            schema: { type: 'string', format: 'uuid' },
          },
        },
        content: { 'application/json': { schema: { $ref: '#/components/schemas/DomainViewError' } } },
      },
      500: {
        description: 'Unexpected failure; internal details are redacted.',
        headers: {
          'X-Request-ID': {
            description: 'Fresh server-generated request UUID; equal to the response body requestId.',
            schema: { type: 'string', format: 'uuid' },
          },
        },
        content: { 'application/json': { schema: { $ref: '#/components/schemas/DomainViewError' } } },
      },
    },
  })

  registry.registerPath({
    method: 'post',
    path: '/api/import/dry-run',
    summary: 'Validate a plan envelope and preview the changes — writes nothing',
    description:
      'Identity is resolved externalRef → code → new. Conflicts (an external id pointing at a different record, ' +
      'a type mismatch, or the same id claimed twice in one batch) are reported, never guessed.',
    tags: ['Intake'],
    request: { body: { content: { 'application/json': { schema: zImportRequest } } } },
    responses: {
      200: json(z.union([zDryRunResponse,zDeltaPreview]), 'Legacy or adopted delta preview'),
      ...Object.fromEntries([400,401,404,409,413,422,503].map(status => [status,json(z.union([zError,zPipelineFailure]), 'Malformed, unauthorized, stale or refused request')])),
    },
  })

  registry.registerPath({
    method: 'post',
    path: '/api/import/commit',
    summary: 'Commit a plan envelope in a single transaction',
    description:
      'Re-runs the dry run and refuses on any conflict. Entities matched by external id are updated in place — ' +
      'their existing code is never overwritten. A newly applied plan appends one PLAN_IMPORTED audit event; identical authorized plans replay the original result without another event. ' +
      'Full plans at schemaVersion 1.0 and 1.1 derive replay identity from normalized content, actor and Workspace; 1.2 uses trace.idempotencyKey.',
    tags: ['Intake'],
    request: { body: { content: { 'application/json': { schema: zImportRequest } } } },
    responses: {
      200: json(z.union([zCommitResponse,zDeltaCommit]), 'Legacy or adopted delta commit'),
      ...Object.fromEntries([400,401,404,409,413,422,503].map(status => [status,json(z.union([zError,zPipelineFailure]), 'Malformed, unauthorized, stale or refused request')])),
    },
  })

  registry.registerPath({
    method: 'get',
    path: '/api/resolve',
    summary: 'Resolve a record by our code or by the customer’s own core id',
    description: 'Resolve by internal type/code or external system/value. The response preserves the internal id and returns mapped external references without changing primary-key ownership.',
    tags: ['Identity'],
    request: {
      query: z.object({
        type: z.string().optional().openapi({ example: 'PROJECT' }),
        code: z.string().optional().openapi({ example: 'PRJ-B01-TRANSFORM' }),
        system: z.string().optional().openapi({ example: 'SAP' }),
        value: z.string().optional().openapi({ example: 'CUST-88421' }),
      }),
    },
    responses: {
      200: json(zResolveResponse, 'Internal id plus any external ids mapped to it'),
      404: json(zError, 'Nothing matched'),
    },
  })

  registry.registerPath({
    method: 'get',
    path: '/api/import/template',
    summary: 'Download the Excel intake template generated from this schema',
    description: 'Returns the XLSX intake template generated from the same PlanEnvelope contract used by the JSON intake endpoints.',
    tags: ['Intake'],
    responses: { 200: { description: 'XLSX workbook' } },
  })

  registerLocalOllamaOperations(registry)
  registry.registerPath({
    method: 'post', path: '/api/agent/memory-retention', operationId: 'runMspSessionRetention',
    tags: ['Memory maintenance'], summary: 'Sweep MSP session retention or reconcile a stopped-container run',
    description: 'Bodyless sweep uses only server-configured single Tenant/Workspace/key; optional dry_run=true journals counts without tombstoning. Pending LINE/memory delivery defers the Tenant. Recovery requires exactly reconcileRunId, stoppedContainerId and proof (Ed25519 claims/signature); no Tenant or clock is caller-selectable. Host inspects the exact stopped container with PID zero before signing; only its public verifier key is installed on web. Matching run, old/current container, project/revision and <=60s expiry are verified before immutable reconciliation audit.',
    security: [{ MspRetentionOperator: [] }],
    request: { query: z.object({ dry_run: z.enum(['true', 'false']).optional() }).strict(),
      body: { required: false, content: { 'application/json': { schema: z.object({ reconcileRunId: z.string().uuid(), stoppedContainerId: z.string().regex(/^[0-9a-f]{64}$/),
        proof: z.object({ claims: z.object({ runId: z.string().uuid(), stoppedContainerId: z.string(), currentContainerId: z.string(), project: z.string(), appRevision: z.string(),
          issuedAt: z.number().int(), expiresAt: z.number().int(), nonce: z.string().uuid() }).strict(), signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/) }).strict() }).strict() } } } },
    responses: { 200: json(z.record(z.string(), z.unknown()), 'Completed bounded sweep/dry-run or correlated reconciliation audit; counts/IDs only.'),
      400: json(zError, 'Invalid query or recovery body.'), 401: json(zError, 'Maintenance credential required.'),
      503: json(z.record(z.string(), z.unknown()), 'DEFERRED/PARTIAL/UNKNOWN/FAILED or unavailable; not a retention success.') },
  })
  registerCustomerSurface(registry, { zError, json, pathParameters })
  registerInventoryOperations(registry)

  const generator = new OpenApiGeneratorV3(registry.definitions)
  const document = generator.generateDocument({
    openapi: '3.0.3',
    info: {
      title: 'Zuri v2 Project Manager — Enterprise Intake API',
      version: '1.1.0',
      description: [
        'Backend-first integration surface. Every intake surface (UI wizard, Excel, agent JSON, this API)',
        'ends at the same pipeline: validate → dry run → preview → transactional commit → audit.',
        '',
        'Identity rules:',
        '- Your core id stays yours: it is mapped onto our internal UUID and never becomes a primary key.',
        '- Our `code` is our namespace; an external id never overwrites it.',
        '- Upsert order is externalRef → code → create.',
        '',
        `Execution modes: ${EXECUTION_MODES.join(', ')}.`,
        `Progress strategies: ${PROGRESS_STRATEGIES.join(', ')}.`,
        '',
        'The document contains complete current route coverage. Operations tagged x-zuri-contract=route-inventory are explicit inventory entries whose handler-specific fields are intentionally not generalized; Appendix A and runtime validation remain authoritative for those details.',
      ].join('\n'),
    },
    servers: [{ url: serverUrl }],
    tags: [
      ...CUSTOMER_SURFACE_TAGS,
      { name: 'Intake', description: 'Plan envelope in, work graph out' },
      { name: 'Asset Management', description: 'Evidence-backed physical Asset intake previews' },
      { name: 'Domain view', description: 'Authorized Project Execution Domains projections' },
      { name: 'Feature view', description: 'Scoped explicit Project Features and verified reference reads' },
      { name: 'Feature mutations', description: 'Owner writes with live CSRF, CAS, idempotency and atomic audit' },
      { name: 'Local model selection', description: 'Default-off owner controls for the main-dev TEST ONLY local model profile' },
      { name: 'Data retention', description: 'Deployment-authenticated, counts-only domain retention sweeps' },
      { name: 'Identity', description: 'Map customer core ids onto internal records' },
      { name: 'Inventory', description: 'Explicitly scoped inventory disclosure policy administration' },
      { name: 'Platform Control', description: 'Installation-operator-only operational reads' },
      { name: 'Route inventory', description: 'Complete current route/method coverage with transparent generic boundaries' },
    ],
    'x-zuri-route-inventory': {
      source: 'src/app/api/**/route.js plus explicit OAuth callbacks',
      pathCount: CURRENT_API_ROUTE_INVENTORY.length,
      operationCount: CURRENT_API_ROUTE_INVENTORY.reduce((count, [, methods]) => count + methods.length, 0),
    },
  })
  // OpenAPI 3.0 represents Zod's `z.null()` as `nullable: true`. Add the
  // candidate's explicit null enum to the two Phase A fields so consumers can
  // distinguish an unavailable value from a nullable future value, while the
  // runtime Zod schemas remain the single validation authority.
  for (const [schemaName, field] of [['DomainView', 'snapshotId'], ['DomainRow', 'blockerCount']]) {
    const schema = document.components?.schemas?.[schemaName]
    if (schema?.properties?.[field]) schema.properties[field].enum = [null]
  }
  // Zod superRefine predicates are not represented by zod-to-openapi. Keep
  // their machine-readable forms explicit and exercise both validators with
  // the same pair/discriminator/path cases in openapi-docs.test.js.
  // @req FR-085 — authorized release DTO; listing projection remains opt-in.
  document.paths['/api/work/{id}'].get.summary = 'Read authorized WorkItem handoff release state'
  document.paths['/api/work/{id}'].get.description = 'Authorize the WorkItem first. Return held, blockers, truncated, restricted; unreadable predecessors return held true, blockers empty, truncated false, restricted true. Blockers sorted by dependencyId, max100, safe app-relative predecessor links. Protected PATCH entries recheck under the shared graph lock and refuse held work with409 or redacted unavailable scope with404.'
  document.paths['/api/work'].get.parameters = [...(document.paths['/api/work'].get.parameters || []), {in:'query',name:'release',schema:{type:'string',enum:['1']},description:'Opt in to an authorized per-item release DTO on every listed item; default listing stays compatible.'}]
  const schemas = document.components.schemas
  schemas.WorkReleaseState = {type:'object',additionalProperties:false,required:['held','blockers','truncated','restricted'],properties:{held:{type:'boolean'},truncated:{type:'boolean'},restricted:{type:'boolean'},blockers:{type:'array',maxItems:100,items:{type:'object',additionalProperties:false,required:['dependencyId','predecessor','state','reason'],properties:{dependencyId:{type:'string'},predecessor:{type:'object',additionalProperties:false,required:['type','id','label','href'],properties:{type:{type:'string'},id:{type:'string'},label:{type:'string'},href:{type:'string',pattern:'^/projects/[^/]+/board$'}}},state:{type:'string',enum:['DECLARED','INVALID']},reason:{type:'string',enum:['UNSATISFIED','EVIDENCE_UNAVAILABLE']}}}}}}
  document.paths['/api/work/{id}'].get.responses['200'] = {description:'Authorized release state',content:{'application/json':{schema:{$ref:'#/components/schemas/WorkReleaseState'}}}}

  const provenancePair = [
    {
      required: ['canonicalFeatureKey', 'governanceSnapshotId'],
      properties: {
        canonicalFeatureKey: { type: 'string', nullable: true, enum: [null] },
        governanceSnapshotId: { type: 'string', nullable: true, enum: [null] },
      },
    },
    {
      required: ['canonicalFeatureKey', 'governanceSnapshotId'],
      properties: {
        canonicalFeatureKey: { type: 'string', minLength: 1, maxLength: 200 },
        governanceSnapshotId: { type: 'string', format: 'uuid' },
      },
    },
  ]
  schemas.FeatureCreateInput.oneOf = [
    { not: { anyOf: [{ required: ['canonicalFeatureKey'] }, { required: ['governanceSnapshotId'] }] } },
    ...provenancePair,
  ]
  schemas.FeatureRecord.oneOf = provenancePair
  schemas.FeaturePatchInput.minProperties = 1
  const receiptKinds = {
    CREATE_FEATURE: ['PROJECT', 'POST', 'PROJECT_FEATURE'],
    UPDATE_FEATURE: ['FEATURE', 'PATCH', 'PROJECT_FEATURE'],
    REPLACE_CONTRIBUTIONS: ['FEATURE', 'PUT', 'PROJECT_FEATURE'],
    REPLACE_WORK_LINKS: ['FEATURE', 'PUT', 'PROJECT_FEATURE'],
    REPLACE_FEATURE_WORK_GRAPH: ['PROJECT', 'PUT', 'PROJECT_FEATURE_GRAPH'],
    REPLACE_REQUIREMENT_BINDINGS: ['FEATURE', 'PUT', 'PROJECT_FEATURE'],
    DELETE_FEATURE: ['FEATURE', 'DELETE', 'PROJECT_FEATURE'],
    RESTORE_FEATURE: ['FEATURE', 'POST', 'PROJECT_FEATURE'],
    CAPTURE_GOVERNANCE_SNAPSHOT: ['PROJECT', 'POST', 'GOVERNANCE_SNAPSHOT'],
  }
  schemas.MutationReceipt.properties.version = { type: 'integer', minimum: 1, nullable: true }
  schemas.MutationReceipt.oneOf = Object.entries(receiptKinds).map(([operation, [targetType, httpMethod, resourceType]]) => ({
    required: ['operation', 'targetType', 'httpMethod', 'resourceType', 'version'],
    properties: {
      operation: { type: 'string', enum: [operation] },
      targetType: { type: 'string', enum: [targetType] },
      httpMethod: { type: 'string', enum: [httpMethod] },
      resourceType: { type: 'string', enum: [resourceType] },
      version: resourceType === 'PROJECT_FEATURE'
        ? { type: 'integer', minimum: 1 }
        : { type: 'integer', nullable: true, enum: [null] },
    },
  }))
  schemas.SnapshotCaptureResult.properties.receipt = {
    allOf: [
      { $ref: '#/components/schemas/MutationReceipt' },
      { properties: { operation: { type: 'string', enum: ['CAPTURE_GOVERNANCE_SNAPSHOT'] } } },
    ],
  }
  schemas.SnapshotCaptureResult.description = 'A committed snapshot and its CAPTURE_GOVERNANCE_SNAPSHOT receipt. snapshot.id must equal receipt.resourceId; the server validates this cross-field relationship.'
  schemas.SnapshotCaptureResult['x-resource-identity'] = 'snapshot.id == receipt.resourceId'
  schemas.SourceManifestEntry.properties.path.pattern = /^(?![A-Za-z]:)(?!.*(?:^|\/)\.{1,2}(?:\/|$))(?!.*[\\\u0000-\u001f\u007f])[^/]+(?:\/[^/]+)*$/.source
  schemas.SourceManifest['x-maxBytes'] = 1024 * 1024
  schemas.SourceManifest.description = 'Compact UTF-8 normalized manifest, at most 1 MiB. Paths are unique across entries. Runtime also enforces path uniqueness when hashes differ; JSON Schema uniqueItems alone cannot express that key constraint.'
  schemas.SourceManifest.properties.entries.uniqueItems = true
  schemas.FeatureWorkGraphInput.properties.affectedWorkItemIds.uniqueItems = true
  return document
}
