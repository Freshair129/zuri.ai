// @req FR-315, FR-316 — one person's published shifts and punches are written
//   under that person's lock, so two managers or two devices cannot both pass the
//   same overlap or sequence check.
// @spec ADR-132
// @tested tests/integration/fr315-shift-schedule.test.js, tests/integration/fr316-manager-punch.test.js
const RETRYABLE = new Set(['P2002', 'P2034'])

export async function inShiftTransaction(db, work, { attempts = 3 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.$transaction(work, { maxWait: 10_000, timeout: 30_000 })
    } catch (error) {
      if (attempt >= attempts || !RETRYABLE.has(error?.code)) throw error
    }
  }
}

/** Write-lock each person's work profile (creating it) until the transaction ends. */
export async function lockPeople(tx, scope, personIds) {
  // SQLite's single write lock, taken before the first read; a no-op on PostgreSQL.
  await tx.$executeRaw`UPDATE "StaffWorkProfile" SET "version" = "version" WHERE 1 = 0`
  for (const personId of [...new Set(personIds)].sort()) {
    const locked = await tx.staffWorkProfile.updateMany({
      where: { businessId: scope.businessId, personId }, data: { version: { increment: 1 } },
    })
    // A concurrent first create fails on the unique key and the transaction retries.
    if (!locked.count) await tx.staffWorkProfile.create({ data: { tenantId: scope.tenantId, businessId: scope.businessId, personId } })
  }
}
