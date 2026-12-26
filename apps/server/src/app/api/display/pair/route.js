// @req FR-310 — a display exchanges its one-time code for a device token. No session.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle } from '../../_helpers'
import { pairDisplayDevice } from '@/modules/identity/display-device-service'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handle(async () => Response.json(
    await pairDisplayDevice(await request.json(), { headers: request.headers }),
    { headers: { 'Cache-Control': 'no-store' } },
  ))
}
