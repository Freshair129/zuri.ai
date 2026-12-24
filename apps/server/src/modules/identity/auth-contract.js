import { z } from 'zod'
import { PASSWORD_MIN_LENGTH } from './auth-service'

// @req FR-120, FR-046, FR-066, FR-122 — the wire contracts of the public auth
// doors and the onboarding writes, kept in one module so the route handlers and
// the OpenAPI document import the same schema instead of each hand-copying it.
// @spec BR-016, SEC-014, SDD-038
// @tested tests/unit/api-reference-contracts.test.js, tests/unit/workspace-onboarding-routes.test.js

// The onboarding bodies are enforced by `.parse` in their route handlers; the
// signup and login bodies are read leniently by their handlers (JSON or form)
// and validated by their services, so these two describe what the services
// accept rather than being parsed in the route.
export const zProfileBody = z.object({
  // @req FR-122 — display name becomes optional at the contract, and only here:
  // the service still never writes an empty one, it composes it from the two
  // names below when the caller omits it. Optional so nobody types their name
  // twice; never absent in storage, because every surface renders it.
  displayName: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email().max(320).optional(),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.string().trim().min(1).max(32),
}).strict()

export const zOnboardingWorkspaceBody = z.object({
  name: z.string().trim().min(1).max(200),
}).strict()

export const zSignupBody = z.object({
  email: z.string().min(3).describe('Address used as the sign-in identifier; trimmed and lower-cased by the server.'),
  displayName: z.string().min(1).describe('Shown on every surface; must not be blank.'),
  password: z.string().min(PASSWORD_MIN_LENGTH).describe(`At least ${PASSWORD_MIN_LENGTH} characters.`),
  inviteToken: z.string().optional().describe('Invite code; required only where public signup is closed.'),
})

export const zLoginBody = z.object({
  username: z.string().min(1).describe('The account email (the sign-in identifier).'),
  password: z.string().min(1),
  remember: z.boolean().optional().describe('Also accepted as the form value "on" / "true" / "1". Keeps the browser cookie for the session lifetime instead of closing with the browser.'),
})
