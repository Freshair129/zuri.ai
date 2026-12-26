// @req FR-315 — the live board of one Branch: who is working, late, not yet in
//   or on break, who is next and which shifts are open. Computed on every read.
//   Lateness and punch times reach a manager and the person only.
// @req FR-316 — the manager's list of unusual punches.
// @spec ADR-132 D4, D5; SEC-001
// @tested tests/integration/fr315-shift-schedule.test.js, tests/integration/fr316-manager-punch.test.js
import prisma from '@/lib/db'
import { effectivePunches, redactForColleague, shiftStatus } from '../domain/status'
import { minuteClock, loadPolicy } from './setup-service'
import { localDate, zonedToUtc } from '../domain/time'
import { assertShiftReader, loadBranch } from './shift-access'

const HOUR = 60 * 60_000
const RECENT = 12 * HOUR
const AHEAD = 24 * HOUR
const UNUSUAL_WINDOW = 7 * 24 * HOUR

export async function getShiftBoard({ businessId, branchId }, { db = prisma, viewer, now = new Date() } = {}) {
  const { business, canManage, personId } = await assertShiftReader(db, viewer, businessId)
  const scope = await loadBranch(db, business, branchId)
  const policy = await loadPolicy(db, scope.branchId)
  const rows = await db.shift.findMany({
    where: {
      branchId: scope.branchId, status: 'PUBLISHED',
      endAt: { gt: new Date(+now - UNUSUAL_WINDOW) }, startAt: { lte: new Date(+now + AHEAD) },
    },
    include: { person: { select: { displayName: true } }, position: { select: { name: true } }, punches: true },
    orderBy: [{ startAt: 'asc' }, { createdAt: 'asc' }],
  })
  const personIds = [...new Set(rows.flatMap((row) => [row.personId, row.coversPersonId]).filter(Boolean))]
  const [profiles, covered] = await Promise.all([
    db.staffWorkProfile.findMany({ where: { businessId: business.id, personId: { in: personIds } } }),
    db.person.findMany({ where: { id: { in: personIds } }, select: { id: true, displayName: true } }),
  ])
  const terms = new Map(profiles.map((row) => [row.personId, row.term]))
  const names = new Map(covered.map((row) => [row.id, row.displayName]))
  const clock = (row, instant) => minuteClock(Math.round((instant - zonedToUtc(row.workDate, 0, policy.timezone)) / 60_000) % 1440)

  const board = { current: [], next: [], open: [], finished: [] }
  const unusual = []
  for (const row of rows) {
    const punches = effectivePunches(row.punches)
    const clockedIn = punches.some((punch) => punch.type === 'IN')
    const clockedOut = punches.some((punch) => punch.type === 'OUT')
    const mine = Boolean(personId && row.personId === personId)
    const full = row.personId ? shiftStatus(row, punches, now, policy) : { code: 'OPEN' }
    const base = {
      shiftId: row.id, workDate: row.workDate, startAt: row.startAt, endAt: row.endAt,
      startTime: clock(row, row.startAt), endTime: clock(row, row.endAt),
      name: row.person?.displayName ?? null, personId: row.personId, mine,
      position: row.position?.name ?? null, term: row.personId ? terms.get(row.personId) ?? 'REGULAR' : null,
      extra: row.source === 'EXTRA', covers: row.coversPersonId ? names.get(row.coversPersonId) ?? null : null,
    }

    if (canManage && row.personId) {
      const flag = (kind) => unusual.push({ shiftId: row.id, workDate: row.workDate, name: base.name, startTime: base.startTime, endTime: base.endTime, kind })
      if (row.endAt <= now && clockedIn && !clockedOut) flag('MISSING_CLOCK_OUT')
      if (row.endAt <= now && !clockedIn) flag('NO_PUNCH')
      if (punches.some((punch) => punch.type === 'IN' && +punch.at < +row.startAt - policy.earlyClockInMinutes * 60_000)) flag('EARLY_CLOCK_IN')
      if (row.punches.some((punch) => punch.replacesId)) flag('CORRECTED')
    }

    // Older shifts stay only while someone is still clocked in on them.
    if (+row.endAt <= +now - RECENT && !(clockedIn && !clockedOut)) continue
    const visible = canManage || mine
    const item = {
      ...base,
      status: !row.personId ? full : visible ? full : redactForColleague(full),
      ...(visible ? { punches: punches.map(({ id, type, at, method, reason }) => ({ id, type, at, method, reason })) } : {}),
    }
    if (!row.personId) {
      if (row.endAt > now) board.open.push(item)
    } else if (full.code === 'UPCOMING') board.next.push(item)
    else if (full.code === 'DONE' || full.code === 'MISSING') board.finished.push(item)
    else board.current.push(item)
  }
  return {
    serverNow: now, today: localDate(now, policy.timezone), timezone: policy.timezone, canManage,
    ...board,
    ...(canManage ? { unusual } : {}),
  }
}
