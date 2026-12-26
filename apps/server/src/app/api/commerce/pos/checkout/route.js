import { handle, httpError } from '@/app/api/_helpers'
import { armCounterSession, resolvePosRequest, settleCounterAfterSale } from '@/modules/identity/pos-lock-service'
import { checkoutPosSale } from '@/modules/commerce/application/pos-cashier-service'

// @req FR-183 — atomically creates a WALK_IN SalesOrder, records a
// Payment and issues tracked stock through Inventory. CASH is VERIFIED at
// checkout (ADR-126); other methods need the separate FR-163 verifier before
// they count as revenue.
// @spec ADR-065; ADR-126; BR-001; BR-002; SEC-001
// @tested tests/e2e/fr186-billing-pos.spec.js, tests/integration/fr183-pos.test.js

export const dynamic = 'force-dynamic'

export async function POST(request) {
  return handle(async () => {
    const { viewer, session } = await resolvePosRequest(request)
    const { actingPersonId, ...body } = (await request.json().catch(() => ({}))) ?? {}
    // @req FR-301 — the sale is recorded under whoever saves it. A screen that
    // still shows somebody else must not save under this Session.
    if ((session.pinSession && !actingPersonId) || (actingPersonId && actingPersonId !== viewer.principal.id)) {
      throw httpError(409, 'POS_ACTOR_MISMATCH')
    }
    const setting = await armCounterSession({ session, viewer, businessId: body.businessId })
    const sale = await checkoutPosSale(body.businessId, body, { viewer })
    const lockedAfterSale = await settleCounterAfterSale({ session, setting })
    return lockedAfterSale ? { ...sale, lockedAfterSale } : sale
  })
}
