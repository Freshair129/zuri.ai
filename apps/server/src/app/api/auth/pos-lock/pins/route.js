import { queryParams } from '@/app/api/_helpers'
import { handleLock } from '../_respond'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { listOwnPins, listStaffPins, setStaffPin } from '@/modules/identity/pos-lock-service'
import { clockStaff } from '@/modules/shifts/application/clock-staff'

// @req FR-301 — staff screen-lock PINs: an OWNER's table for one Business, or
// the signed-in person's own. Password or passkey Session only.
// @spec SDD-115, ADR-127; BR-001; SEC-001; SEC-018
// @tested tests/integration/pos-screen-lock.test.js

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handleLock(async () => {
    const viewer = await resolveRequestViewer(request)
    const businessId = queryParams(request)?.businessId
    return businessId ? listStaffPins(businessId, { viewer }) : listOwnPins({ viewer })
  })
}

export async function PUT(request) {
  return handleLock(async () => {
    const viewer = await resolveRequestViewer(request)
    return setStaffPin(await request.json().catch(() => ({})), { viewer, staff: clockStaff })
  })
}
