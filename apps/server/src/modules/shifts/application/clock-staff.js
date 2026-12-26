// @req FR-316 — who may hold and use a clock PIN: a person with an ACTIVE
//   Employment in the Business. `identity` never reads Employment (ADR-078 D1);
//   callers hand it this answer. It only ever allows a clock-only PIN.
// @spec ADR-132, ADR-078; SEC-001
// @tested tests/integration/fr316-clock-pin.test.js
import { hasActiveEmployment, listActiveEmployments } from '@/modules/people/application/employment-read'

export const clockStaff = Object.freeze({
  isActive: (db, businessId, personId) => hasActiveEmployment(db, businessId, personId),
  async list(db, businessId) {
    const rows = await listActiveEmployments(db, businessId)
    return [...new Map(rows.map((row) => [row.personId, { id: row.personId, displayName: row.person.displayName }])).values()]
  },
})
