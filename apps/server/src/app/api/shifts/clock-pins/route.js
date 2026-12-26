// @req FR-316 — the OWNER's list of who can clock, who is blocked and who needs a
//   new code.
// @spec ADR-132; SEC-001
// @tested tests/integration/fr316-clock-pin.test.js, tests/unit/shifts/shifts-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { listClockPinPeople } from '@/modules/identity/clock-pin-service'
import { clockStaff } from '@/modules/shifts/application/clock-staff'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listClockPinPeople(queryParams(request).businessId, { viewer, staff: clockStaff })
  })
}
