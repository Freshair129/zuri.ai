// @req FR-316 — one time punch with the person's PIN, from an enrolled tablet. No
//   Session and no viewer; nothing here creates or changes one.
// @spec ADR-132; SEC-001; SEC-018
// @tested tests/integration/fr316-clock-pin.test.js
import { handleClock } from '../_device'
import { recordClockPunch } from '@/modules/shifts/application/clock-service'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handleClock(request, async (device) => recordClockPunch(device, await request.json()))
}
