// @req FR-315, FR-316 — the read contract other lanes use to ask who is employed.
//   Employment stays owned by `people`; `shifts` never queries it directly.
//   "Active" is status ACTIVE and not past its end date.
// @spec ADR-132, ADR-078 D1
// @tested tests/integration/fr315-shift-schedule.test.js
const SELECT = {
  id: true, personId: true, branchId: true, status: true, startAt: true, endAt: true, employmentType: true,
  person: { select: { id: true, displayName: true } },
}

const active = () => ({ status: 'ACTIVE', OR: [{ endAt: null }, { endAt: { gt: new Date() } }] })

/** Every active employment of the Business, by display name. */
export async function listActiveEmployments(db, businessId) {
  const rows = await db.employment.findMany({ where: { businessId, ...active() }, select: SELECT })
  return rows.sort((a, b) => a.person.displayName.localeCompare(b.person.displayName, 'th'))
}

/** One active employment of the Business, or null. */
export async function findActiveEmployment(db, businessId, employmentId) {
  return db.employment.findFirst({ where: { id: String(employmentId), businessId, ...active() }, select: SELECT })
}

export async function hasActiveEmployment(db, businessId, personId) {
  if (!personId) return false
  return Boolean(await db.employment.findFirst({ where: { businessId, personId, ...active() }, select: { id: true } }))
}
