// @req FR-308 — what keeps a module from being turned off: open reservations,
//   queue tickets or table sessions.
// @spec ADR-130
// @tested tests/integration/fr308-restaurant-modules.test.js
import { OPEN_RESERVATION_STATUSES } from '@/lib/validation/enums'

// A ticket still in the queue: waiting, or called and not yet seated.
const OPEN_QUEUE_TICKETS = ['WAITING', 'CALLED']

const OPEN_WORK = {
  reservations: (db, businessId) => db.reservation.count({ where: { businessId, status: { in: OPEN_RESERVATION_STATUSES } } }),
  walkInQueue: (db, businessId) => db.queueTicket.count({ where: { businessId, status: { in: OPEN_QUEUE_TICKETS } } }),
  tableService: (db, businessId) => db.tableSession.count({ where: { businessId, status: 'OPEN' } }),
}

export async function countOpenModuleWork(db, businessId, moduleKey) {
  return OPEN_WORK[moduleKey] ? OPEN_WORK[moduleKey](db, businessId) : 0
}
