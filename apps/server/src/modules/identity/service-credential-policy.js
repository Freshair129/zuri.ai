// @req FR-317 — what a service credential may hold: a closed scope list, at least
// one Business, an expiry no further than a year out, and a short rotation
// overlap. Pure functions; no I/O.
// @spec SEC-001, ADR-133
// @tested tests/integration/fr317-service-credential.test.js

export const SERVICE_CREDENTIAL_SCOPES = Object.freeze([
  'businesses:read',
  'customers:read',
  'customers:write',
  'products:read',
  'stock:read',
  'stock:write',
  'orders:write',
  'events:read',
])

const DAY_MS = 24 * 60 * 60 * 1000
export const SERVICE_CREDENTIAL_MAX_LIFETIME_MS = 365 * DAY_MS
export const ROTATION_OVERLAP_DEFAULT_HOURS = 24
export const ROTATION_OVERLAP_MAX_HOURS = 7 * 24

function invalid(code) {
  return Object.assign(new Error(code), { status: 400 })
}

function uniqueStrings(value) {
  if (!Array.isArray(value) || value.length === 0) return null
  if (!value.every((item) => typeof item === 'string' && item.trim())) return null
  return [...new Set(value)].sort()
}

export function isServiceCredential(row) {
  return typeof row?.scopesJson === 'string'
}

export function parseServiceBinding(row) {
  return { scopes: JSON.parse(row.scopesJson), businessIds: JSON.parse(row.businessIdsJson) }
}

export function parseServiceGrant({ scopes, businessIds, expiresAt, now }) {
  const grantedScopes = uniqueStrings(scopes)
  if (!grantedScopes?.every((scope) => SERVICE_CREDENTIAL_SCOPES.includes(scope))) {
    throw invalid('API_ACCESS_KEY_SCOPE_INVALID')
  }
  const boundBusinesses = uniqueStrings(businessIds)
  if (!boundBusinesses) throw invalid('API_ACCESS_KEY_BUSINESS_INVALID')
  const expiry = expiresAt instanceof Date || typeof expiresAt === 'string' ? new Date(expiresAt) : null
  const lifetime = expiry ? expiry.getTime() - now.getTime() : NaN
  if (!(lifetime > 0 && lifetime <= SERVICE_CREDENTIAL_MAX_LIFETIME_MS)) {
    throw invalid('API_ACCESS_KEY_EXPIRY_INVALID')
  }
  return { scopes: grantedScopes, businessIds: boundBusinesses, expiresAt: expiry }
}

export function parseRotationOverlapMs(hours = ROTATION_OVERLAP_DEFAULT_HOURS) {
  if (!Number.isInteger(hours) || hours < 0 || hours > ROTATION_OVERLAP_MAX_HOURS) {
    throw invalid('API_ACCESS_KEY_OVERLAP_INVALID')
  }
  return hours * 60 * 60 * 1000
}
