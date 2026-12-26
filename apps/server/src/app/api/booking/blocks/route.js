// @req FR-309 — blocks still in force.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { listResourceBlocks } from '@/modules/booking/application/resource-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listResourceBlocks(queryParams(request), { viewer })
  })
}
