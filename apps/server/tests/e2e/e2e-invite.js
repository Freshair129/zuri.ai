const { expect } = require('@playwright/test')

// @req FR-195 — an account that signed up on its own has no relationship with the
// owner's Tenant, so the owner cannot attach it directly (FR-038 answers 404).
// The product path is an access invite: the owner mints it, the invitee accepts
// it from their own session.
// @spec SEC-001, ADR-079
// @tested tests/e2e/marketing-content.spec.js, tests/e2e/marketing-strategy.spec.js, tests/e2e/marketing-campaigns.spec.js

async function postWithCsrf(request, origin, url, data) {
  const csrf = await request.get('/api/auth/csrf', { headers: { Origin: origin } })
  expect(csrf.status()).toBe(200)
  const { token } = await csrf.json()
  return request.post(url, { headers: { Origin: origin, 'x-csrf-token': token }, data })
}

// Returns the id of the Business Membership the acceptance created.
async function inviteToBusiness({ ownerRequest, inviteeRequest, origin, businessId, email, domainKeys }) {
  const minted = await postWithCsrf(ownerRequest, origin, '/api/access-invites', {
    scopeType: 'BUSINESS', businessId, invitedEmail: email, domainKeys,
  })
  expect(minted.status()).toBe(200)
  const accepted = await postWithCsrf(inviteeRequest, origin, '/api/access-invites/accept', {
    token: (await minted.json()).inviteToken,
  })
  expect(accepted.status()).toBe(200)
  return (await accepted.json()).membershipId
}

module.exports = { inviteToBusiness }
