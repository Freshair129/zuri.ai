// @req FR-173 — resume the durable admission queue when the Node server boots.
// @req FR-109 — fixed-field operational retry diagnostics reach the Server log.
// @req FR-293 — start bounded transfer-payload maintenance for the configured private spool.
// @req FR-142 — boot-time configuration check logs problem codes and variable names once.
// @spec ADR-072
// @tested tests/acceptance/knowledge-admission-native.test.js, tests/unit/knowledge-runtime-instrumentation.test.js, tests/integration/managed-blob-transfer.test.js
export async function registerNodeInstrumentation() {
  // Warn-only configuration check (names only, never values); must not affect boot.
  try {
    const { validateRuntimeConfig, logConfigProblems } = await import('@/lib/config-validation')
    logConfigProblems(validateRuntimeConfig(process.env))
  } catch { /* never block startup */ }
  if (process.env.ZURI_KNOWLEDGE_ENABLED === '1') {
    const { startKnowledgeAdmissionRuntime } = await import('@/modules/knowledge/knowledge-runtime')
    startKnowledgeAdmissionRuntime({
      onError({ code, ingestionId, executionRunId, consecutiveFailures, retryBudgetExhausted, retryInMs }) {
        // Project only known diagnostic fields: no raw exception, content or credential payload.
        console.warn('[knowledge-runtime]', { code, ingestionId, executionRunId, consecutiveFailures, retryBudgetExhausted, retryInMs })
      },
    })
  }
  if (process.env.ZURI_MANAGED_BLOB_TRANSFER_DATA_DIRECTORY) {
    const { startManagedBlobTransferMaintenance } = await import('@/modules/project-manager/application/managed-blob-transfer-maintenance')
    startManagedBlobTransferMaintenance()
  }
}
