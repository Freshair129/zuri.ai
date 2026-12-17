// Run with (from apps/server, after `npm ci`):
//   npx vite-node --config vitest.config.js scripts/demo-provision.mjs -- --email customer@example.com
//   ... add `--apply --confirm-target <printed target>` to write.   (npm run demo:provision -- --email ...)
// See docs/deployment/demo-data-seed.md ("Provisioning a demo tenant for an existing account").
//
// @req FR-016 — gives an account that already signed up a labelled demo tenant it owns.
// @spec FR-120, SEC-008, NFR-007, ADR-057 — signup authority is untouched; this is an operator-run, LOCAL-ONLY
//   command: dry run unless --apply, the target must be a local SQLite file or a loopback PostgreSQL host, any
//   Supabase / non-loopback / production-named target is refused, and the target is named back before a write.
// @tested tests/unit/demo-provision-cli.test.js (guard) and tests/integration/demo-provision.test.js (service)
//
// Prints a code, a target (never credentials) and ids, then a plain-English summary of what was and was not
// created and the next UI step; never a password, e-mail or row content.
import { describeProvisionOutcome, runDemoProvision } from './lib/demo-provision.mjs'

const USAGE = 'DEMO_PROVISION_USAGE — demo-provision.mjs --email <email> [--apply --confirm-target <target>]'

class CliError extends Error {
  constructor(code) { super(code); this.code = code }
}

export function parseArgs(argv) {
  const parsed = { apply: false }
  const list = argv.filter((token) => token !== '--')
  for (let index = 0; index < list.length; index += 1) {
    const token = list[index]
    if (token === '--apply') { parsed.apply = true; continue }
    if (token === '--email' || token === '--confirm-target') {
      const value = list[index + 1]
      if (!value || value.startsWith('--')) throw new CliError(USAGE)
      parsed[token === '--email' ? 'email' : 'confirmTarget'] = value
      index += 1
      continue
    }
    throw new CliError(USAGE)
  }
  return parsed
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/**
 * The one database this process may write to, described WITHOUT credentials. Allow-list, not block-list:
 * only a SQLite file or a PostgreSQL server on this machine's loopback address passes. Everything else
 * (Supabase, any remote or Docker-network host, any name that says "prod") is refused.
 */
export function describeLocalTarget(databaseUrl) {
  const raw = typeof databaseUrl === 'string' ? databaseUrl.trim() : ''
  if (!raw) throw new CliError('DEMO_PROVISION_DATABASE_URL_REQUIRED')
  if (/supabase/i.test(raw)) throw new CliError('DEMO_PROVISION_TARGET_REFUSED — never a Supabase/managed database')
  if (/^file:/i.test(raw)) {
    if (/prod/i.test(raw)) throw new CliError('DEMO_PROVISION_TARGET_REFUSED — production-named database')
    return `sqlite:${raw.replace(/^file:/i, '').replace(/^.*[\\/]/, '').split('?')[0]}`
  }
  if (!/^postgres(ql)?:\/\//i.test(raw)) throw new CliError('DEMO_PROVISION_TARGET_REFUSED — only a local SQLite file or loopback PostgreSQL')
  let url
  try { url = new URL(raw) } catch { throw new CliError('DEMO_PROVISION_DATABASE_URL_INVALID') }
  const host = url.hostname.toLowerCase()
  if (!LOOPBACK.has(host)) throw new CliError('DEMO_PROVISION_TARGET_REFUSED — host is not loopback (local only)')
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!database) throw new CliError('DEMO_PROVISION_DATABASE_URL_INVALID')
  if (/prod/i.test(database)) throw new CliError('DEMO_PROVISION_TARGET_REFUSED — production-named database')
  return `${host}:${url.port || '5432'}/${database}`
}

export async function main(argv = process.argv.slice(2), env = process.env, deps = {}) {
  const log = deps.log ?? console.log
  const args = parseArgs(argv)
  if (!args.email) throw new CliError(USAGE)
  if (String(env.NODE_ENV).toLowerCase() === 'production') throw new CliError('DEMO_PROVISION_TARGET_REFUSED — NODE_ENV=production')
  // DIRECT_URL is the migration connection some deployments set beside DATABASE_URL; it must be local too.
  const target = describeLocalTarget(env.DATABASE_URL)
  if (env.DIRECT_URL) describeLocalTarget(env.DIRECT_URL)

  log(JSON.stringify({ event: 'demo-provision.target', target, mode: args.apply ? 'apply' : 'dry-run' }))
  if (args.apply && args.confirmTarget !== target) {
    throw new CliError(`DEMO_PROVISION_CONFIRM_TARGET_MISMATCH — to write, pass --confirm-target ${target}`)
  }

  const db = deps.db ?? (await import('../src/lib/db.js')).default
  try {
    const result = await runDemoProvision({ db, email: args.email, apply: args.apply })
    log(JSON.stringify({ event: 'demo-provision.result', mode: result.mode, status: result.status, ids: result.ids }))
    for (const line of describeProvisionOutcome(result)) log(line)
    return result
  } finally {
    if (!deps.db) await db.$disconnect()
  }
}

// Under vite-node argv is [node, <vite-node entry>, ...script args]; see scripts/demo-seed.mjs.
if (!process.env.VITEST && /(vite-node|demo-provision)(\.mjs)?$/.test(process.argv[1] ?? '')) {
  main().catch((error) => {
    // Only a code: a database error message can quote the row it rejected.
    process.stderr.write(`${error?.code ?? 'DEMO_PROVISION_FAILED'}\n`)
    process.exitCode = 1
  })
}
