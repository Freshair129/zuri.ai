import { describe, expect, it, vi } from 'vitest'
import { assertSignupAllowed } from '@/modules/identity/signup-gate'
import { hashWorkspaceInviteToken } from '@/modules/identity/workspace-membership-service'

// @req FR-120 — a deployment may close public signup; only a live invite gets in.
// @spec SEC-008
// @tested tests/unit/fr120-signup-gate.test.js

const CLOSED = { ZURI_PUBLIC_SIGNUP_ENABLED: 'false' }
const NOW = Date.parse('2026-12-24T00:00:00Z')
const live = { status: 'PENDING', expiresAt: new Date(NOW + 1000), targetPersonId: null, invitedEmail: null }

const dbWith = (invite) => ({
  accessInvite: {
    findUnique: vi.fn(async ({ where }) => (where.tokenHash === hashWorkspaceInviteToken('good') ? invite : null)),
  },
})
const attempt = (input, invite = live, env = CLOSED) =>
  assertSignupAllowed({ env, now: NOW, db: dbWith(invite), ...input })
const refusal = { status: 403, code: 'SIGNUP_CLOSED' }

describe('FR-120 signup gate', () => {
  it('is open unless the deployment says false, and reads nothing when open', async () => {
    const db = dbWith(null)
    await expect(assertSignupAllowed({ env: {}, db })).resolves.toBeUndefined()
    await expect(assertSignupAllowed({ env: { ZURI_PUBLIC_SIGNUP_ENABLED: 'true' }, db })).resolves.toBeUndefined()
    expect(db.accessInvite.findUnique).not.toHaveBeenCalled()
  })

  it('refuses a stranger with no code or an unknown code', async () => {
    await expect(attempt({ email: 'a@example.com' })).rejects.toMatchObject(refusal)
    await expect(attempt({ email: 'a@example.com', inviteToken: 'guess' })).rejects.toMatchObject(refusal)
  })

  it('admits the holder of a live invite, ignoring surrounding spaces', async () => {
    await expect(attempt({ email: 'a@example.com', inviteToken: ' good ' })).resolves.toBeUndefined()
  })

  it.each([
    ['used or revoked', { status: 'ACCEPTED' }],
    ['expired', { expiresAt: new Date(NOW) }],
    ['bound to an existing person', { targetPersonId: 'per-1' }],
    ['bound to another address', { invitedEmail: 'b@example.com' }],
  ])('refuses an invite that is %s', async (_name, change) => {
    await expect(attempt({ email: 'a@example.com', inviteToken: 'good' }, { ...live, ...change })).rejects.toMatchObject(refusal)
  })

  it('matches the invited address case-insensitively', async () => {
    await expect(attempt({ email: ' A@Example.com ', inviteToken: 'good' }, { ...live, invitedEmail: 'a@example.com' })).resolves.toBeUndefined()
  })
})
