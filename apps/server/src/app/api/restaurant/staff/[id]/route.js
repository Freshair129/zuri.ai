// @req FR-312 — take a person off a zone, room or table.
// @spec ADR-130 section 7; SEC-001
// @tested tests/integration/fr311-floor-routes.test.js
import { handle } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { removeStaffAssignment } from '@/modules/restaurant/application/staff-service'

export const dynamic = 'force-dynamic'

export async function DELETE(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const { id } = await params
    return removeStaffAssignment(id, { viewer })
  })
}
