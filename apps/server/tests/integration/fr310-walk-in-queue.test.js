// @req FR-310 — walk-in queue tickets, the queue board, the customer's own place
//   and paired display devices.
// @spec ADR-130; SEC-001
// @tested tests/integration/fr310-walk-in-queue.test.js
import { beforeAll, describe, expect, it } from 'vitest'
import { createHash, randomUUID } from 'node:crypto'
import prisma from '@/lib/db'
import { createBranch, createBusiness, createPortfolio, createTenant } from '../factories/scope'
import { makeViewer, ownsElsewhere } from '../factories/viewer'
import { updateBusinessCapability } from '@/modules/business/application/business-capability-service'
import {
  getQueueBoard, getTicketPlace, issueQueueTicket, listQueueTickets, setQueueTicketStatus,
} from '@/modules/booking/application/queue-service'
import {
  authenticateDisplayDevice, createDisplayDevice, listDisplayDevices, pairDisplayDevice, revokeDisplayDevice,
} from '@/modules/identity/display-device-service'
import { listResourceBlocks, createBookableResource, createResourceBlock } from '@/modules/booking/application/resource-service'
import { listBranches } from '@/modules/booking/application/branch-options'

const sha = (value) => createHash('sha256').update(value).digest('hex')
const DAY = new Date('2026-12-28T11:00:00Z') // 18:00 Asia/Bangkok
const later = (minutes) => new Date(DAY.getTime() + minutes * 60000)
let tenant, business, owner, ownerOptions

const row = () => prisma.business.findUnique({ where: { id: business.id } })
const enable = async (capability) => {
  const current = await row()
  await updateBusinessCapability(business.id, { version: current.version, capability, enabled: true }, { viewer: owner })
}
// Switching a module off is refused while tickets are open (FR-308), so the
// "module is off" cases write the column directly.
const setQueueModule = (on) => prisma.business.update({
  where: { id: business.id }, data: { capabilitiesJson: JSON.stringify({ walkInQueue: on }) },
})

beforeAll(async () => {
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  const portfolio = await createPortfolio({ name: `FR310 ${suffix}`, code: `PF-F310-${suffix}` })
  tenant = await createTenant({ portfolioId: portfolio.id, name: `FR310 T ${suffix}`, code: `TNT-F310-${suffix}` })
  business = await createBusiness({ tenantId: tenant.id, name: `FR310 Biz ${suffix}`, code: `BUS-F310-${suffix}` })
  owner = makeViewer({ ownedBusinessIds: [business.id], visibleBusinessIds: [business.id] })
  ownerOptions = { viewer: owner, now: DAY }
  await enable('walkInQueue')
})

async function venue() {
  const suffix = randomUUID().slice(0, 8).toUpperCase()
  const branch = await createBranch({ tenantId: tenant.id, businessId: business.id, name: `Br ${suffix}`, code: `BR-F310-${suffix}` })
  const issue = (name = 'คุณนิด', extra = {}, options = ownerOptions) => issueQueueTicket(
    { businessId: business.id, branchId: branch.id, partySize: 2, callingName: name, ...extra }, options)
  return { branch, issue, scope: { tenantId: tenant.id, businessId: business.id, branchId: branch.id } }
}

const move = (ticket, status, now = DAY) => setQueueTicketStatus(ticket.id, { version: ticket.version, status }, { viewer: owner, now })

describe('FR-310 tickets', () => {
  it('numbers per Branch and service day without creating a Customer, and keeps only the token hash', async () => {
    const v = await venue()
    const customers = await prisma.customer.count()
    const first = await v.issue('A', { phone: '081' })
    const second = await v.issue('B')
    expect([first.number, second.number]).toEqual([1, 2])
    expect(second.ahead).toBe(1)
    expect(first).not.toHaveProperty('publicTokenHash')
    const stored = await prisma.queueTicket.findUnique({ where: { id: first.id } })
    expect(stored.publicTokenHash).toBe(sha(first.publicToken))
    expect(JSON.stringify(stored)).not.toContain(first.publicToken)
    const nextDay = await v.issue('C', {}, { viewer: owner, now: later(24 * 60) })
    expect(nextDay.number).toBe(1)
    expect(await prisma.customer.count()).toBe(customers)
    expect(await (await venue()).issue('D')).toMatchObject({ number: 1 })
  })

  it('gives concurrent issues distinct numbers', async () => {
    const v = await venue()
    const tickets = await Promise.all([v.issue('A'), v.issue('B'), v.issue('C')])
    expect(tickets.map((t) => t.number).sort()).toEqual([1, 2, 3])
  })

  it('moves through the allowed states only, under a version', async () => {
    const v = await venue()
    const ticket = await v.issue()
    const called = await move(ticket, 'CALLED')
    expect(called.calledAt).toBeTruthy()
    await expect(move(ticket, 'SEATED')).rejects.toMatchObject({ status: 409, message: 'TICKET_CHANGED' })
    const again = await move(called, 'CALLED', later(2))
    expect(again.calledAt.getTime()).toBe(later(2).getTime())
    const skipped = await move(again, 'SKIPPED')
    await expect(move(skipped, 'SEATED')).rejects.toMatchObject({ status: 409, message: 'TICKET_TRANSITION_REFUSED' })
    const seated = await move(await move(skipped, 'CALLED'), 'SEATED')
    expect(seated.seatedAt).toBeTruthy()
    await expect(move(seated, 'CANCELLED')).rejects.toMatchObject({ status: 409, message: 'TICKET_TRANSITION_REFUSED' })
  })

  it('lists today plus tickets still open from earlier days', async () => {
    const v = await venue()
    const stale = await v.issue('เมื่อวาน', {}, { viewer: owner, now: later(-24 * 60) })
    const done = await v.issue('จบแล้ว', {}, { viewer: owner, now: later(-24 * 60) })
    await move(done, 'CANCELLED')
    const today = await v.issue('วันนี้')
    const listed = await listQueueTickets({ businessId: business.id, branchId: v.branch.id }, ownerOptions)
    expect(listed.map((t) => t.id)).toEqual([stale.id, today.id])
    expect(listed.every((t) => !('publicTokenHash' in t))).toBe(true)
  })

  it('refuses another Business, a member and a switched-off module', async () => {
    const v = await venue()
    await expect(v.issue('A', {}, { viewer: ownsElsewhere(), now: DAY })).rejects.toMatchObject({ status: 404 })
    const member = makeViewer({ visibleBusinessIds: [business.id], ownedBusinessIds: [] })
    await expect(v.issue('A', {}, { viewer: member, now: DAY })).rejects.toMatchObject({ status: 404 })
    await setQueueModule(false)
    await expect(v.issue()).rejects.toMatchObject({ status: 409, message: 'MODULE_DISABLED' })
    await setQueueModule(true)
  })

  it('refuses a Branch of another Business', async () => {
    await expect(issueQueueTicket({ businessId: business.id, branchId: randomUUID(), partySize: 1, callingName: 'x' }, ownerOptions))
      .rejects.toMatchObject({ status: 422, message: 'BRANCH_NOT_FOUND' })
  })
})

describe('FR-310 board and own place', () => {
  it('shows called and recent numbers only', async () => {
    const v = await venue()
    const [a, b, c] = [await v.issue('ก', { phone: '0810000000' }), await v.issue('ข'), await v.issue('ค')]
    await move(a, 'CALLED', later(1))
    await move(b, 'CALLED', later(2))
    const board = await getQueueBoard(v.scope, { now: later(3) })
    expect(board).toEqual({ current: 2, recent: [1], updatedAt: later(3) })
    expect(JSON.stringify(board)).not.toMatch(/081|ก|ข|ค/)
    expect(await getQueueBoard(v.scope, { now: later(48 * 60) })).toMatchObject({ current: null, recent: [] })
    expect(c.number).toBe(3)
  })

  it('tells a token holder their own place and nothing about anyone else', async () => {
    const v = await venue()
    const a = await v.issue('ก', { phone: '0810000000' })
    const b = await v.issue('ข')
    const c = await v.issue('ค')
    await move(a, 'CALLED', later(1))
    const place = await getTicketPlace(c.publicToken, { now: later(2) })
    expect(place).toEqual({ number: 3, status: 'WAITING', ahead: 1, current: 1, updatedAt: later(2) })
    expect(b.number).toBe(2)
    await expect(getTicketPlace('wrong-token-wrong-token', { now: DAY })).rejects.toMatchObject({ status: 404 })
    await expect(getTicketPlace(c.publicToken, { now: later(72 * 60) })).rejects.toMatchObject({ status: 404 })
  })
})

describe('FR-310 display devices', () => {
  const headers = () => new Headers({ 'x-forwarded-for': `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.1` })
  const make = async (v) => createDisplayDevice({ businessId: business.id, branchId: v.branch.id, name: 'ทีวีหน้าร้าน' }, ownerOptions)

  it('pairs once with a short-lived code and stores only hashes', async () => {
    const v = await venue()
    const created = await make(v)
    expect(created.pairingCode).toMatch(/^\d{8}$/)
    const stored = await prisma.displayDevice.findUnique({ where: { id: created.device.id } })
    expect(stored.pairingCodeHash).toBe(sha(created.pairingCode))
    expect(created.device).not.toHaveProperty('pairingCodeHash')
    const { token } = await pairDisplayDevice({ code: created.pairingCode }, { headers: headers(), now: later(1) })
    const paired = await prisma.displayDevice.findUnique({ where: { id: created.device.id } })
    expect(paired).toMatchObject({ tokenHash: sha(token), pairingCodeHash: null, pairingExpiresAt: null })
    await expect(pairDisplayDevice({ code: created.pairingCode }, { headers: headers(), now: later(1) }))
      .rejects.toMatchObject({ status: 401, message: 'PAIRING_CODE_INVALID' })
    expect(await authenticateDisplayDevice(token, { headers: headers(), now: later(2) })).toEqual(v.scope)
  })

  it('refuses an expired code', async () => {
    const created = await make(await venue())
    await expect(pairDisplayDevice({ code: created.pairingCode }, { headers: headers(), now: later(11) }))
      .rejects.toMatchObject({ status: 401 })
  })

  it('limits guessing per address', async () => {
    const from = headers()
    const guess = () => pairDisplayDevice({ code: '00000000' }, { headers: from, now: DAY })
    for (let i = 0; i < 10; i += 1) await expect(guess()).rejects.toMatchObject({ status: 401 })
    await expect(guess()).rejects.toMatchObject({ status: 429 })
  })

  it('stops at once when revoked or when the module is off, and lists no hashes', async () => {
    const v = await venue()
    const created = await make(v)
    const { token } = await pairDisplayDevice({ code: created.pairingCode }, { headers: headers(), now: later(1) })
    await setQueueModule(false)
    await expect(authenticateDisplayDevice(token, { headers: headers(), now: DAY })).rejects.toMatchObject({ status: 409 })
    await setQueueModule(true)
    const [listed] = await listDisplayDevices({ businessId: business.id, branchId: v.branch.id }, ownerOptions)
    expect(listed).toMatchObject({ id: created.device.id, state: 'PAIRED' })
    expect(Object.keys(listed).join()).not.toMatch(/hash/i)
    await expect(revokeDisplayDevice(listed.id, { version: listed.version }, { viewer: ownsElsewhere(), now: DAY }))
      .rejects.toMatchObject({ status: 404 })
    await revokeDisplayDevice(listed.id, { version: listed.version }, ownerOptions)
    await expect(authenticateDisplayDevice(token, { headers: headers(), now: DAY })).rejects.toMatchObject({ status: 401 })
    await expect(authenticateDisplayDevice(undefined, { headers: headers(), now: DAY })).rejects.toMatchObject({ status: 401 })
  })
})

describe('FR-309 setup reads', () => {
  it('lists Branches and live blocks for the setup screen', async () => {
    const v = await venue()
    expect((await listBranches({ businessId: business.id }, ownerOptions)).map((b) => b.id)).toContain(v.branch.id)
    const table = await createBookableResource({ businessId: business.id, branchId: v.branch.id, code: 'T1', name: 'T1', kind: 'TABLE', seatsPerUnit: 4 }, ownerOptions)
    const block = await createResourceBlock({ resourceId: table.id, reason: 'ซ่อม', startAt: DAY.toISOString() }, ownerOptions)
    const blocks = await listResourceBlocks({ businessId: business.id, branchId: v.branch.id }, { viewer: owner, now: later(1) })
    expect(blocks.map((b) => b.id)).toEqual([block.id])
    await expect(listBranches({ businessId: business.id }, { viewer: ownsElsewhere() })).rejects.toMatchObject({ status: 404 })
  })
})
