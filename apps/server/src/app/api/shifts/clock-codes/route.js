// @req FR-316 — an OWNER issues a one-time PIN activation code for one person.
// @spec ADR-132; SEC-001; SEC-018
// @tested tests/integration/fr316-clock-pin.test.js, tests/unit/shifts/shifts-routes.test.js
import { NextResponse } from 'next/server'
import { handle } from '../../_helpers'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { issueActivationCode } from '@/modules/identity/clock-pin-service'
import { clockStaff } from '@/modules/shifts/application/clock-staff'

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handle(async () => {
    const viewer = await resolveRequestViewer(request)
    return NextResponse.json(await issueActivationCode(await request.json(), { viewer, staff: clockStaff }), { headers: { 'Cache-Control': 'no-store' } })
  })
}
