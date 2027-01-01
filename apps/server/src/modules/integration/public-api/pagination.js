// @req FR-318 — cursor pagination. The cursor is opaque to the consumer: only this
// file knows that it names the last row returned, so its form can change.
// @spec ADR-133
// @tested tests/integration/fr318-public-api.test.js

import { publicApiError } from './http.js'

export function encodeCursor(after) {
  return Buffer.from(JSON.stringify({ v: 1, after }), 'utf8').toString('base64url')
}

export function decodeCursor(cursor) {
  if (cursor === undefined) return undefined
  let value = null
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'))
  } catch {
    // answered below
  }
  if (value?.v !== 1 || typeof value.after !== 'string' || !value.after) throw publicApiError('INVALID_CURSOR')
  return value.after
}

/** `rows` holds up to `limit + 1` rows ordered by id; the extra one says there is more. */
export function toPage(rows, limit) {
  const data = rows.slice(0, limit)
  return { data, nextCursor: rows.length > limit ? encodeCursor(data.at(-1).id) : null }
}
