// Run with (from apps/server, after `npm ci`):
//   ZURI_DEMO_OWNER_PASSWORD=... npx vite-node --config vitest.config.js scripts/demo-seed.mjs -- --owner-email demo.owner@example.com
//   ... add `--apply --confirm-target <host:port/database>` to write.
// The Vite runtime supplies the repository's @/* alias for server modules, the same way
// scripts/backfill-conversation-sessions.mjs does. See docs/deployment/demo-data-seed.md.
//
// @req FR-016 — loads ONE clearly-labelled fictional Thai demo business into PostgreSQL.
// @spec NFR-007, ADR-057 — dry run unless --apply; never reads or prints a secret; the target database
//   must be named back to the command before it writes; a Supabase host is refused outright.
// @tested tests/postgres/demo-seed.test.js (the library) and tests/unit/demo-seed-cli.test.js (this guard)
//
// NOT RUN against any real or Docker stack by the change that added it.
import { runDemoSeed, DEMO_ENTITY_KINDS, DEMO_RECONCILE_KINDS } from './lib/demo-seed.mjs'

const USAGE = 'DEMO_SEED_USAGE — demo-seed.mjs --owner-email <email> [--apply --confirm-target <host:port/database>] [--reconcile]; password in ZURI_DEMO_OWNER_PASSWORD'

class CliError extends Error {
  constructor(code) { super(code); this.code = code }
}

export function parseArgs(argv) {
  const parsed = { apply: false }
  const list = argv.filter((token) => token !== '--')
  for (let index = 0; index < list.length; index += 1) {
    const token = list[index]
    if (token === '--apply') { parsed.apply = true; continue }
    if (token === '--reconcile') { parsed.reconcile = true; continue }
    if (token === '--owner-email' || token === '--confirm-target') {
      const value = list[index + 1]
      if (!value || value.startsWith('--')) throw new CliError(USAGE)
      parsed[token === '--owner-email' ? 'ownerEmail' : 'confirmTarget'] = value
      index += 1
      continue
    }
    throw new CliError(USAGE)
  }
  return parsed
}

/**
 * The database this process would write to, described WITHOUT credentials: `host:port/database`.
 * Refuses anything that is not a plain PostgreSQL URL, and any Supabase host (production lives there).
 */
export function describeTarget(databaseUrl) {
  if (typeof databaseUrl !== 'string' || !/^postgres(ql)?:\/\//i.test(databaseUrl.trim())) {
    throw new CliError('DEMO_SEED_POSTGRES_REQUIRED — DATABASE_URL must be a postgres:// URL (SQLite is refused)')
  }
  let url
  try { url = new URL(databaseUrl.trim()) } catch { throw new CliError('DEMO_SEED_DATABASE_URL_INVALID') }
  const host = url.hostname.toLowerCase()
  if (!host || /(^|\.)supabase\.(co|com)$/.test(host) || /pooler\.supabase\./.test(host)) {
    throw new CliError('DEMO_SEED_TARGET_REFUSED — demo data is never loaded into a Supabase/managed production database')
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!database) throw new CliError('DEMO_SEED_DATABASE_URL_INVALID')
  return `${host}:${url.port || '5432'}/${database}`
}

export async function main(argv = process.argv.slice(2), env = process.env, deps = {}) {
  const log = deps.log ?? console.log
  const args = parseArgs(argv)
  const target = describeTarget(env.DATABASE_URL)
  const email = args.ownerEmail ?? env.ZURI_DEMO_OWNER_EMAIL
  const password = env.ZURI_DEMO_OWNER_PASSWORD
  if (!email || !password) throw new CliError('DEMO_SEED_OWNER_CREDENTIALS_REQUIRED — --owner-email (or ZURI_DEMO_OWNER_EMAIL) and ZURI_DEMO_OWNER_PASSWORD are required')

  // The target is printed before anything is read or written.
  log(JSON.stringify({ event: 'demo-seed.target', target, mode: args.apply ? 'apply' : 'dry-run' }))
  if (args.apply && args.confirmTarget !== target) {
    throw new CliError(`DEMO_SEED_CONFIRM_TARGET_MISMATCH — to write, pass --confirm-target ${target}`)
  }

  const db = deps.db ?? (await import('../src/lib/db.js')).default
  try {
    const result = await runDemoSeed({ db, apply: args.apply, reconcile: Boolean(args.reconcile), owner: { email, password } })
    log(JSON.stringify({
      event: 'demo-seed.result',
      mode: result.mode,
      [result.mode === 'apply' ? 'created' : 'wouldCreate']: pick(result.created),
      alreadyPresent: pick(result.existing),
      [result.mode === 'apply' ? 'reconciled' : 'wouldReconcile']: Object.fromEntries(DEMO_RECONCILE_KINDS.map((kind) => [kind, result.reconciled[kind]])),
      ids: result.ids,
    }))
    return result
  } finally {
    if (!deps.db) await db.$disconnect()
  }
}

function pick(counts) {
  return Object.fromEntries(DEMO_ENTITY_KINDS.map((kind) => [kind, counts[kind]]))
}

// Under vite-node argv is [node, <vite-node entry>, ...script args]; the script path is not in it. The
// entry is `vite-node.mjs` when run from the host but `node_modules/.bin/vite-node` (no extension) in the
// tools image, so the extension is optional: with it required the container run silently did nothing.
if (!process.env.VITEST && /(vite-node|demo-seed)(\.mjs)?$/.test(process.argv[1] ?? '')) {
  main().catch((error) => {
    // Only a code: a database error message can quote the row it rejected.
    process.stderr.write(`${error?.code ?? 'DEMO_SEED_FAILED'}\n`)
    process.exitCode = 1
  })
}
