// @req FR-310 — register and list queue displays.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { createDisplayDevice, listDisplayDevices } from '@/modules/identity/display-device-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listDisplayDevices(queryParams(request), { viewer })
  })
}

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return createDisplayDevice(await request.json(), { viewer })
  })
}
