// @req FR-312 — the narrow read restaurant uses to assign staff: only the id and
//   display name of people with an ACTIVE Employment in the Business whose
//   branch is empty or this Branch. The People directory itself needs the
//   `people` grant, which floor staff need not have.
// @spec ADR-130 section 7; FR-193
// @tested tests/integration/fr311-floor-and-seating.test.js

/** No viewer check: the caller has authorized the Business and Branch. */
export async function listAssignableStaff(db, { businessId, branchId, now = new Date() }) {
  const rows = await db.employment.findMany({
    where: {
      businessId,
      status: 'ACTIVE',
      AND: [
        { OR: [{ branchId: null }, { branchId }] },
        { OR: [{ endAt: null }, { endAt: { gt: now } }] },
      ],
    },
    select: { person: { select: { id: true, displayName: true } } },
  })
  const byId = new Map(rows.map(({ person }) => [person.id, person.displayName]))
  return [...byId].map(([personId, displayName]) => ({ personId, displayName }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'th'))
}
