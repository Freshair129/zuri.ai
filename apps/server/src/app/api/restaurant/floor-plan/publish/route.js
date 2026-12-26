// @req FR-314 — publish the draft: the whole plan swaps in one audited transaction.
// @spec ADR-131; SEC-001
// @tested tests/integration/fr311-floor-routes.test.js
import { handle } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { publishDraft } from '@/modules/restaurant/application/floor-plan-service'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return publishDraft(await request.json(), { viewer })
  })
}
