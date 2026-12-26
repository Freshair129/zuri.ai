// @req FR-313, FR-314 — start (or copy a version into), save and discard the draft.
// @spec ADR-131; SEC-001
// @tested tests/integration/fr311-floor-routes.test.js
import { handle } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { createDraft, discardDraft, saveDraft } from '@/modules/restaurant/application/floor-plan-service'

export const dynamic = 'force-dynamic'

const run = (service) => (request) => handle(async () => {
  const viewer = await resolveRequestViewer(request)
  return service(await request.json(), { viewer })
})

export const POST = run(createDraft)
export const PUT = run(saveDraft)
export const DELETE = run(discardDraft)
