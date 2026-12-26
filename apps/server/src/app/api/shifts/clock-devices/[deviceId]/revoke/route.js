// @req FR-316 — an OWNER revokes a clock tablet.
// @spec ADR-132; SEC-001
// @tested tests/integration/fr316-clock-pin.test.js, tests/unit/shifts/shifts-routes.test.js
import { handle } from '../../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { revokeClockDevice } from '@/modules/identity/clock-device-service'

export const dynamic = 'force-dynamic'

export async function POST(request, { params }) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return revokeClockDevice((await params).deviceId, await request.json(), { viewer })
  })
}
