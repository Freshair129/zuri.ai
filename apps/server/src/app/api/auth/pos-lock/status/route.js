import { handleLock } from '../_respond'
import { getLockStatus, readPosSession } from '@/modules/identity/pos-lock-service'

// @req FR-301 — the counter's lock state; the staff list only while locked.
// Reading it is not activity and moves no timestamp.
// @spec SDD-115, ADR-127
// @tested tests/integration/pos-screen-lock.test.js

export const dynamic = 'force-dynamic'

export async function GET(request) {
  return handleLock(async () => getLockStatus(await readPosSession(request, { touch: false })))
}
