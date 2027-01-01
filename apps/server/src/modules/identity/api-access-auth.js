import { createHash, randomBytes } from 'node:crypto'
import prisma from '../../lib/db.js'
import { isInstallationOperator, ownsTenant } from './viewer-authority.js'
import { recordAudit } from '../project-manager/application/audit.js'
import {
  isServiceCredential,
  parseServiceBinding,
  parseServiceGrant,
  parseRotationOverlapMs,
  SERVICE_CREDENTIAL_SCOPES,
} from './service-credential-policy.js'

// @req FR-106 — a bearer credential scoped to exactly one Tenant lets an
// enterprise integrator authenticate to the FR-019 Enterprise API
// (dry-run / commit / resolve) without a browser session. This generalizes the
// FR-102 `SotDataPlaneKey` pattern (ADR-047 D3 named exactly this follow-up)
// rather than inventing a second mechanism: high-entropy random secret, stored
// only as a SHA-256 lookup hash — never the raw value, never a scrypt-slowed
// hash (scrypt is for low-entropy human passwords, per `PersonCredential`).
// Unlike FR-102's CLI-only mint, minting here is an authenticated authority
// (installation operator, or a Tenant owner for their own Tenant — FR-074(b)),
// because FR-106 names owners as minters and an owner has no shell on the
// installation host. Mint and revoke are audited; the audit stream never
// carries token material in any form.
// @req FR-317 — the same table also holds scoped service credentials for an
// outside service. The two kinds never cross: a credential with scopes is
// invisible to the Enterprise API resolver, and an unscoped key is invisible to
// the service-credential resolver.
// @spec SEC-006, SEC-001, BR-002, ADR-047, ADR-133
// @tested tests/unit/api-access-auth.test.js, tests/integration/enterprise-api-auth.test.js,
//   tests/integration/fr317-service-credential.test.js

export const API_ACCESS_KEY_PREFIX = 'apik'
const KEY_SECRET_BYTES = 24
// Long enough to identify a key in an admin listing, short enough that it is
// never useful toward reconstructing the secret. Same shape as FR-102.
const KEY_PREFIX_LENGTH = API_ACCESS_KEY_PREFIX.length + 1 + 8

function hashKey(rawKey) {
  return createHash('sha256').update(rawKey, 'utf8').digest('hex')
}

// A service credential is stored under its own hash domain. A release from before
// FR-317 looks keys up by the plain hash and ignores scopes and expiry, so after a
// rollback it must find nothing rather than a Tenant-wide, permanent key.
function hashServiceKey(rawKey) {
  return hashKey(`svc:${rawKey}`)
}

function failure(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

/**
 * May this viewer mint or revoke an Enterprise API key for this Tenant?
 * Installation operator, or an owner in that Tenant (`ownsTenant`, FR-074(b)).
 * Per-Business ownership is deliberately NOT enough: the key's scope is the
 * whole Tenant, so the minting authority must be at least Tenant-wide.
 */
function mayGovernKeys(viewer, tenantId) {
  return isInstallationOperator(viewer) || ownsTenant(viewer, tenantId)
}

/**
 * Mint a new Enterprise API access key. The raw secret is returned exactly
 * once, in this call's result — it is never persisted, never logged, never
 * audited, and cannot be recovered afterward, only reissued.
 *
 * `viewer` is REQUIRED: minting is an authenticated authority (operator or
 * Tenant owner), unlike FR-102's operator-at-the-machine CLI. The CLI form
 * (`scripts/mint-api-access-key.mjs`) passes the operator capability the
 * person at the machine already holds (the ADR-016 local premise).
 */
function newSecret(hash) {
  const rawKey = `${API_ACCESS_KEY_PREFIX}_${randomBytes(KEY_SECRET_BYTES).toString('base64url')}`
  return { rawKey, keyHash: hash(rawKey), keyPrefix: rawKey.slice(0, KEY_PREFIX_LENGTH) }
}

/** What a caller is told about a service credential; empty for an Enterprise key. */
function grantView(row) {
  if (!isServiceCredential(row)) return {}
  return { ...parseServiceBinding(row), expiresAt: row.expiresAt?.toISOString() ?? null }
}

export async function mintApiAccessKey({ label, tenantId, viewer, scopes, businessIds, expiresAt, db = prisma, now = new Date() } = {}) {
  if (typeof label !== 'string' || !label.trim()) throw failure(400, 'API_ACCESS_KEY_LABEL_REQUIRED')
  if (typeof tenantId !== 'string' || !tenantId.trim()) throw failure(400, 'API_ACCESS_KEY_TENANT_REQUIRED')
  // Authority before existence: an unauthorized caller learns nothing about
  // which Tenant ids exist (SEC-001).
  if (!mayGovernKeys(viewer, tenantId)) {
    throw failure(403, 'Minting an Enterprise API key requires the installation operator or owner authority over this Tenant')
  }
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { id: true } })
  if (!tenant) throw failure(404, 'TENANT_NOT_FOUND')

  // FR-317: naming any part of a grant asks for a service credential, which
  // then needs all of it. A partial request never becomes a Tenant-wide key.
  const grant = [scopes, businessIds, expiresAt].some((value) => value !== undefined)
    ? parseServiceGrant({ scopes, businessIds, expiresAt, now })
    : null
  if (grant) {
    const known = await db.business.count({ where: { id: { in: grant.businessIds }, tenantId } })
    if (known !== grant.businessIds.length) throw failure(400, 'API_ACCESS_KEY_BUSINESS_INVALID')
  }

  const { rawKey, keyHash, keyPrefix } = newSecret(grant ? hashServiceKey : hashKey)
  const row = await db.apiAccessKey.create({
    data: {
      label: label.trim(),
      tenantId,
      keyHash,
      keyPrefix,
      createdById: viewer?.principal?.id ?? null,
      ...(grant && {
        scopesJson: JSON.stringify(grant.scopes),
        businessIdsJson: JSON.stringify(grant.businessIds),
        expiresAt: grant.expiresAt,
      }),
    },
  })
  await recordAudit(db, {
    entityType: 'API_ACCESS_KEY',
    entityId: row.id,
    action: 'API_ACCESS_KEY_MINTED',
    // No token material here in any form — not even the display prefix. The
    // audit stream answers "who minted a key for which Tenant, when", never
    // anything about the secret.
    payload: { tenantId: row.tenantId, label: row.label, ...grantView(row) },
    actorId: viewer?.principal?.id ?? null,
    tenantId: row.tenantId,
  })

  return { id: row.id, key: rawKey, label: row.label, tenantId: row.tenantId, ...grantView(row) }
}

/**
 * Replace a service credential (FR-317). The successor keeps the scopes and
 * Businesses; the old secret stays valid for a short overlap so the consumer can
 * switch without an outage, and never past its own expiry. One successor per
 * credential. An Enterprise key has no grant to carry and is not rotatable here.
 */
export async function rotateServiceCredential(id, { viewer, overlapHours, expiresAt, db = prisma, now = new Date() } = {}) {
  if (typeof id !== 'string' || !id.trim()) throw failure(404, 'API_ACCESS_KEY_NOT_FOUND')
  const row = await db.apiAccessKey.findUnique({ where: { id } })
  if (!row || !mayGovernKeys(viewer, row.tenantId)) throw failure(404, 'API_ACCESS_KEY_NOT_FOUND')
  const overlapMs = parseRotationOverlapMs(overlapHours)
  if (!isServiceCredential(row) || row.status !== 'ACTIVE' || row.replacedById || !(row.expiresAt > now)) {
    throw failure(409, 'API_ACCESS_KEY_NOT_ROTATABLE')
  }
  const grant = parseServiceGrant({ ...parseServiceBinding(row), expiresAt: expiresAt ?? row.expiresAt, now })

  const { rawKey, keyHash, keyPrefix } = newSecret(hashServiceKey)
  const successor = await db.$transaction(async (tx) => {
    const created = await tx.apiAccessKey.create({
      data: {
        label: row.label,
        tenantId: row.tenantId,
        keyHash,
        keyPrefix,
        createdById: viewer?.principal?.id ?? null,
        scopesJson: row.scopesJson,
        businessIdsJson: row.businessIdsJson,
        expiresAt: grant.expiresAt,
      },
    })
    const overlapEnd = new Date(Math.min(row.expiresAt.getTime(), now.getTime() + overlapMs))
    const claimed = await tx.apiAccessKey.updateMany({
      where: { id: row.id, status: 'ACTIVE', replacedById: null },
      data: { replacedById: created.id, expiresAt: overlapEnd },
    })
    if (claimed.count !== 1) throw failure(409, 'API_ACCESS_KEY_NOT_ROTATABLE')
    await recordAudit(tx, {
      entityType: 'API_ACCESS_KEY',
      entityId: row.id,
      action: 'API_ACCESS_KEY_ROTATED',
      payload: { tenantId: row.tenantId, successorId: created.id, successor: grantView(created), previousEndsAt: overlapEnd.toISOString() },
      actorId: viewer?.principal?.id ?? null,
      tenantId: row.tenantId,
    })
    return created
  })

  return { id: successor.id, key: rawKey, label: successor.label, tenantId: successor.tenantId, ...grantView(successor) }
}

/**
 * The Tenants this viewer may mint or revoke keys for, and the keys that
 * already exist in them.
 *
 * Every field here is metadata about a credential — id, label, display prefix,
 * status, timestamps. `keyHash` is never selected, and there is no field from
 * which the secret could be reconstructed: `keyPrefix` is the first 8 characters
 * of a 24-byte random secret, which is what makes a key identifiable in this
 * listing without being useful toward guessing it (the same trade FR-102 made).
 * The raw key exists exactly once, in the mint response, and is unrecoverable
 * afterward — a list endpoint that could return it would silently undo that.
 *
 * Without this, `revokeApiAccessKey` was unreachable from anywhere but a saved
 * id: minting returned an id that nothing displayed again, so a key could be
 * created and never withdrawn (D2-domain-identity-22). Scoped by exactly the
 * authority that mints and revokes, so a key visible here is one this viewer
 * can act on — no row is listed that its revoke button would 404 on.
 */
export async function listApiAccessKeys({ viewer, db = prisma } = {}) {
  const operator = isInstallationOperator(viewer)
  const ownedTenantIds = Array.isArray(viewer?.ownedTenantIds) ? viewer.ownedTenantIds.filter(Boolean) : []
  // Fails closed: a viewer with neither the operator capability nor a
  // tenant-wide OWNER Membership sees an empty panel rather than falling
  // through to an unscoped query.
  if (!operator && ownedTenantIds.length === 0) return { tenants: [], keys: [] }

  const tenants = await db.tenant.findMany({
    where: operator ? {} : { id: { in: ownedTenantIds } },
    orderBy: { code: 'asc' },
    select: { id: true, code: true, name: true },
  })
  const tenantIds = tenants.map((tenant) => tenant.id)
  if (tenantIds.length === 0) return { tenants: [], keys: [] }

  const rows = await db.apiAccessKey.findMany({
    where: { tenantId: { in: tenantIds } },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, label: true, tenantId: true, keyPrefix: true,
      status: true, createdAt: true, revokedAt: true, lastUsedAt: true,
      scopesJson: true, businessIdsJson: true, expiresAt: true, replacedById: true,
    },
  })
  const keys = rows.map(({ scopesJson, businessIdsJson, ...row }) => ({
    ...row,
    ...(isServiceCredential({ scopesJson }) ? parseServiceBinding({ scopesJson, businessIdsJson }) : {}),
  }))
  return { tenants, keys }
}

/**
 * Revoke a key. Takes effect on the next request — no grace period (the
 * ADR-047 D4 reasoning holds identically here: no user is attached to a
 * service credential to notice a compromise). Same authority as minting,
 * checked against the key's own Tenant. An unknown id and a key the viewer
 * has no authority over answer identically (404), so the revoke surface is
 * not an enumeration oracle over key ids.
 */
export async function revokeApiAccessKey(id, { reason = 'REVOKED', viewer, db = prisma } = {}) {
  if (typeof id !== 'string' || !id.trim()) throw failure(404, 'API_ACCESS_KEY_NOT_FOUND')
  const row = await db.apiAccessKey.findUnique({
    where: { id },
    select: { id: true, tenantId: true, label: true, status: true },
  })
  if (!row || !mayGovernKeys(viewer, row.tenantId)) throw failure(404, 'API_ACCESS_KEY_NOT_FOUND')

  const result = await db.apiAccessKey.updateMany({
    where: { id: row.id, status: 'ACTIVE' },
    data: { status: 'REVOKED', revokedAt: new Date(), revokeReason: reason },
  })
  const revoked = result.count > 0
  if (revoked) {
    await recordAudit(db, {
      entityType: 'API_ACCESS_KEY',
      entityId: row.id,
      action: 'API_ACCESS_KEY_REVOKED',
      payload: { tenantId: row.tenantId, label: row.label, reason },
      actorId: viewer?.principal?.id ?? null,
      tenantId: row.tenantId,
    })
  }
  return { id: row.id, revoked }
}

function bearerToken(request) {
  const header = typeof request?.headers?.get === 'function'
    ? request.headers.get('authorization')
    : request?.headers?.authorization
  if (typeof header !== 'string') return null
  const match = header.match(/^Bearer\s+(\S+)$/i)
  return match ? match[1] : null
}

/**
 * Resolve a request's Enterprise API viewer from its `Authorization: Bearer`
 * header. Returns `null` — never throws — whenever the header names a
 * different identity than this one: absent, not an `apik_`-prefixed token, or
 * a token that does not match an active key. Deliberately the exact
 * fall-through shape `resolveSotDataPlaneViewer` established (ADR-047 D3):
 * every `null` is the caller's cue to try `resolveRequestViewer` (session
 * auth) next, so an invalid, revoked or missing key all end at the identical
 * generic refusal that a request with no credential gets — the endpoint is
 * not an enumeration oracle over keys (FR-106).
 */
export async function resolveApiAccessViewer(request, { db = prisma } = {}) {
  const token = bearerToken(request)
  if (!token || !token.startsWith(`${API_ACCESS_KEY_PREFIX}_`)) return null

  const row = await findActiveKey(hashKey(token), db)
  if (!row || isServiceCredential(row)) return null

  await markUsed(row.id, db)
  return { isApiAccess: true, tenantId: row.tenantId, serviceAccountId: row.id }
}

async function findActiveKey(keyHash, db, now = new Date()) {
  const row = await db.apiAccessKey.findUnique({ where: { keyHash } })
  if (!row || row.status !== 'ACTIVE') return null
  if (row.expiresAt && row.expiresAt <= now) return null
  return row
}

async function markUsed(id, db) {
  await db.apiAccessKey.updateMany({ where: { id, status: 'ACTIVE' }, data: { lastUsedAt: new Date() } })
}

/**
 * Resolve a FR-317 service credential for one named scope. A route must name the
 * scope it needs; there is no "any scope" form. No usable credential answers
 * `null`; a usable one without the scope is refused with 403. The viewer carries
 * no `isApiAccess` and no Business visibility, so no existing predicate grants it
 * anything.
 */
export async function resolveServiceCredential(request, { scope, db = prisma, now = new Date() } = {}) {
  if (!SERVICE_CREDENTIAL_SCOPES.includes(scope)) throw new Error('SERVICE_SCOPE_REQUIRED')
  const token = bearerToken(request)
  if (!token || !token.startsWith(`${API_ACCESS_KEY_PREFIX}_`)) return null

  const row = await findActiveKey(hashServiceKey(token), db, now)
  if (!row || !isServiceCredential(row)) return null
  // A suspended or archived Tenant gets nothing, as on the session paths.
  const tenant = await db.tenant.findUnique({ where: { id: row.tenantId }, select: { status: true } })
  if (tenant?.status !== 'ACTIVE') return null
  const binding = parseServiceBinding(row)
  if (!binding.scopes.includes(scope)) throw failure(403, 'API_ACCESS_KEY_SCOPE_DENIED')

  await markUsed(row.id, db)
  return { isServiceCredential: true, tenantId: row.tenantId, ...binding, serviceAccountId: row.id }
}
