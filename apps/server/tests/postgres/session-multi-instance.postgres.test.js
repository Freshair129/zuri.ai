// @req FR-046, FR-095
// @spec ADR-124 D2/D5, SEC-018
// @tested tests/postgres/session-multi-instance.postgres.test.js
//
// The PostgreSQL global setup starts the disposable embedded cluster, builds
// its schema from prisma/schema.postgres.prisma, and stops it after the suite.
// This file receives that cluster URL through Vitest inject, never process.env.
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { afterAll, afterEach, beforeAll, describe, expect, it, inject } from 'vitest'
import { PrismaClient } from '@zuri/prisma-postgres'
import { startEmbeddedPostgres } from '../helpers/embedded-postgres.js'
import {
  AUTH_SESSION_COOKIE,
  authenticateUser,
  hashPassword,
  revokeAllSessions,
  revokeSessionToken,
  SESSION_IDLE_TIMEOUT_REMEMBER_SECONDS,
  SESSION_IDLE_TIMEOUT_SECONDS,
} from '@/modules/identity/auth-service'
import { createSessionPort } from '@/modules/identity/session-port'
import { issueApiWriteCsrfToken } from '@/modules/identity/api-write-csrf'
import { POST as logoutAllRoute } from '@/app/api/auth/logout-all/route'

const origin = 'http://localhost:3000'
const password = 'postgres-session-test-password'
const env = {
  NODE_ENV: 'test',
  PUBLIC_BASE_URL: origin,
  ZURI_SESSION_SECRET: 'postgres-session-test-secret-with-more-than-32-characters',
}
const databaseUrl = inject('testDatabaseUrl')
if (!databaseUrl || !/^postgres(?:ql)?:/i.test(databaseUrl)) {
  throw new Error('SESSION_POSTGRES_TEST_DATABASE_NOT_PROVIDED')
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const clients = []
const isolatedClusters = []
const peopleToClean = new Set()
const sessionsToClean = new Set()
let clientA
let clientB
let admin

function makeClient(url = databaseUrl) {
  const client = new PrismaClient({ datasources: { db: { url } } })
  clients.push(client)
  return client
}

async function startSchemaBackedCluster(label, database) {
  const cluster = await startEmbeddedPostgres({ label, database })
  isolatedClusters.push(cluster)
  const bootstrap = new pg.Client({ connectionString: cluster.url })
  try {
    const ddl = execFileSync(process.execPath, [
      path.join(ROOT, 'node_modules', 'prisma', 'build', 'index.js'),
      'migrate',
      'diff',
      '--from-empty',
      '--to-schema-datamodel',
      'prisma/schema.postgres.prisma',
      '--script',
    ], {
      cwd: ROOT,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 120000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    await bootstrap.connect()
    try {
      await bootstrap.query(ddl)
    } finally {
      await bootstrap.end()
    }
    return cluster
  } catch (error) {
    try { await bootstrap.end() } catch {}
    try { await cluster.stop() } catch {}
    throw error
  }
}

beforeAll(async () => {
  clientA = makeClient()
  clientB = makeClient()
  admin = makeClient()
  await Promise.all([clientA.$connect(), clientB.$connect(), admin.$connect()])
  expect(clientA).not.toBe(clientB)
  expect(clientA).not.toBe(admin)
  expect(clientB).not.toBe(admin)
})

async function cleanupTrackedRows() {
  const personIds = [...peopleToClean]
  const sessionIds = [...sessionsToClean]
  if (!personIds.length) return

  await admin.auditEvent.deleteMany({
    where: { entityId: { in: [...personIds, ...sessionIds] } },
  })
  await admin.session.deleteMany({ where: { personId: { in: personIds } } })
  await admin.person.deleteMany({ where: { id: { in: personIds } } })
  peopleToClean.clear()
  sessionsToClean.clear()
}

afterEach(async () => {
  await cleanupTrackedRows()
})

afterAll(async () => {
  await Promise.allSettled(clients.map(client => client.$disconnect()))
  await Promise.all(isolatedClusters.map(cluster => cluster.stop()))
})

function controllableClock(initial = Date.now()) {
  let value = initial
  return {
    now: () => value,
    set: next => { value = next },
  }
}

function ports(clock, { dbA = clientA, dbB = clientB } = {}) {
  return [
    createSessionPort({ db: dbA, env, now: clock.now }),
    createSessionPort({ db: dbB, env, now: clock.now }),
  ]
}

async function createPerson(db = admin) {
  const id = randomUUID()
  const person = await db.person.create({
    data: {
      id,
      code: 'PG-SESSION-' + id,
      displayName: 'PostgreSQL session test user',
      email: 'pg-session-' + id + '@example.test',
      credential: { create: { passwordHash: hashPassword(password) } },
    },
  })
  peopleToClean.add(person.id)
  return person
}

async function login(person, remember = false, db = clientA) {
  const result = await authenticateUser({
    username: person.code,
    password,
    remember,
    db,
    env,
  })
  expect(result.success).toBe(true)
  sessionsToClean.add(result.sessionId)
  return result
}

function requestFor(token, {
  url = origin + '/api/test',
  method = 'GET',
  csrfToken,
} = {}) {
  const headers = { cookie: AUTH_SESSION_COOKIE + '=' + token }
  if (url === origin + '/api/auth/logout-all') headers.origin = origin
  if (csrfToken) headers['x-csrf-token'] = csrfToken
  return new Request(url, { method, headers })
}

async function callLogoutAllThroughA({ person, token, portA, clock, db = clientA }) {
  const url = origin + '/api/auth/logout-all'
  const csrfRequest = requestFor(token, { url, method: 'POST' })
  const session = await portA.read(csrfRequest)
  expect(session.state).toBe('AUTHENTICATED')
  const csrf = issueApiWriteCsrfToken({
    request: csrfRequest,
    session,
    env,
    now: clock.now(),
  })
  const request = requestFor(token, { url, method: 'POST', csrfToken: csrf.token })
  return logoutAllRoute(request, {
    db,
    env,
    now: clock.now,
    resolveRequestViewer: async () => ({ principal: { id: person.id } }),
  })
}

function twoPartyBarrier() {
  let arrivals = 0
  let release
  const opened = new Promise(resolve => { release = resolve })
  return async () => {
    arrivals += 1
    if (arrivals === 2) release()
    await opened
  }
}

function withSessionHooks(db, hooks = {}) {
  const wrap = target => new Proxy(target, {
    get(object, property) {
      if (property === 'session') {
        const delegate = Reflect.get(object, property, object)
        return new Proxy(delegate, {
          get(session, method) {
            const operation = Reflect.get(session, method, session)
            if (method === 'findUnique') {
              return async (...args) => {
                await hooks.beforeFindUnique?.(args[0])
                const result = await operation.apply(session, args)
                await hooks.afterFindUnique?.(args[0], result)
                return result
              }
            }
            if (method === 'updateMany') {
              return async (...args) => {
                await hooks.beforeUpdateMany?.(args[0])
                const result = await operation.apply(session, args)
                await hooks.afterUpdateMany?.(args[0], result)
                return result
              }
            }
            return typeof operation === 'function' ? operation.bind(session) : operation
          },
        })
      }
      if (property === '$transaction') {
        const transaction = Reflect.get(object, property, object)
        return (callback, ...options) => transaction.call(
          object,
          tx => callback(wrap(tx)),
          ...options,
        )
      }
      const value = Reflect.get(object, property, object)
      return typeof value === 'function' ? value.bind(object) : value
    },
  })
  return wrap(db)
}

function withFailingAuditCreate(db, cause) {
  const wrapTransactionClient = tx => new Proxy(tx, {
    get(target, property) {
      if (property === 'auditEvent') {
        const delegate = Reflect.get(target, property, target)
        return new Proxy(delegate, {
          get(audit, operation) {
            if (operation === 'create') return async () => { throw cause }
            const value = Reflect.get(audit, operation, audit)
            return typeof value === 'function' ? value.bind(audit) : value
          },
        })
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })

  return new Proxy(db, {
    get(target, property) {
      if (property === '$transaction') {
        const transaction = Reflect.get(target, property, target)
        return (callback, ...options) => transaction.call(
          target,
          tx => callback(wrapTransactionClient(tx)),
          ...options,
        )
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

async function auditRows(action, entityId) {
  return admin.auditEvent.findMany({
    where: { entityType: 'SESSION', entityId, action },
  })
}

describe('ADR-124 D7 PostgreSQL multi-instance session evidence', () => {
  it('1a: instance B sees single-session and logout-all revocation from A', async () => {
    const clock = controllableClock()
    const [portA, portB] = ports(clock)
    const person = await createPerson()
    const single = await login(person)
    const remaining = await login(person)
    const rows = await admin.session.findMany({
      where: { personId: person.id },
      orderBy: { createdAt: 'asc' },
    })
    clock.set(Math.max(...rows.map(row => row.lastSeenAt.getTime())))

    await expect(revokeSessionToken(single.token, {
      db: clientA,
      env,
      now: clock.now(),
    })).resolves.toBe(true)
    await expect(portB.read(requestFor(single.token)))
      .resolves.toEqual({ state: 'UNAUTHENTICATED' })

    await expect(revokeAllSessions(person.id, {
      db: clientA,
      env,
      now: clock.now(),
      reason: 'LOGOUT_ALL',
    })).resolves.toBe(1)
    await expect(portB.read(requestFor(remaining.token)))
      .resolves.toEqual({ state: 'UNAUTHENTICATED' })
  })

  it('1b: the real logout-all handler bound to A clears the cookie and B refuses the next request', async () => {
    const clock = controllableClock()
    const [portA, portB] = ports(clock)
    const person = await createPerson()
    const first = await login(person)
    const second = await login(person)
    const rows = await admin.session.findMany({ where: { personId: person.id } })
    clock.set(Math.max(...rows.map(row => row.lastSeenAt.getTime())))

    const response = await callLogoutAllThroughA({
      person,
      token: first.token,
      portA,
      clock,
      db: clientA,
    })
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({ revoked: 2 })
    expect(response.headers.get('set-cookie')).toMatch(/Max-Age=0/i)
    await expect(portB.read(requestFor(second.token)))
      .resolves.toEqual({ state: 'UNAUTHENTICATED' })

    const audits = await auditRows('SESSIONS_REVOKED_LOGOUT_ALL', person.id)
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({
      entityType: 'SESSION',
      entityId: person.id,
      action: 'SESSIONS_REVOKED_LOGOUT_ALL',
      actorId: person.id,
    })
    expect(JSON.parse(audits[0].payloadJson)).toEqual({
      reason: 'LOGOUT_ALL',
      revokedCount: 2,
    })
  })

  it('2a: normal sessions authenticate just below 12 hours and expire at the exact limit on both instances', async () => {
    const clock = controllableClock()
    const [portA, portB] = ports(clock)
    const person = await createPerson()
    const session = await login(person)
    const before = await admin.session.findUnique({ where: { id: session.sessionId } })

    clock.set(before.lastSeenAt.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000 - 1)
    const justUnder = await Promise.all([
      portA.read(requestFor(session.token)),
      portB.read(requestFor(session.token)),
    ])
    expect(justUnder.map(result => result.state)).toEqual(['AUTHENTICATED', 'AUTHENTICATED'])

    const touched = await admin.session.findUnique({ where: { id: session.sessionId } })
    clock.set(touched.lastSeenAt.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000)
    const atLimit = await Promise.all([
      portA.read(requestFor(session.token)),
      portB.read(requestFor(session.token)),
    ])
    expect(atLimit).toEqual([
      { state: 'UNAUTHENTICATED' },
      { state: 'UNAUTHENTICATED' },
    ])

    const revoked = await admin.session.findUnique({ where: { id: session.sessionId } })
    expect(revoked).toMatchObject({
      status: 'REVOKED',
      revokeReason: 'IDLE_TIMEOUT',
      version: before.version + 1,
      revokedAt: new Date(clock.now()),
    })
    const audits = await auditRows('SESSION_REVOKED_IDLE_TIMEOUT', session.sessionId)
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({
      entityType: 'SESSION',
      entityId: session.sessionId,
      action: 'SESSION_REVOKED_IDLE_TIMEOUT',
      actorType: 'SYSTEM',
      actorId: null,
    })
  })

  it('2b: remember-me remains live at 12 hours and just below 72 hours, then expires at 72 hours on both instances', async () => {
    const clock = controllableClock()
    const [portA, portB] = ports(clock)
    const person = await createPerson()
    const session = await login(person, true)
    const before = await admin.session.findUnique({ where: { id: session.sessionId } })

    clock.set(before.lastSeenAt.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000)
    const atNormalLimit = await Promise.all([
      portA.read(requestFor(session.token)),
      portB.read(requestFor(session.token)),
    ])
    expect(atNormalLimit.map(result => result.state)).toEqual(['AUTHENTICATED', 'AUTHENTICATED'])

    const afterTwelveHours = await admin.session.findUnique({ where: { id: session.sessionId } })
    clock.set(afterTwelveHours.lastSeenAt.getTime() + SESSION_IDLE_TIMEOUT_REMEMBER_SECONDS * 1000 - 1)
    const justUnderRememberLimit = await Promise.all([
      portA.read(requestFor(session.token)),
      portB.read(requestFor(session.token)),
    ])
    expect(justUnderRememberLimit.map(result => result.state))
      .toEqual(['AUTHENTICATED', 'AUTHENTICATED'])

    const touched = await admin.session.findUnique({ where: { id: session.sessionId } })
    clock.set(touched.lastSeenAt.getTime() + SESSION_IDLE_TIMEOUT_REMEMBER_SECONDS * 1000)
    const atRememberLimit = await Promise.all([
      portA.read(requestFor(session.token)),
      portB.read(requestFor(session.token)),
    ])
    expect(atRememberLimit).toEqual([
      { state: 'UNAUTHENTICATED' },
      { state: 'UNAUTHENTICATED' },
    ])
    expect(await admin.session.findUnique({ where: { id: session.sessionId } }))
      .toMatchObject({ status: 'REVOKED', revokeReason: 'IDLE_TIMEOUT' })
    expect(await auditRows('SESSION_REVOKED_IDLE_TIMEOUT', session.sessionId)).toHaveLength(1)
  })

  it('3: concurrent A/B reads write lastSeenAt once per 60-second window and ignore an older B clock', async () => {
    const clock = controllableClock()
    const person = await createPerson()
    const session = await login(person)
    const before = await admin.session.findUnique({ where: { id: session.sessionId } })
    const bothRead = twoPartyBarrier()
    const counter = { attempts: 0, writes: 0 }
    const instrument = client => withSessionHooks(client, {
      afterFindUnique: async (args, row) => {
        if (args.where.id === session.sessionId && row) await bothRead()
      },
      beforeUpdateMany: async args => {
        if (args.data.lastSeenAt) counter.attempts += 1
      },
      afterUpdateMany: async (args, result) => {
        if (args.data.lastSeenAt) counter.writes += result.count
      },
    })
    const [portA, portB] = ports(clock, {
      dbA: instrument(clientA),
      dbB: instrument(clientB),
    })

    clock.set(before.lastSeenAt.getTime() + 60_001)
    const firstWindow = await Promise.all([
      portA.read(requestFor(session.token)),
      portB.read(requestFor(session.token)),
    ])
    expect(firstWindow.map(result => result.state)).toEqual(['AUTHENTICATED', 'AUTHENTICATED'])
    expect(counter.attempts).toBe(2)
    expect(counter.writes).toBe(1)
    const advanced = await admin.session.findUnique({ where: { id: session.sessionId } })
    expect(advanced.lastSeenAt).toEqual(new Date(clock.now()))
    expect(advanced.lastSeenAt.getTime()).toBeGreaterThanOrEqual(before.lastSeenAt.getTime())

    clock.set(advanced.lastSeenAt.getTime() - 30_000)
    await expect(portB.read(requestFor(session.token)))
      .resolves.toMatchObject({ state: 'AUTHENTICATED' })
    const afterOlderClock = await admin.session.findUnique({ where: { id: session.sessionId } })
    expect(afterOlderClock.lastSeenAt).toEqual(advanced.lastSeenAt)
    expect(counter.writes).toBe(1)

    clock.set(advanced.lastSeenAt.getTime() + 60_001)
    const secondWindow = await Promise.all([
      portA.read(requestFor(session.token)),
      portB.read(requestFor(session.token)),
    ])
    expect(secondWindow.map(result => result.state)).toEqual(['AUTHENTICATED', 'AUTHENTICATED'])
    expect(counter.writes).toBe(2)
    const touchedAgain = await admin.session.findUnique({ where: { id: session.sessionId } })
    expect(touchedAgain.lastSeenAt).toEqual(new Date(clock.now()))
    expect(touchedAgain.lastSeenAt.getTime()).toBeGreaterThanOrEqual(advanced.lastSeenAt.getTime())
  })

  it('5: audit writes and revokes commit together, and forced audit failures roll back and fail closed', async () => {
    const logoutClock = controllableClock()
    const [logoutPortA] = ports(logoutClock)
    const logoutPerson = await createPerson()
    const logoutSession = await login(logoutPerson)
    const logoutRow = await admin.session.findUnique({ where: { id: logoutSession.sessionId } })
    logoutClock.set(logoutRow.lastSeenAt.getTime())
    const logoutCause = new Error('forced logout audit failure')
    const failedLogout = await callLogoutAllThroughA({
      person: logoutPerson,
      token: logoutSession.token,
      portA: logoutPortA,
      clock: logoutClock,
      db: withFailingAuditCreate(clientA, logoutCause),
    })
    expect(failedLogout.status).toBe(503)
    expect(await admin.session.findUnique({ where: { id: logoutSession.sessionId } }))
      .toMatchObject({ status: 'ACTIVE', version: logoutRow.version })
    expect(await auditRows('SESSIONS_REVOKED_LOGOUT_ALL', logoutPerson.id)).toHaveLength(0)

    const idleClock = controllableClock()
    const idlePerson = await createPerson()
    const idleSession = await login(idlePerson)
    const idleRow = await admin.session.findUnique({ where: { id: idleSession.sessionId } })
    idleClock.set(idleRow.lastSeenAt.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000)
    const [idlePortA] = ports(idleClock)
    await expect(idlePortA.read(requestFor(idleSession.token)))
      .resolves.toEqual({ state: 'UNAUTHENTICATED' })
    expect(await admin.session.findUnique({ where: { id: idleSession.sessionId } }))
      .toMatchObject({ status: 'REVOKED', revokeReason: 'IDLE_TIMEOUT' })
    expect(await auditRows('SESSION_REVOKED_IDLE_TIMEOUT', idleSession.sessionId)).toHaveLength(1)

    const failedIdleClock = controllableClock()
    const failedIdlePerson = await createPerson()
    const failedIdleSession = await login(failedIdlePerson)
    const failedIdleRow = await admin.session.findUnique({ where: { id: failedIdleSession.sessionId } })
    failedIdleClock.set(failedIdleRow.lastSeenAt.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000)
    const idleCause = new Error('forced idle audit failure')
    const failingIdlePort = createSessionPort({
      db: withFailingAuditCreate(clientA, idleCause),
      env,
      now: failedIdleClock.now,
    })
    await expect(failingIdlePort.read(requestFor(failedIdleSession.token)))
      .rejects.toMatchObject({ message: 'SESSION_STORE_UNAVAILABLE', cause: idleCause })
    expect(await admin.session.findUnique({ where: { id: failedIdleSession.sessionId } }))
      .toMatchObject({ status: 'ACTIVE', version: failedIdleRow.version })
    expect(await auditRows('SESSION_REVOKED_IDLE_TIMEOUT', failedIdleSession.sessionId)).toHaveLength(0)
  })

  it('6a: concurrent idle revokes from A and B return unauthenticated with one version change and one audit', async () => {
    const clock = controllableClock()
    const person = await createPerson()
    const session = await login(person)
    const before = await admin.session.findUnique({ where: { id: session.sessionId } })
    const bothRead = twoPartyBarrier()
    const bothAtRevoke = twoPartyBarrier()
    const instrument = client => withSessionHooks(client, {
      afterFindUnique: async (args, row) => {
        if (args.where.id === session.sessionId && row) await bothRead()
      },
      beforeUpdateMany: async args => {
        if (args.where.id === session.sessionId && args.data.status === 'REVOKED') {
          await bothAtRevoke()
        }
      },
    })
    const [portA, portB] = ports(clock, {
      dbA: instrument(clientA),
      dbB: instrument(clientB),
    })
    clock.set(before.lastSeenAt.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000)

    const results = await Promise.all([
      portA.read(requestFor(session.token)),
      portB.read(requestFor(session.token)),
    ])
    expect(results).toEqual([
      { state: 'UNAUTHENTICATED' },
      { state: 'UNAUTHENTICATED' },
    ])
    const after = await admin.session.findUnique({ where: { id: session.sessionId } })
    expect(after).toMatchObject({
      status: 'REVOKED',
      revokeReason: 'IDLE_TIMEOUT',
      version: before.version + 1,
    })
    expect(await auditRows('SESSION_REVOKED_IDLE_TIMEOUT', session.sessionId)).toHaveLength(1)
  })

  it('6b: concurrent logout-all calls from A and B revoke each row once and write one audit', async () => {
    const clock = controllableClock()
    const person = await createPerson()
    const first = await login(person)
    const second = await login(person)
    const before = await admin.session.findMany({ where: { personId: person.id } })
    clock.set(Math.max(...before.map(row => row.lastSeenAt.getTime())))
    const bothAtRevoke = twoPartyBarrier()
    const instrument = client => withSessionHooks(client, {
      beforeUpdateMany: async args => {
        if (args.where.personId === person.id && args.data.status === 'REVOKED') {
          await bothAtRevoke()
        }
      },
    })

    const results = await Promise.all([
      revokeAllSessions(person.id, {
        db: instrument(clientA),
        env,
        now: clock.now(),
        reason: 'LOGOUT_ALL',
      }),
      revokeAllSessions(person.id, {
        db: instrument(clientB),
        env,
        now: clock.now(),
        reason: 'LOGOUT_ALL',
      }),
    ])
    expect(results.reduce((total, count) => total + count, 0)).toBe(2)
    expect(results.filter(count => count === 0)).toHaveLength(1)

    const after = await admin.session.findMany({ where: { personId: person.id } })
    expect(after).toHaveLength(2)
    for (const row of after) {
      const prior = before.find(candidate => candidate.id === row.id)
      expect(row).toMatchObject({
        status: 'REVOKED',
        revokeReason: 'LOGOUT_ALL',
        version: prior.version + 1,
      })
    }
    const audits = await auditRows('SESSIONS_REVOKED_LOGOUT_ALL', person.id)
    expect(audits).toHaveLength(1)
    expect(JSON.parse(audits[0].payloadJson)).toEqual({
      reason: 'LOGOUT_ALL',
      revokedCount: 2,
    })
    expect([first.sessionId, second.sessionId].sort()).toEqual(after.map(row => row.id).sort())
  })

  it('4a: read, touch, and revoke store errors all refuse authentication', async () => {
    const clock = controllableClock()
    const person = await createPerson()
    const session = await login(person)
    const row = await admin.session.findUnique({ where: { id: session.sessionId } })
    const readCause = new Error('simulated session.findUnique failure')
    const readPort = createSessionPort({
      db: { session: { findUnique: async () => { throw readCause } } },
      env,
      now: clock.now,
    })
    await expect(readPort.read(requestFor(session.token)))
      .rejects.toMatchObject({ message: 'SESSION_STORE_UNAVAILABLE', cause: readCause })

    const touchCause = new Error('simulated session.updateMany touch failure')
    clock.set(row.lastSeenAt.getTime() + 60_001)
    const touchPort = createSessionPort({
      db: withSessionHooks(clientA, {
        beforeUpdateMany: async args => {
          if (args.data.lastSeenAt) throw touchCause
        },
      }),
      env,
      now: clock.now,
    })
    await expect(touchPort.read(requestFor(session.token)))
      .rejects.toMatchObject({ message: 'SESSION_STORE_UNAVAILABLE', cause: touchCause })

    const revokeClock = controllableClock()
    const revokePerson = await createPerson()
    const revokeSession = await login(revokePerson)
    const revokeRow = await admin.session.findUnique({ where: { id: revokeSession.sessionId } })
    revokeClock.set(revokeRow.lastSeenAt.getTime() + SESSION_IDLE_TIMEOUT_SECONDS * 1000)
    const revokeCause = new Error('simulated session.updateMany revoke failure')
    const revokePort = createSessionPort({
      db: withSessionHooks(clientA, {
        beforeUpdateMany: async args => {
          if (args.data.status === 'REVOKED') throw revokeCause
        },
      }),
      env,
      now: revokeClock.now,
    })
    await expect(revokePort.read(requestFor(revokeSession.token)))
      .rejects.toMatchObject({ message: 'SESSION_STORE_UNAVAILABLE', cause: revokeCause })
    expect(await admin.session.findUnique({ where: { id: revokeSession.sessionId } }))
      .toMatchObject({ status: 'ACTIVE', version: revokeRow.version })
    expect(await auditRows('SESSION_REVOKED_IDLE_TIMEOUT', revokeSession.sessionId)).toHaveLength(0)
  })

  it('4b: a real PrismaClient disconnected from the PostgreSQL store fails closed', async () => {
    const clock = controllableClock()
    const cluster = await startSchemaBackedCluster(
      'session_closed_store',
      'session_closed_store_test',
    )
    const closedClient = makeClient(cluster.url)
    await closedClient.$connect()
    const person = await createPerson(closedClient)
    const session = await login(person, false, closedClient)
    const row = await closedClient.session.findUnique({ where: { id: session.sessionId } })
    clock.set(row.lastSeenAt.getTime())
    await closedClient.$disconnect()
    const closedPort = createSessionPort({ db: closedClient, env, now: clock.now })
    // Bound the reconnect attempt Prisma makes against the stopped store.
    const boundedClient = makeClient(`${cluster.url}${cluster.url.includes('?') ? '&' : '?'}connect_timeout=3&pool_timeout=3`)
    const boundedPort = createSessionPort({ db: boundedClient, env, now: clock.now })

    // The connected client was explicitly disconnected and its owned embedded
    // store is stopped. The request must refuse instead of reconnecting to a
    // live target or returning AUTHENTICATED.
    await cluster.stop()
    await expect(closedPort.read(requestFor(session.token)))
      .rejects.toMatchObject({ message: 'SESSION_STORE_UNAVAILABLE' })
    await expect(boundedPort.read(requestFor(session.token)))
      .rejects.toMatchObject({ message: 'SESSION_STORE_UNAVAILABLE' })
  }, 90000)
})
