// @req FR-314 — the floor plan's draft, its checks and the published versions.
// @spec ADR-131; SEC-001
// @tested tests/integration/fr311-floor-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { checkDraft, getFloorPlan } from '@/modules/restaurant/application/floor-plan-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const params = queryParams(request)
    const plan = await getFloorPlan(params, { viewer })
    return plan.draft ? { ...plan, check: await checkDraft(params, { viewer }) } : plan
  })
}
