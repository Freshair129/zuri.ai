import { handleLock } from '../_respond'
import { readPosSession, recordCounterActivity } from '@/modules/identity/pos-lock-service'

// @req FR-301 — real input at the counter; cannot revive a locked Session.
// @spec SDD-115, ADR-127
// @tested tests/integration/pos-screen-lock.test.js

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handleLock(async () => recordCounterActivity(await readPosSession(request)))
}
