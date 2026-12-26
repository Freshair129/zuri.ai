import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import prisma from '@/lib/db'
import { isInstallationOperator } from './viewer-authority'
import { ownerMayResetPerson } from './tenant-relationship'
import { STEP_UP_WINDOW_SECONDS } from './session-assurance'
import { recordAudit } from '@/modules/project-manager/application/audit'
import { dropPinsOfResetAccount } from './counter-authority'

// @req FR-046, FR-095 — credential login verifies PersonCredential and issues a signed,
// persisted, revocable session.
// @req FR-120 — the same session-minting path serves self-serve signup, which
// calls `authenticateUser` rather than issuing a second kind of session, and
// whose lowercased email this lookup must therefore also match.
// @req FR-104 — owner-assisted password reset: mint is authenticated authority, the
// raw token appears exactly once (in the mint response, for out-of-band handover),
// storage is hash-bound, and consumption revokes every active session.
// @spec ADR-017, ADR-045 D2, ADR-124 D5, SDD-024, SDD-052, SEC-008, SEC-018
// @tested tests/unit/auth-service.test.js, tests/unit/iam-session.test.js, tests/unit/fr046-auth-route.test.js,
//   tests/unit/session-idle-timeout.test.js, tests/integration/session-idle-multi-instance.test.js
// @tested tests/unit/password-reset-service.test.js, tests/integration/password-reset-flow.test.js,
//   tests/integration/passkey-lifecycle.test.js, tests/integration/tenant-relationship-boundary.test.js
// @spec SEC-014

export const AUTH_SESSION_COOKIE = 'zuri_session'
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60
export const SESSION_IDLE_TIMEOUT_SECONDS = 12 * 60 * 60
export const SESSION_IDLE_TIMEOUT_REMEMBER_SECONDS = 72 * 60 * 60
export const SESSION_LAST_SEEN_THROTTLE_SECONDS = 60

const SESSION_PREFIX = 'zuri_sess'
const PASSWORD_HASH_PREFIX = 'scrypt'
export const PASSWORD_MIN_LENGTH = 8
const PASSWORD_KEY_LENGTH = 64
const PASSWORD_SALT_BYTES = 16
const MIN_SESSION_SECRET_LENGTH = 32

export function hashSessionToken(token) {
  if (typeof token !== 'string' || !token) throw new Error('SESSION_TOKEN_REQUIRED')
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function requireSessionSecret(env = process.env) {
  const secret = env.ZURI_SESSION_SECRET
  if (typeof secret !== 'string' || secret.length < MIN_SESSION_SECRET_LENGTH) {
    throw new Error('SESSION_SECRET_REQUIRED')
  }
  return secret
}

/**
 * The cheap half of password acceptance: shape and length only, no key
 * derivation. Callers that must refuse a bad password before spending scrypt on
 * it (the public reset consumer) call this first; `hashPassword` repeats it so
 * no caller can reach the derivation with an unacceptable password.
 */
export function assertPasswordAcceptable(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) throw new Error('PASSWORD_INVALID')
}

export function hashPassword(password, salt = randomBytes(PASSWORD_SALT_BYTES).toString('hex')) {
  assertPasswordAcceptable(password)
  const derivedKey = scryptSync(password, salt, PASSWORD_KEY_LENGTH).toString('hex')
  return `${PASSWORD_HASH_PREFIX}$${salt}$${derivedKey}`
}

export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false
  const match = storedHash.match(/^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/i)
  if (!match) return false

  try {
    const expected = Buffer.from(match[2], 'hex')
    const actual = scryptSync(password, match[1], PASSWORD_KEY_LENGTH)
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

function encodePayload(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
}

function decodePayload(value) {
  try {
    const payload = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
    if (!payload || typeof payload !== 'object') return null
    return payload
  } catch {
    return null
  }
}

function sign(value, secret) {
  return createHmac('sha256', secret).update(value).digest('base64url')
}

// `expiresAtSeconds` can only shorten the seven-day ceiling: a PIN unlock keeps
// the expiry of the sign-in it replaces (FR-301).
export function generateSessionToken(principalId, { secret, now = Date.now(), sessionId = null, remember = false, expiresAtSeconds = null } = {}) {
  if (typeof principalId !== 'string' || !principalId.trim()) throw new Error('SESSION_PRINCIPAL_REQUIRED')
  const sessionSecret = secret ?? requireSessionSecret()
  const issuedAt = Math.floor(now / 1000)
  const payload = encodePayload({
    sub: principalId,
    iat: issuedAt,
    exp: Math.min(issuedAt + SESSION_MAX_AGE_SECONDS, expiresAtSeconds ?? Number.MAX_SAFE_INTEGER),
    ...(remember === true ? { rem: 1 } : {}),
    ...(typeof sessionId === 'string' && sessionId.trim() ? { sid: sessionId.trim() } : {}),
  })
  return `${SESSION_PREFIX}.${payload}.${sign(payload, sessionSecret)}`
}

export function verifySessionToken(token, { secret, now = Date.now() } = {}) {
  if (typeof token !== 'string') return null
  const [prefix, encodedPayload, signature] = token.split('.')
  if (prefix !== SESSION_PREFIX || !encodedPayload || !signature) return null

  const sessionSecret = secret ?? requireSessionSecret()
  const expectedSignature = sign(encodedPayload, sessionSecret)
  const expectedBuffer = Buffer.from(expectedSignature)
  const actualBuffer = Buffer.from(signature)
  if (expectedBuffer.length !== actualBuffer.length || !timingSafeEqual(expectedBuffer, actualBuffer)) return null

  const payload = decodePayload(encodedPayload)
  const nowSeconds = Math.floor(now / 1000)
  if (
    typeof payload?.sub !== 'string' || !payload.sub.trim() ||
    !Number.isInteger(payload.iat) || !Number.isInteger(payload.exp) ||
    payload.exp <= nowSeconds || payload.exp <= payload.iat ||
    payload.exp - payload.iat > SESSION_MAX_AGE_SECONDS ||
    payload.iat > nowSeconds + 60
  ) return null

  return {
    principalId: payload.sub,
    sessionId: typeof payload.sid === 'string' && payload.sid.trim() ? payload.sid : null,
    remember: payload.rem === 1,
    issuedAt: payload.iat,
    expiresAt: payload.exp,
  }
}

export async function persistSession({ token, sessionId, personId, db = prisma, env = process.env, secret, now = Date.now(), assurance = 'PASSWORD', assuranceLevel, counter = null } = {}) {
  if (typeof db.session?.create !== 'function') {
    if (env.NODE_ENV === 'production') throw new Error('SESSION_STORE_UNAVAILABLE')
    return null
  }
  const sessionSecret = secret ?? requireSessionSecret(env)
  const verified = verifySessionToken(token, { secret: sessionSecret, now })
  if (!verified || verified.sessionId !== sessionId || verified.principalId !== personId) {
    throw new Error('SESSION_PERSISTENCE_INVALID')
  }

  const computedAssuranceLevel = assuranceLevel ?? (assurance === 'WEBAUTHN' ? 'AAL2' : 'AAL1')

  // @req FR-301 — a password or passkey sign-in clears that person's PIN block.
  if (assurance !== 'PIN') await db.staffPosPin?.updateMany({ where: { personId }, data: { failedAttempts: 0 } })

  return db.session.create({
    data: {
      id: sessionId,
      personId,
      tokenHash: hashSessionToken(token),
      status: 'ACTIVE',
      assurance,
      assuranceLevel: computedAssuranceLevel,
      ...(assurance === 'WEBAUTHN'
        ? { elevatedUntil: new Date(new Date(now).getTime() + STEP_UP_WINDOW_SECONDS * 1000) }
        : {}),
      createdAt: new Date(now),
      lastSeenAt: new Date(now),
      expiresAt: new Date(verified.expiresAt * 1000),
      ...(counter ?? {}),
    },
  })
}

export async function revokeSessionToken(token, {
  db = prisma,
  env = process.env,
  now = Date.now(),
  reason = 'LOGOUT',
} = {}) {
  if (typeof db.session?.updateMany !== 'function') {
    if (env.NODE_ENV === 'production') throw new Error('SESSION_STORE_UNAVAILABLE')
    return false
  }
  const session = verifySessionToken(token, { secret: requireSessionSecret(env), now })
  if (!session?.sessionId) return false

  const result = await db.session.updateMany({
    where: {
      id: session.sessionId,
      personId: session.principalId,
      tokenHash: hashSessionToken(token),
      status: 'ACTIVE',
    },
    data: {
      status: 'REVOKED',
      revokedAt: new Date(now),
      revokeReason: reason,
      version: { increment: 1 },
    },
  })
  return result.count > 0
}

export async function revokeAllSessions(personId, { db = prisma, env = process.env, now = Date.now(), reason = 'LOGOUT_ALL' } = {}) {
  if (typeof db.session?.updateMany !== 'function') {
    if (env.NODE_ENV === 'production') throw new Error('SESSION_STORE_UNAVAILABLE')
    return 0
  }
  if (typeof personId !== 'string' || !personId.trim()) throw new Error('SESSION_PRINCIPAL_REQUIRED')

  const revoke = async (tx) => {
    const result = await tx.session.updateMany({
      // @req FR-301 — PIN sessions unlocked from this person's counter go too.
      where: { status: 'ACTIVE', OR: [{ personId }, { counterAnchorPersonId: personId }] },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(now),
        revokeReason: reason,
        version: { increment: 1 },
      },
    })

    if (reason === 'LOGOUT_ALL' && result.count > 0) {
      await recordAudit(tx, {
        entityType: 'SESSION',
        entityId: personId,
        action: 'SESSIONS_REVOKED_LOGOUT_ALL',
        actorId: personId,
        payload: { reason: 'LOGOUT_ALL', revokedCount: result.count },
      })
    }
    return result.count
  }

  if (reason === 'LOGOUT_ALL') {
    if (typeof db.$transaction === 'function') {
      // Keep the audit in the revoke transaction: audit failure rolls back the revoke and the route returns 503.
      return db.$transaction(revoke)
    }
    if (env.NODE_ENV === 'production') throw new Error('SESSION_STORE_UNAVAILABLE')
  }

  return revoke(db)
}

/**
 * Verify a submitted identifier and password without exposing whether the
 * identifier or the password was the part that failed.
 */
export async function authenticateUser({ username, password, remember = false, db = prisma, env = process.env } = {}) {
  const identifier = typeof username === 'string' ? username.trim() : ''
  if (!identifier || typeof password !== 'string' || !password) {
    return { success: false, error: 'INVALID_CREDENTIALS' }
  }

  // FR-120 stores a self-serve signup's email trimmed and lowercased, so this
  // lookup has to accept the casing the person actually types or signup would
  // create accounts their owners cannot sign into. Additive on purpose: both
  // exact-match arms are untouched, so every identifier that resolved before
  // still resolves — including a `code`, which is uppercase and would resolve
  // to nothing if the identifier were simply lowercased before the query.
  const lowered = identifier.toLowerCase()
  const person = await db.person.findFirst({
    where: {
      OR: [
        { email: identifier },
        ...(lowered === identifier ? [] : [{ email: lowered }]),
        { code: identifier },
      ],
    },
    include: { credential: true },
  })
  // @req FR-191 — a disabled account is refused with the same generic error as
  // a wrong password (SEC-026, ADR-077 D6). Distinguishing them would turn the
  // login form into an oracle for which accounts exist and which have been
  // closed, which is the shape SEC-001 refuses everywhere else.
  //
  // Checked alongside the credential rather than before it, so the response
  // time does not separate the two cases either.
  if (!person?.credential || person.accessDisabledAt || !verifyPassword(password, person.credential.passwordHash)) {
    return { success: false, error: 'INVALID_CREDENTIALS' }
  }

  const sessionId = randomUUID()
  const token = generateSessionToken(person.id, { secret: requireSessionSecret(env), sessionId, remember })
  await persistSession({
    token,
    sessionId,
    personId: person.id,
    db,
    env,
    secret: requireSessionSecret(env),
    now: Date.now(),
  })

  return {
    success: true,
    token,
    sessionId,
    user: { id: person.id, code: person.code, displayName: person.displayName },
  }
}

// --- FR-104 — owner-assisted password reset ---------------------------------
//
// WHY THERE IS NO PUBLIC FORGOT-PASSWORD ROUTE
// --------------------------------------------
// This repository has no mail transport, so a public "forgot password" endpoint
// has exactly two possible shapes: one that returns the reset token to the
// unauthenticated caller — an account-takeover primitive, which is what the
// abandoned FR-082 draft on codex/postgres-primary-runtime shipped
// (`resetToken: token // Returned for API response`) and the reason it was not
// revived as-is — or one that returns nothing and therefore resets nothing.
// Neither is a password reset. What this product actually has is a staffed
// installation: a Business owner who already administers their members'
// Memberships (FR-038) hands the reset link over the counter or over LINE. So
// minting is an authenticated, audited authority action, and only the consume
// leg is public.

export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000

/** Reset tokens are stored hash-bound (SEC-014's invite-token discipline): the
 * `PasswordResetToken.token` column holds this digest, never the raw secret. */
export function hashPasswordResetToken(token) {
  if (typeof token !== 'string' || !token) throw new Error('RESET_TOKEN_REQUIRED')
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

function failure(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

/**
 * Mint a single-use, expiring reset token for one Person.
 *
 * Authority: the installation operator, or an owner of a Business where the
 * target holds an ACTIVE Membership — and, for that owner, only when the
 * target's whole standing lies inside the scope the owner governs
 * (`ownerMayResetPerson`): no platform grant, nothing in another Tenant, and
 * no ownership the caller does not share. A reset hands over the account, so
 * governing one of its Memberships is not authority over the rest of it.
 * `viewer.role === 'OWNER'` alone is never enough — it is the global label
 * (resolve-viewer.js), and an OWNER-of-somewhere-else must not reset the
 * password of a person they have no authority over.
 *
 * Every owner refusal is the same 403 with the same message, whichever
 * condition failed, so it discloses nothing about where else the target stands.
 *
 * The raw token is returned exactly once, to this authenticated caller, for
 * out-of-band handover. It is not persisted, logged, or ever shown again.
 */
export async function mintPasswordReset({ targetPersonId, viewer, db = prisma, now = Date.now() } = {}) {
  if (typeof targetPersonId !== 'string' || !targetPersonId.trim()) throw failure(400, 'TARGET_PERSON_REQUIRED')

  const target = await db.person.findUnique({
    where: { id: targetPersonId },
    select: { id: true, code: true, displayName: true },
  })
  if (!target) throw failure(404, 'PERSON_NOT_FOUND')

  if (!isInstallationOperator(viewer) && !(await ownerMayResetPerson(viewer, target.id, { db, now }))) {
    throw failure(403, 'Minting a password reset requires owner authority over a Business this person belongs to')
  }

  const raw = randomBytes(32).toString('hex')
  const expiresAt = new Date(now + PASSWORD_RESET_TTL_MS)

  await db.passwordResetToken.create({
    data: { personId: target.id, token: hashPasswordResetToken(raw), expiresAt },
  })
  await recordAudit(db, {
    entityType: 'PERSON',
    entityId: target.id,
    action: 'PASSWORD_RESET_MINTED',
    actorId: viewer?.principal?.id ?? null,
    // No token material here in any form — the audit stream answers "who minted
    // a reset for whom, when", never "what was the secret".
    payload: { targetPersonCode: target.code, expiresAt: expiresAt.toISOString() },
  })

  return { resetToken: raw, personId: target.id, personCode: target.code, expiresAt: expiresAt.toISOString() }
}

/**
 * Consume a reset token: set the new credential, burn the token, revoke every
 * active session. One generic INVALID_OR_EXPIRED_TOKEN for unknown, used and
 * expired alike — distinguishing them tells an attacker which guesses landed.
 */
export async function resetPassword({ token, newPassword, db = prisma, now = Date.now() } = {}) {
  if (typeof token !== 'string' || !token || typeof newPassword !== 'string' || !newPassword) {
    return { success: false, error: 'TOKEN_AND_PASSWORD_REQUIRED' }
  }

  // Cheap checks first, scrypt last. This route is public, so an unknown token
  // must cost one indexed lookup and a SHA-256, never a key derivation.
  //
  // Order is deliberate: password shape is judged BEFORE the token lookup, and
  // independently of it. PASSWORD_INVALID therefore says nothing about the
  // token (a weak password gets it whether the token is real or not). Checking
  // the token first would make PASSWORD_INVALID mean "your token was valid".
  try {
    assertPasswordAcceptable(newPassword)
  } catch {
    return { success: false, error: 'PASSWORD_INVALID' }
  }

  const nowDate = new Date(now)
  const record = await db.passwordResetToken.findUnique({
    where: { token: hashPasswordResetToken(token) },
    select: { id: true, personId: true, usedAt: true, expiresAt: true },
  })
  if (!record || record.usedAt || record.expiresAt <= nowDate) {
    return { success: false, error: 'INVALID_OR_EXPIRED_TOKEN' }
  }

  // Derived only for a live token, and before the claim so the window between
  // burning the token and committing the credential stays as short as before.
  const passwordHash = hashPassword(newPassword)

  // The conditional UPDATE is the atomic single-use claim. Keep it outside the
  // interactive transaction so waiting contenders do not hold transaction
  // connections while they queue on the write lock. A process crash between
  // this claim and the credential commit burns the token; the operator re-mints.
  const claim = await db.passwordResetToken.updateMany({
    where: { id: record.id, usedAt: null, expiresAt: { gt: nowDate } },
    data: { usedAt: nowDate },
  })
  if (claim.count !== 1) return { success: false, error: 'INVALID_OR_EXPIRED_TOKEN' }

  try {
    await db.$transaction(async (tx) => {
      await tx.personCredential.upsert({
        where: { personId: record.personId },
        update: { passwordHash },
        create: { personId: record.personId, passwordHash },
      })
      // @req FR-301 — no PIN this account holds or set outlives the password.
      await dropPinsOfResetAccount(tx, { personId: record.personId, now: nowDate })
      await recordAudit(tx, {
        entityType: 'PERSON',
        entityId: record.personId,
        action: 'PASSWORD_RESET_COMPLETED',
        // The consumer is unauthenticated by design; the actor of record is the
        // mint event one row earlier in this Person's audit stream.
        payload: {},
      })
    })
  } catch (error) {
    try {
      await db.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: nowDate },
        data: { usedAt: null },
      })
    } catch {
      // Preserve the transaction error; claim release is best-effort.
    }
    throw error
  }

  // A stolen session must not survive the reset that exists to evict it.
  await revokeAllSessions(record.personId, { db, now, reason: 'PASSWORD_RESET' })

  return { success: true }
}
