// @req FR-317 — the database keeps a service credential's grant whole.
// @spec ADR-133, SEC-001, ADR-057 (no production database is ever a test target)
// @tested self
//
// Applies the real migration to a disposable cluster whose time zone is not UTC.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@zuri/prisma-postgres'
import { startEmbeddedPostgres } from '../helpers/embedded-postgres'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const MIGRATION = path.join(ROOT, 'supabase/migrations/20270101120000_service_credential.sql')

let server, sql, db
const tenantId = randomUUID()

const insert = (values = {}) => {
  const row = { id: randomUUID(), label: 'k', tenantId, keyHash: randomUUID(), keyPrefix: 'p', ...values }
  const columns = Object.keys(row)
  return sql.query(
    `INSERT INTO "ApiAccessKey" (${columns.map((c) => `"${c}"`).join(',')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(',')})`,
    Object.values(row),
  )
}
const whole = () => ({ scopesJson: '["events:read"]', businessIdsJson: '["b"]', expiresAt: new Date('2027-06-01T00:00:00Z') })

beforeAll(async () => {
  server = await startEmbeddedPostgres({ label: 'service-credential', database: 'service_credential_test' })
  sql = new pg.Client({ connectionString: server.url })
  await sql.connect()
  await sql.query(`ALTER DATABASE service_credential_test SET timezone = 'Asia/Bangkok'`)
  await sql.query(`SET timezone = 'Asia/Bangkok'`)
  const ddl = execFileSync(process.execPath, [path.join(ROOT, 'node_modules/prisma/build/index.js'), 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', 'prisma/schema.postgres.prisma', '--script'],
    { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 16 * 1024 * 1024 })
  await sql.query(ddl)
  // Put the table back to its shape before this migration, then apply the real
  // file twice: a re-run must be harmless.
  await sql.query('ALTER TABLE "ApiAccessKey" DROP COLUMN "scopesJson", DROP COLUMN "businessIdsJson", DROP COLUMN "expiresAt", DROP COLUMN "createdById", DROP COLUMN "replacedById"')
  const apply = readFileSync(MIGRATION, 'utf8')
  await sql.query(apply)
  await sql.query(apply)
  db = new PrismaClient({ datasources: { db: { url: server.url } } })
  const portfolio = await db.portfolio.create({ data: { code: randomUUID(), name: 'p' } })
  await db.tenant.create({ data: { id: tenantId, code: randomUUID(), name: 't', portfolioId: portfolio.id } })
}, 180000)

afterAll(async () => {
  await db?.$disconnect()
  await sql?.end()
  await server?.stop()
})

describe('service credential migration', () => {
  it('accepts an Enterprise key and a complete grant', async () => {
    await expect(insert()).resolves.toBeDefined()
    await expect(insert(whole())).resolves.toBeDefined()
  })

  it.each(['scopesJson', 'businessIdsJson', 'expiresAt'])('refuses a grant without %s', async (missing) => {
    await expect(insert({ ...whole(), [missing]: null })).rejects.toThrow('ApiAccessKey_grant_whole')
  })

  it('refuses a successor that does not exist', async () => {
    await expect(insert({ ...whole(), replacedById: randomUUID() })).rejects.toThrow('ApiAccessKey_replacedById_fkey')
  })

  it('stores the expiry as an instant, whatever the database time zone', async () => {
    const id = randomUUID()
    const expiresAt = new Date('2027-06-01T00:00:00.000Z')
    await db.apiAccessKey.create({ data: { id, label: 'k', tenantId, keyHash: randomUUID(), keyPrefix: 'p', ...whole(), expiresAt } })
    const stored = await sql.query('SELECT extract(epoch FROM "expiresAt")::bigint AS at, pg_typeof("expiresAt")::text AS type FROM "ApiAccessKey" WHERE id = $1', [id])
    expect(stored.rows[0]).toEqual({ at: String(expiresAt.getTime() / 1000), type: 'timestamp with time zone' })
    expect((await db.apiAccessKey.findUnique({ where: { id } })).expiresAt).toEqual(expiresAt)
  })
})
