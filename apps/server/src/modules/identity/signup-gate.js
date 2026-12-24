import prisma from '@/lib/db'
import { normalizeSignupEmail } from './signup-service'
import { hashWorkspaceInviteToken } from './workspace-membership-service'

// @req FR-120 — a deployment reachable from the internet may close public
//   signup. A person who was invited and has no account yet must still be able
//   to make one, because accepting an invite needs a signed-in Person.
// @spec SEC-008 — one refusal for every reason, so a code cannot be probed.
// @tested tests/unit/fr120-signup-gate.test.js

/** Open unless the deployment says exactly `false`. */
export function isPublicSignupOpen(env = process.env) {
  return String(env.ZURI_PUBLIC_SIGNUP_ENABLED ?? '').trim().toLowerCase() !== 'false'
}

/**
 * Reads the invite without spending it: acceptance stays the one-use step.
 *
 * @throws 403 `SIGNUP_CLOSED` when signup is closed and no live invite is given.
 */
export async function assertSignupAllowed({ email, inviteToken, env = process.env, db = prisma, now = Date.now() } = {}) {
  if (isPublicSignupOpen(env)) return

  const token = typeof inviteToken === 'string' ? inviteToken.trim() : ''
  const invite = token
    ? await db.accessInvite.findUnique({
      where: { tokenHash: hashWorkspaceInviteToken(token) },
      select: { status: true, expiresAt: true, targetPersonId: true, invitedEmail: true },
    })
    : null
  const usable = invite
    && invite.status === 'PENDING'
    && invite.expiresAt > new Date(now)
    && !invite.targetPersonId
    && (!invite.invitedEmail || invite.invitedEmail === normalizeSignupEmail(email))
  if (usable) return

  const error = new Error('SIGNUP_CLOSED')
  error.status = 403
  error.code = 'SIGNUP_CLOSED'
  throw error
}
