// @req FR-316 — the names with a shift now or soon, for an enrolled tablet only.
//   The device cookie is renewed here so an in-use tablet stays enrolled.
// @spec ADR-132; SEC-001
// @tested tests/integration/fr316-clock-pin.test.js
import { handleClock } from '../_device'
import { clockDeviceCookie } from '@/modules/identity/clock-device-service'
import { listClockNames } from '@/modules/shifts/application/clock-service'

export const dynamic = 'force-dynamic'

export async function GET(request) {
  let renew
  const response = await handleClock(request, async (device, token) => {
    renew = clockDeviceCookie(token)
    return listClockNames(device)
  })
  if (response.ok && renew) response.cookies.set(renew.name, renew.value, renew.options)
  return response
}
