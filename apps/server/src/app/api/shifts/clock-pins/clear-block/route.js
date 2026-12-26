// @req FR-316 — an OWNER clears a PIN block.
// @spec ADR-132; SEC-001; SEC-018
// @tested tests/integration/fr316-clock-pin.test.js, tests/unit/shifts/shifts-routes.test.js
import { handle } from '../../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { clearClockPinBlock } from '@/modules/identity/clock-pin-service'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return clearClockPinBlock(await request.json(), { viewer })
  })
}
