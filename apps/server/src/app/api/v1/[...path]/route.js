// @req FR-318 — an unknown path under /api/v1 answers in the public error
// envelope. It reads and writes nothing, so it resolves no caller.
// @spec ADR-133
// @tested tests/integration/fr318-public-api.test.js

import { publicApiRefusal } from '@/modules/integration/public-api/http'

export const dynamic = 'force-dynamic'

const notFound = () => publicApiRefusal('NOT_FOUND')

export const GET = notFound
export const POST = notFound
export const PUT = notFound
export const PATCH = notFound
export const DELETE = notFound
export const OPTIONS = notFound
