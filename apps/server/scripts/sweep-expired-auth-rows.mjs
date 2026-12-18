#!/usr/bin/env node
// @req FR-094, FR-095, FR-104, FR-224 — the operator command that deletes expired
//   authentication rows: stale RateLimitBucket windows, used or expired
//   PasswordResetToken rows and expired or revoked Session rows.
// @spec SEC-018, SEC-008, ADR-058
// @tested tests/unit/identity/sweep-expired-auth-rows-cli.test.js
//
//   node scripts/sweep-expired-auth-rows.mjs                      # dry run: counts only, deletes nothing
//   node scripts/sweep-expired-auth-rows.mjs --write              # delete, in bounded batches
//   node scripts/sweep-expired-auth-rows.mjs --write --batch-size 1000 --max-batches 50
//
// Read-only by default, like seal-mfa-factor-secrets.mjs: read the counts before
// you delete. The criteria live in src/modules/identity/expired-auth-rows-sweep.js.
// Runs against whatever database the process environment selects (the same
// resolution as every other script here) and needs no bearer token, no route and
// no new environment variable. Safe to re-run; exits 1 if a table failed.
// Scheduling it is an operator decision and is deliberately not wired anywhere.

import { pathToFileURL } from 'node:url'
import { sweepExpiredAuthenticationRows } from '../src/modules/identity/expired-auth-rows-sweep.js'

const USAGE = 'usage: sweep-expired-auth-rows.mjs [--write] [--batch-size <1..5000>] [--max-batches <1..10000>]'

function intOption(argv, index, flag) {
  const raw = argv[index + 1]
  if (raw === undefined || !/^\d+$/.test(raw)) {
    throw new Error(`EXPIRED_AUTH_ROWS_SWEEP_CLI_USAGE — ${flag} needs a whole number (${USAGE})`)
  }
  return Number(raw)
}

export function parseArgs(argv) {
  const parsed = { write: false }
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]
    if (token === '--write') parsed.write = true
    else if (token === '--batch-size') { parsed.batchSize = intOption(argv, index, token); index += 1 }
    else if (token === '--max-batches') { parsed.maxBatchesPerTable = intOption(argv, index, token); index += 1 }
    else throw new Error(`EXPIRED_AUTH_ROWS_SWEEP_CLI_OPTION_FORBIDDEN — unexpected ${token} (${USAGE})`)
  }
  return parsed
}

/** 0 unless a table failed; a truncated run is not a failure, it is a rerun. */
export function exitCodeFor(report) {
  return report.failures.length ? 1 : 0
}

export async function main(argv = process.argv.slice(2), dependencies = {}) {
  const log = dependencies.log ?? console.log
  const { write, batchSize, maxBatchesPerTable } = parseArgs(argv)
  const report = await sweepExpiredAuthenticationRows({
    db: dependencies.db,
    now: dependencies.now,
    dryRun: !write,
    ...(batchSize === undefined ? {} : { batchSize }),
    ...(maxBatchesPerTable === undefined ? {} : { maxBatchesPerTable }),
  })
  log(JSON.stringify(report, null, 2))
  return { report, exitCode: exitCodeFor(report) }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
    .then(({ exitCode }) => { process.exitCode = exitCode })
    .catch((error) => {
      console.error(error?.code ?? error?.message ?? 'EXPIRED_AUTH_ROWS_SWEEP_FAILED')
      process.exitCode = 1
    })
}
