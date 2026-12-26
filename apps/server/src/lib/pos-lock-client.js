// @req FR-301 — the browser half of the screen lock: the events the POS and the
// shell exchange, and the pending cart that survives a lock or a reload.
// @spec SDD-115, ADR-127
// @tested tests/unit/identity/pos-lock-client.test.js, tests/e2e/fr301-pos-screen-lock.spec.js
//
// The server enforces the lock. Nothing here is authority.

export const POS_ARMED_EVENT = 'zuri:pos-armed'
export const SESSION_CHANGED_EVENT = 'zuri:session-changed'

const cartKey = (businessId) => `zuri-pos-cart:${businessId}`

export function readStoredCart(businessId, storage = globalThis.sessionStorage) {
  try {
    const cart = JSON.parse(storage.getItem(cartKey(businessId)))
    return cart && Array.isArray(cart.lines) ? cart : null
  } catch {
    return null
  }
}

export function writeStoredCart(businessId, cart, storage = globalThis.sessionStorage) {
  try {
    if (!cart.lines.length && !cart.unsure && !cart.sending) storage.removeItem(cartKey(businessId))
    else storage.setItem(cartKey(businessId), JSON.stringify(cart))
  } catch {}
}
