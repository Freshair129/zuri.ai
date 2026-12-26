// @req FR-316 — a person with no login uses a one-time code to choose their PIN
//   on an enrolled tablet. No Session and no viewer: the device cookie and the
//   code are the whole authority.
// @spec ADR-132; SEC-001; SEC-018
// @tested tests/integration/fr316-clock-pin.test.js
import { handleClock } from '../_device'
import { activateClockPin } from '@/modules/identity/clock-pin-service'
import { clockStaff } from '@/modules/shifts/application/clock-staff'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handleClock(request, async (device) => activateClockPin(device, await request.json(), { staff: clockStaff }))
}
