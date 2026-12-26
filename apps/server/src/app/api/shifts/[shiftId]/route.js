// @req FR-315 — edit or cancel one shift.
// @spec ADR-132, SEC-001 — the viewer comes from the request session; the service decides.
// @tested tests/unit/shifts/shifts-routes.test.js
import { handle } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { cancelShift, updateShift } from '@/modules/shifts/application/shift-service'

export const dynamic = 'force-dynamic'

export async function PATCH(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const { shiftId } = await params
    return updateShift(shiftId, await request.json(), { viewer })
  })
}

export async function DELETE(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const { shiftId } = await params
    return cancelShift(shiftId, await request.json(), { viewer })
  })
}
