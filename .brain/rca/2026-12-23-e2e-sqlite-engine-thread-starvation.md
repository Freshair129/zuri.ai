---
status: active
superseded_by: null
version: "0.1.0"
---

# RCA — browser tests failed with 500 after 5 s on the CI runner

Date: 2026-12-23. Scope: the SQLite dev/test database only.

## Symptom

The scheduled `e2e` job on `main` was red with tests that passed only on retry.
Run 51199937874: one test each in the `fr299-mobile` inventory, new-order and
orders specs got HTTP 500 while creating data, after about 5.2 s. Every other
request in flight took as long.

## Evidence

- A diagnostic run (51229907248) showed four `RateLimitBucket.updateMany`
  queries and one interactive transaction all waiting about 5.2 s, then
  `P1008` (operation timed out) and `P2028` (transaction expired).
- A script with two Prisma clients, one interactive transaction and four
  concurrent `updateMany` calls on SQLite reproduces it:

| `TOKIO_WORKER_THREADS` | Setting | Result |
|---|---|---|
| 2 or 4 | default | `P1008`, `P2028` |
| 16 | default | no error, max 139 ms |
| 2 or 4 | WAL journal mode | `P1008`, `P2028` |
| 2 or 4 | `connection_limit=1` | no error |

## Cause

A SQLite query that waits for a lock blocks a Prisma engine worker thread. The
engine has one thread per CPU by default. The CI runner has four. When the
waiting queries occupy all of them, the query that holds the lock cannot run, so
nothing releases it until a waiter times out. The API rate limiter writes on
every request, which supplies the concurrent writers.

A 12-thread development machine does not reach the limit, which is why the specs
passed locally before merge.

## Fix

The e2e server gets more worker threads than its two connection pools can park
(`apps/server/playwright.config.js` and the server start step in
`governance.yml`). No product code changes.

Not chosen: `connection_limit=1` also works but changes how queries are
scheduled, and could stall a path that uses the global client inside a
transaction. WAL mode does not help.

## Limits

- A developer running the app on SQLite on a machine with four CPUs or fewer can
  still hit this.
- PostgreSQL, used in production, is not affected by this mechanism.

## Lesson

Server error records go to stdout, which Playwright discards, so the error code
was missing from every earlier run. `webServer.stdout` is not piped by default.
