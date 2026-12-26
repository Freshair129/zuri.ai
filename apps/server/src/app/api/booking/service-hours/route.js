// @req FR-309 — opening windows of a Branch.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { listServiceHours, replaceServiceHours } from '@/modules/booking/application/resource-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listServiceHours(queryParams(request), { viewer })
  })
}

export async function PUT(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return replaceServiceHours(await request.json(), { viewer })
  })
}
