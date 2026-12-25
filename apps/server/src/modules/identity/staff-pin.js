// @req FR-301 — PIN acceptance and hashing: 4–6 digits, no trivial patterns,
// HMAC with the installation pepper then scrypt with a per-row salt.
// @spec SDD-115, ADR-127; SEC-018
// @tested tests/unit/identity/pos-screen-lock-rules.test.js
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

export const PIN_MAX_ATTEMPTS = 5
export const PIN_DEVICE_MAX_ATTEMPTS = 10
export const PIN_PATTERN = /^\d{4,6}$/
const MIN_PEPPER_LENGTH = 32
const KEY_LENGTH = 64

const refuse = (status, code) => Object.assign(new Error(code), { status, code })

/** Missing or short pepper fails closed: nothing is hashed or verified. */
export function requirePinPepper(env = process.env) {
  const pepper = env.ZURI_PIN_PEPPER
  if (typeof pepper !== 'string' || pepper.length < MIN_PEPPER_LENGTH) throw refuse(503, 'PIN_UNAVAILABLE')
  return pepper
}

export function assertPinAcceptable(pin) {
  if (typeof pin !== 'string' || !PIN_PATTERN.test(pin)) throw refuse(400, 'PIN_INVALID_FORMAT')
  const digits = [...pin].map(Number)
  // Every step +1 or every step -1, wrapping at 9/0.
  const run = (step) => digits.slice(1).every((digit, index) => (digits[index] + step + 10) % 10 === digit)
  // One digit or a short block repeated: 1111, 1212, 123123.
  const repeated = /^(\d{1,3})\1+$/.test(pin)
  if (run(1) || run(-1) || repeated) throw refuse(400, 'PIN_TOO_SIMPLE')
}

function derive(pin, { businessId, personId }, salt, env) {
  const keyed = createHmac('sha256', requirePinPepper(env)).update(`${businessId}:${personId}:${pin}`, 'utf8').digest()
  return scryptSync(keyed, salt, KEY_LENGTH)
}

export function hashStaffPin(pin, scope, { env = process.env, salt = randomBytes(16).toString('hex') } = {}) {
  return `scrypt$${salt}$${derive(pin, scope, salt, env).toString('hex')}`
}

export function verifyStaffPin(pin, storedHash, scope, { env = process.env } = {}) {
  requirePinPepper(env)
  const match = typeof storedHash === 'string' && storedHash.match(/^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/)
  if (!match || typeof pin !== 'string') return false
  return timingSafeEqual(Buffer.from(match[2], 'hex'), derive(pin, scope, match[1], env))
}
