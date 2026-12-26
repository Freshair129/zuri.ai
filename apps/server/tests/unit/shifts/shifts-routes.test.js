// @req FR-315, FR-316 — no shift route answers without a signed-in person, so a
//   public display or the venue tablet reads nothing.
// @spec ADR-132, SEC-001
// @tested tests/unit/shifts/shifts-routes.test.js
import { describe, expect, it } from 'vitest'
import * as root from '@/app/api/shifts/route'
import * as one from '@/app/api/shifts/[shiftId]/route'
import * as publish from '@/app/api/shifts/publish/route'
import * as copy from '@/app/api/shifts/copy-week/route'
import * as board from '@/app/api/shifts/board/route'
import * as setup from '@/app/api/shifts/setup/route'
import * as policy from '@/app/api/shifts/policy/route'
import * as positions from '@/app/api/shifts/positions/route'
import * as templates from '@/app/api/shifts/templates/route'
import * as template from '@/app/api/shifts/templates/[templateId]/route'
import * as terms from '@/app/api/shifts/terms/route'
import * as punches from '@/app/api/shifts/punches/route'
import * as clockDevices from '@/app/api/shifts/clock-devices/route'
import * as clockDeviceRevoke from '@/app/api/shifts/clock-devices/[deviceId]/revoke/route'
import * as clockCodes from '@/app/api/shifts/clock-codes/route'
import * as clockPins from '@/app/api/shifts/clock-pins/route'
import * as clockClear from '@/app/api/shifts/clock-pins/clear-block/route'

const ROUTES = { root, one, publish, copy, board, setup, policy, positions, templates, template, terms, punches, clockDevices, clockDeviceRevoke, clockCodes, clockPins, clockClear }

describe('shift routes without a session', () => {
  for (const [name, module] of Object.entries(ROUTES)) {
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].filter((m) => module[m])) {
      it(`${name} ${method} answers 401`, async () => {
        const request = new Request('http://localhost/api/shifts?businessId=b', {
          method, ...(method === 'GET' ? {} : { body: '{}', headers: { 'content-type': 'application/json' } }),
        })
        const response = await module[method](request, { params: { shiftId: 'x', templateId: 'x', deviceId: 'x' } })
        expect(response.status).toBe(401)
      })
    }
  }
})
