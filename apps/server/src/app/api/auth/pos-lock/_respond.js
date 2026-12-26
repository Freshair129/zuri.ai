// @req FR-301 — PIN refusals carry how many attempts are left.
// @spec SDD-115, ADR-127
// @tested tests/integration/pos-screen-lock.test.js
import { NextResponse } from 'next/server'
import { handle } from '@/app/api/_helpers'

export function handleLock(fn) {
  return handle(async () => {
    try {
      return await fn()
    } catch (error) {
      if (!Number.isInteger(error?.attemptsLeft)) throw error
      return NextResponse.json({ error: error.message, attemptsLeft: error.attemptsLeft }, { status: error.status })
    }
  })
}
