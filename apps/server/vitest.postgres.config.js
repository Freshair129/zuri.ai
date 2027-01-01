// @req FR-079 — test-only RAG delivery proof is fenced on the real PostgreSQL engine.
// @tested tests/integration/main-dev-test-rag-delivery.test.js
// @tested tests/integration/fr253-pricing-catalog.test.js
// @tested tests/integration/conversation-runtime-product-facts-vertical.test.js
// @req FR-291 — actual policy, projection, publication, paired Runtime and recovery tests on disposable PostgreSQL.
// @tested tests/integration/line-stock-disclosure-policy.test.js
// @tested tests/integration/line-product-facts.test.js
// @tested tests/integration/line-published-price-reader.test.js
// @tested tests/integration/conversation-runtime-product-facts.test.js
// @tested tests/integration/line-stock-policy-backup.test.js
import base from './vitest.config'
// @req FR-292, FR-293 — consumer lineage and erasure regressions on disposable PG.
// @tested tests/integration/managed-blob-recovery-consumers.test.js

// @spec ADR-115 — fresh-install acceptance creates only unique owned Docker TEST targets.
// @tested tests/postgres/compact-fresh-install.test.js
// Docker acceptance is explicitly selected; the established embedded-only
// default keeps its existing platform contract. A dedicated Linux CI job runs
// the Compact profile, while the same explicit command works with Desktop.
const compactFiles = ['tests/postgres/compact-fresh-install.test.js', 'tests/postgres/marketing-report-native.test.js']
const compactRequested = compactFiles.filter(file => process.argv.some(arg => arg.replaceAll('\\', '/').endsWith(file)))
const compactSelected = compactRequested.length > 0
if (compactSelected && process.argv.some(arg => /tests[\/\\].+\.test\.js$/.test(arg) && !compactFiles.some(file => arg.replaceAll('\\', '/').endsWith(file)))) throw new Error('COMPACT_POSTGRES_PROFILE_MIXED')
// @req FR-293 — the transfer round trip replaces every snapshot table, so it
// runs alone on the embedded disposable PostgreSQL target, never alongside
// the shared-cluster PostgreSQL suites.
const transferFile = 'tests/integration/managed-blob-transfer.test.js'
const transferSelected = process.argv.some(arg => arg.replaceAll('\\', '/').endsWith(transferFile))
if (transferSelected && process.argv.some(arg => /tests[\/\\].+\.test\.js$/.test(arg) && !arg.replaceAll('\\', '/').endsWith(transferFile))) throw new Error('MANAGED_BLOB_TRANSFER_POSTGRES_PROFILE_MIXED')

// @req FR-235 — delayed GKS send, missing receipt and transient citation recovery
// use the same actual job/trace transactions on disposable PostgreSQL and SQLite.
// @tested tests/integration/server-line-jobs.test.js

// @req FR-149, FR-150 — the WorkToolPort suite on PostgreSQL, the production
// engine: the SAME test file the default config runs on SQLite, against a
// disposable embedded PostgreSQL that tests/global-setup-postgres.js starts and
// deletes. Run with `npm run test:postgres`. Nothing here reads a database URL
// from the environment, so it can never reach a real or shared database.
// @spec ADR-057
// The group-memory erasure due-selection runs here too: its anti-join is raw SQL.
// @tested tests/integration/conversation-runtime-work-tool-port.test.js
// @tested tests/integration/line-memory-erasure-due-query.test.js
// @req FR-285 — Agent Factory uses the same scoped persistence/rollback suite
// on both isolated SQLite and disposable PostgreSQL; no external DB URL is used.
// @tested tests/integration/agent-business-factory.test.js
// @tested tests/integration/agent-factory-backup.test.js
// @req FR-286 — standard Business provisioning uses the same scope and rollback
// acceptance against the isolated SQLite and disposable PostgreSQL adapters.
// @tested tests/integration/business-provisioning-template.test.js
// @tested tests/integration/business-provisioning-backup.test.js
// @req FR-026 — approval quorum and atomic Gate F execution also run on the
// disposable PostgreSQL cluster, without reading a database URL.
// @tested tests/integration/agent-approval-gateway.test.js
// @req FR-180 — ATP source consistency and reservation fencing use independent
// clients against the same disposable PostgreSQL target as the SQLite suite.
// @tested tests/integration/fr180-atp-reservations.test.js
// @req FR-309 — booking races need real row locks under Read Committed.
// @tested tests/integration/fr309-bookable-resources.test.js
// @req FR-272 — real-engine PM decision/admission races and audit rollback.
// @tested tests/postgres/project-approval-gateway-races.test.js
// @req FR-268, FR-269, FR-270 — strategy mutation parity on a disposable adapter.
// @tested tests/integration/fr268-business-key-result-mutation.test.js
// @tested tests/integration/fr269-business-kpi-mutation.test.js
// @tested tests/integration/fr270-business-wig-execution.test.js
// @req FR-103, FR-232 — consent and identity/version claims commit atomically
// with memory erasure on both supported database engines.
// @tested tests/integration/crm-customer-consent.test.js
// @req FR-061, FR-062 — TASK-ZAI-015 two-Business visibility matrix on both engines.
// @tested tests/integration/fr061-fr062-two-business-visibility.test.js
// @req FR-084 — declared handoff races and recovery on actual isolated runtime roles.
// @tested tests/postgres/pipeline-handoff-races.test.js
// @req FR-083 — canvas projection parity on the isolated runtime role.
// @tested tests/postgres/pipeline-canvas-adapter.test.js
// @req FR-318 — public API login: column grants and row policies on a disposable cluster.
// @tested tests/postgres/public-api-isolation.test.js
// @req FR-317 — service credential constraints on the real migration file.
// @tested tests/postgres/service-credential-migration.test.js
// @req FR-107 — concurrent Compact/direct bootstrap shares one first-operator fence.
// @tested tests/postgres/operator-bootstrap-races.test.js
export default {
  ...base,
  test: {
    ...base.test,
    // @req FR-173 — owner retry and exact-source child replay on disposable PostgreSQL.
    // @tested tests/integration/knowledge-replay.integration.test.js
    include: transferSelected ? [transferFile] : compactSelected ? compactRequested : ['tests/integration/fr061-fr062-two-business-visibility.test.js','tests/postgres/demo-seed.test.js','tests/integration/managed-blob-recovery-consumers.test.js','tests/integration/managed-blob-recovery-http.test.js','tests/integration/managed-blob-recovery-custody.test.js','tests/postgres/managed-blob-recovery-races.test.js','tests/integration/managed-blob-recovery.test.js','tests/postgres/operator-bootstrap-races.test.js',"tests/postgres/knowledge-line-withdrawal-races.test.js","tests/integration/server-line-jobs.test.js","tests/postgres/work-release-races.test.js","tests/postgres/pipeline-structure-moves.test.js","tests/integration/knowledge-replay.integration.test.js","tests/integration/msp-retention-fence.test.js","tests/postgres/pipeline-canvas-adapter.test.js","tests/integration/line-product-disclosure-policy.test.js","tests/integration/line-customer-product-delivery.test.js","tests/integration/main-dev-test-rag-delivery.test.js","tests/integration/conversation-runtime-work-tool-port.test.js","tests/integration/line-memory-erasure-due-query.test.js","tests/integration/agent-business-factory.test.js","tests/integration/agent-factory-backup.test.js","tests/integration/business-provisioning-template.test.js","tests/integration/business-provisioning-backup.test.js","tests/integration/agent-approval-gateway.test.js","tests/integration/fr180-atp-reservations.test.js","tests/integration/fr309-bookable-resources.test.js","tests/integration/line-stock-disclosure-policy.test.js","tests/integration/line-product-facts.test.js","tests/integration/line-published-price-reader.test.js","tests/integration/fr253-pricing-catalog.test.js","tests/integration/conversation-runtime-product-facts.test.js","tests/integration/conversation-runtime-product-facts-vertical.test.js","tests/integration/line-stock-policy-backup.test.js","tests/integration/crm-customer-consent.test.js","tests/integration/fr268-business-key-result-mutation.test.js","tests/integration/fr269-business-kpi-mutation.test.js","tests/integration/fr270-business-wig-execution.test.js","tests/postgres/phase-b-runtime-role.test.js","tests/postgres/project-approval-gateway-races.test.js","tests/postgres/pipeline-handoff-races.test.js","tests/postgres/smartgift-drop-migration.test.js","tests/postgres/session-multi-instance.postgres.test.js","tests/postgres/signup-rate-limit-multi-instance.postgres.test.js","tests/postgres/customer-code-tenant-scope-migration.test.js","tests/postgres/public-api-isolation.test.js","tests/postgres/service-credential-migration.test.js"],
    // @req FR-252 — actual runtime-role service/recovery qualification.
    // @tested tests/postgres/phase-b-runtime-role.test.js
    globalSetup: ['tests/global-setup-postgres.js'],
    hookTimeout: 120000,
  },
}
