// @req FR-316 — an OWNER lists the clock tablets, or enrolls the browser they are
//   on as one. The device token leaves only as this cookie.
// @spec ADR-132; SEC-001
// @tested tests/integration/fr316-clock-pin.test.js, tests/unit/shifts/shifts-routes.test.js
import { NextResponse } from 'next/server'
import { handle, queryParams } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { clockDeviceCookie, enrollClockDevice, listClockDevices } from '@/modules/identity/clock-device-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return listClockDevices(queryParams(request), { viewer })
  })
}

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    const { device, token } = await enrollClockDevice(await request.json(), { viewer })
    const response = NextResponse.json({ device }, { headers: { 'Cache-Control': 'no-store' } })
    const cookie = clockDeviceCookie(token)
    response.cookies.set(cookie.name, cookie.value, cookie.options)
    return response
  })
}
