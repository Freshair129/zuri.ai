// @req FR-301 — no code may trust a session cookie or Session row without the
// screen-lock and PIN refusal. A new reader fails here until it is reviewed.
// @spec SDD-115, ADR-127
// @tested tests/unit/identity/pos-screen-lock-session-readers.test.js
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const READS = /AUTH_SESSION_COOKIE|zuri_session|\.session\??\.(find|update|count|aggregate|groupBy|upsert|create|delete)|"Session"/

// Each entry says why it is safe.
const ALLOWED = {
  // The port, the lock service and the Session writers themselves.
  'modules/identity/session-port.js': 'the port',
  'modules/identity/auth-service.js': 'issues and revokes',
  'modules/identity/pos-lock-service.js': 'the lock itself',
  'app/api/auth/pos-lock/unlock/route.js': 'sets the new PIN cookie',
  'modules/identity/erase-principal.js': 'revokes only',
  'modules/identity/counter-authority.js': 'revokes only',
  'modules/identity/membership-lifecycle-service.js': 'revokes only',
  'app/api/auth/login/route.js': 'sets the cookie',
  'app/api/auth/signup/route.js': 'sets the cookie',
  'app/api/auth/webauthn/login/verify/route.js': 'sets the cookie',
  'app/api/auth/logout/route.js': 'revokes the presented session',
  'app/api/auth/logout-all/route.js': 'clears the cookie behind the port',
  'app/api/plugin/auth/authorize/route.js': 'comment only',
  'modules/identity/api-rate-limit.js': 'hashes for a limit key, grants nothing',
  'modules/identity/api-write-csrf.js': 'requires an AUTHENTICATED port session',
  'modules/identity/plugin-consent.js': 'binds a token; the viewer comes from the port',
  'modules/identity/plugin-consent-access.js': 'binds a token; the viewer comes from the port',
  'modules/market-intelligence/infrastructure/market-executor.js': 'forwards the cookie to the facade, which resolves it through the port',
  'modules/project-manager/api-docs/openapi.js': 'documentation',
}
// Readers that decide for themselves must use the shared predicate or the port.
const MUST_REFUSE = {
  'modules/identity/session-assurance.js': /isUnrestrictedSession\(/,
  'modules/identity/credential-write-gate.js': /isUnrestrictedSession\(/,
  'modules/project-manager/application/managed-blob-recovery-custody.js': /isUnrestrictedSession\(earlySession\)[\s\S]*isUnrestrictedSession\(session,/,
  'modules/project-manager/application/managed-blob-recovery-repository.js': /isUnrestrictedSession\([\s\S]*s\."lockedAt" IS NULL/,
  'modules/project-manager/application/managed-blob-recovery-service.js': /isUnrestrictedSession\(/,
  'modules/project-manager/application/managed-blob-transfer-authority.js': /isUnrestrictedSession\(/,
  'modules/project-manager/application/managed-blob-transfer-service.js': /isUnrestrictedSession\(/,
  'modules/project-manager/application/project-feature-service.js': /isUnrestrictedSession\(/,
  'modules/inventory/application/scm-core-facade.js': /\[401, 403, 423\]\.includes/,
  'modules/market-intelligence/application/market-core-facade.js': /\[401, 403, 423\]\.includes/,
}

const root = path.resolve('src')
const files = readdirSync(root, { recursive: true })
  .map((file) => String(file).replaceAll('\\', '/'))
  .filter((file) => /\.(js|jsx|mjs)$/.test(file))
const readers = files.filter((file) => READS.test(readFileSync(path.join(root, file), 'utf8')))

describe('session readers', () => {
  it('are all known', () => expect(readers.filter((file) => !ALLOWED[file] && !MUST_REFUSE[file])).toEqual([]))
  it.each(Object.entries(MUST_REFUSE))('%s refuses locked and PIN sessions', (file, proof) => {
    expect(readFileSync(path.join(root, file), 'utf8')).toMatch(proof)
  })
  // Only these routes may accept a PIN Session.
  it('keeps the PIN allowlist of routes exact', () => {
    const allowing = files.filter((file) => file.startsWith('app/') && /allowPinSession: true|readPosSession|resolvePosRequest/.test(readFileSync(path.join(root, file), 'utf8')))
    expect(allowing.sort()).toEqual([
      'app/api/auth/pos-lock/heartbeat/route.js',
      'app/api/auth/pos-lock/lock/route.js',
      'app/api/auth/pos-lock/status/route.js',
      'app/api/auth/pos-lock/unlock/route.js',
      'app/api/commerce/orders/[id]/route.js',
      'app/api/commerce/orders/route.js',
      'app/api/commerce/pos/catalogue/route.js',
      'app/api/commerce/pos/checkout/route.js',
      'app/api/scope/route.js',
      'app/api/viewer/route.js',
    ])
  })
})
