import { queryParams } from '@/app/api/_helpers'
import { handleLock } from '../_respond'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { getLockSetting, saveLockSetting } from '@/modules/identity/pos-lock-service'

// @req FR-301 — the OWNER's screen-lock setting of one Business. Password or
// passkey Session only.
// @spec SDD-115, ADR-127; BR-001; SEC-001
// @tested tests/integration/pos-screen-lock.test.js

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handleLock(async () => {
    const viewer = await resolveRequestViewer(request)
    return getLockSetting(queryParams(request)?.businessId, { viewer })
  })
}

export async function PUT(request) {
  return handleLock(async () => {
    const viewer = await resolveRequestViewer(request)
    return saveLockSetting(await request.json().catch(() => ({})), { viewer })
  })
}
