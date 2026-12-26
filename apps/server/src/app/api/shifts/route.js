// @req FR-315 — the schedule of a date range, and drafting a shift.
// @spec ADR-132, SEC-001 — the viewer comes from the request session; the service decides.
// @tested tests/unit/shifts/shifts-routes.test.js
import { handle, queryParams } from '../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { createShift, listShifts } from '@/modules/shifts/application/shift-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listShifts(queryParams(request), { viewer })
  })
}

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return createShift(await request.json(), { viewer })
  })
}
