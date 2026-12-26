// @req FR-316 — the clock routes take the tablet's device cookie and no Session.
// @spec ADR-132; SEC-001
// @tested tests/integration/fr316-clock-pin.test.js
import { NextResponse } from 'next/server'
import { handle } from '@/app/api/_helpers'
import { authenticateClockDevice, CLOCK_DEVICE_COOKIE } from '@/modules/identity/clock-device-service'
import { readRequestCookie } from '@/modules/identity/session-port'

/** Run `work` for an enrolled tablet; answers are never cached. */
export function handleClock(request, work) {
  return handle(async () => {
    const token = readRequestCookie(request, CLOCK_DEVICE_COOKIE)
    const device = await authenticateClockDevice(token, { headers: request.headers })
    return NextResponse.json(await work(device, token), { headers: { 'Cache-Control': 'no-store' } })
  })
}
