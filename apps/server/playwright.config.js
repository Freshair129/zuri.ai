const { chromium, defineConfig } = require('@playwright/test')
const fs = require('fs')
const path = require('path')
const os = require('os')
const { appendServerTimingsPreload } = require('./tests/e2e/server-timings.cjs')
// @req FR-046 — the port and the isolated database are one decision made in one
// place, so the web server and the seeder cannot disagree, and a second worktree
// does not collide with the first. The primary checkout still runs on :3100.
const { e2eTarget } = require('./tests/e2e/e2e-target')
const { E2E_PASSWORD, E2E_SESSION_SECRET, E2E_PIN_PEPPER } = require('./tests/e2e/e2e-auth')
const { E2E_PLUGIN_CLIENT_ID, E2E_PLUGIN_CLIENT_NAME, e2ePluginRedirectUri } = require('./tests/e2e/e2e-plugin')

const target = e2eTarget()
const useProductionServer = process.env.E2E_SERVER_MODE === 'production'

// Prefer the Playwright-managed chromium for the installed package; if its download is
// unavailable (offline machine), fall back to any locally installed
// ms-playwright chromium build.
function resolveChromium() {
  const explicit = process.env.ZURI_E2E_BROWSER
  if (explicit && fs.existsSync(explicit)) return explicit
  const root = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright')
  try {
    const own = chromium.executablePath()
    if (fs.existsSync(own)) return undefined // let Playwright use its default
    const candidates = fs
      .readdirSync(root)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort()
      .reverse()
    for (const dir of candidates) {
      for (const sub of ['chrome-win64', 'chrome-win']) {
        const exe = path.join(root, dir, sub, 'chrome.exe')
        if (fs.existsSync(exe)) return exe
      }
    }
  } catch {}
  // Last resort — 2026-09-02: a machine with NO ms-playwright directory at all
  // (browsers never downloaded) still usually has a stable Chrome or Edge, and
  // Playwright can drive either through CDP. Without this, every spec fails with
  // "Executable doesn't exist" before a single page is opened, which reads as
  // 87 product failures instead of one missing download. ZURI_E2E_BROWSER pins
  // an explicit executable when the guess below is wrong.
  const programFiles = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean)
  for (const base of programFiles) {
    for (const rel of ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe"]) {
      const exe = path.join(base, rel)
      if (fs.existsSync(exe)) return exe
    }
  }
  return undefined
}

const executablePath = resolveChromium()

module.exports = defineConfig({
  testDir: './tests/e2e',
  testIgnore: ['**/compact-core.spec.js'],
  globalSetup: './tests/e2e/global-setup.js',
  timeout: 60000,
  // 10s, set from a measurement of what every assertion in the suite actually
  // waits, not from the last one that failed.
  //
  // History, because the number moved twice in one day. It was 10s from the
  // start. On 2026-09-07 a run of rotating "passed on retry" failures read as
  // a calibration problem and the budget went to 30s (f0d032d8), citing one
  // test whose retry took 8.8s "warm". That 8.8s was the *test's* duration —
  // sign-in, a business click, `page.goto` and two expects — not one
  // assertion's wait, and its first attempt had just compiled
  // `/api/dependencies`, a handler the warm-up of the day did not name. The
  // actual cause was the warm-up covering 7 of 199 route handlers, fixed in
  // PR #285 by deriving it from src/app (RCA:
  // .brain/rca/2026-09-07-e2e-warmup-covered-80-of-287-modules.md).
  //
  // Then measured, on windows-latest, with every module compiled up front and
  // other lanes' suites running on the same runner pool
  // (tests/e2e/step-timings-reporter.js, artifact `e2e-step-timings`):
  //
  //   run 34122807288  885 passed expects  p50 4ms  p90 895ms  p99 1.91s  max 1.95s
  //   run 34125892613  887 passed expects  p50 4ms  p90 899ms  p99 1.93s  max 2.94s
  //
  // Two runs rather than one because the tail is the number that matters and
  // one sample cannot show its spread: the slowest assertion moved by a
  // second between them, and it was a different test each time. Neither run
  // had an expect over 5s. `page.goto` reached 6.1s, which this budget does
  // not cover. Locally the max is 394ms.
  //
  // So 10s is roughly 3.4x the slowest assertion measured under load, and the
  // headroom is deliberate — the tail moves. The 30s figure was ten times
  // that again, and what it bought was thirty seconds of waiting before a
  // broken assertion reported.
  //
  // Every CI run keeps that artifact for 14 days. A passed expect over 5s in
  // it is the signal to look at what got slower — not to raise this number.
  expect: { timeout: 10000 },
  // One retry is kept to *label* flakiness, not to hide it. `npm run test:e2e`
  // passes --fail-on-flaky, so a test that passes only on retry fails the build
  // while its report still distinguishes "flaky" from "consistently broken" —
  // which a bare retries:0 would throw away.
  //
  // The original justification for the retry was Next.js on-demand compile cost
  // on first hit. That is no longer load-bearing: on 2026-08-17 the full suite
  // ran clean twice at --retries=0, both at default workers and at --workers=1.
  // If cold-compile flakes reappear, the fix is a warm-up step, not re-hiding
  // them behind a silent retry.
  //
  // They did reappear the same day, under load — three specs in one run, all
  // "Timed out waiting for toHaveURL", none related to the change under test,
  // and a control run on the unchanged tree flaked too. So: the warm-up project
  // below, as promised, rather than a longer expect timeout.
  //
  // 2026-09-07: they reappeared once more, and this time the warm-up was the
  // cause rather than the cure — it listed 80 URLs by hand and compiled 7 of
  // the 199 route handlers, so every first fetch to an unlisted handler paid
  // its compile inside a test. Two things fixed on the way: Next dev evicting
  // a compiled route after 60s idle (next.config.js), and the list itself,
  // now derived from src/app (tests/e2e/warmup-routes.js, PR #285). With
  // every module compiled up front the measured tail of an assertion is under
  // 2s on CI — the `expect` note above — and the retry is back to what it was
  // kept for: labelling.
  retries: 1,
  // Serial on purpose, and it costs nothing. Measured on 2026-08-17, 12-core
  // machine, full suite at --retries=0:
  //
  //   idle   6 workers → 43 passed, 154s
  //   idle   1 worker  → 43 passed, 156s      ← 6-way parallelism buys 1.3%
  //   loaded 6 workers → 1 FAILED,  264s
  //   loaded 1 worker  → 43 passed, 275s
  //
  // Two seconds between six workers and one, on an idle machine, means the
  // workers were never running in parallel in any useful sense: `webServer`
  // starts ONE Next dev server and every worker queues behind it. Under load
  // that queue grows past the 10s `expect` budget and the suite reports compile
  // latency as a failure — three specs in one run, all "Timed out waiting for
  // toHaveURL", none related to the change under test.
  //
  // So parallelism here was not buying speed, it was buying nondeterminism.
  // If a future change makes the workers genuinely independent — a server per
  // worker, or a production build instead of dev — re-measure before raising
  // this. The number to beat is 154s.
  workers: 1,
  // CI sets E2E_SERVER_MODE=production after building the app. A production
  // server has no on-demand route compilation, so running the 442-request dev
  // warm-up there only adds another failure surface. CI starts that server
  // outside Playwright because Playwright's Windows webServer force-kill can
  // wait indefinitely after a real request; local runs keep the dev server and
  // its derived warm-up by default.
  projects: useProductionServer
    ? [{ name: 'e2e', testMatch: /.*\.spec\.js/ }]
    : [
        { name: 'warmup', testMatch: /warmup\.setup\.js/ },
        // Every spec waits for the warm-up, so no test is the one that pays for a
        // cold compile. `webServer.url` only ever warmed /overview.
        { name: 'e2e', dependencies: ['warmup'], testMatch: /.*\.spec\.js/ },
      ],
  use: {
    baseURL: target.baseURL,
    headless: true,
    screenshot: 'only-on-failure',
    // Keep the network and DOM from the attempt that actually failed. A trace
    // recorded only on retry loses an intermittent API/database error when the
    // retry passes. Successful attempts are discarded; retry policy and the
    // fail-on-flaky gate remain unchanged.
    trace: 'retain-on-failure',
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    command: useProductionServer
      ? `node node_modules/next/dist/bin/next start -p ${target.port}`
      : `npm run dev -- -p ${target.port}`,
    url: `${target.baseURL}/overview`,
    // Production CI starts the built server in its own step and stops it with
    // taskkill after the test. Reusing it avoids Playwright's Windows
    // webServer force-kill hanging after a real request. Local dev runs still
    // own their server and database, so they never reuse an existing process.
    reuseExistingServer: useProductionServer,
    // Server error records go to stdout, which Playwright drops by default.
    stdout: 'pipe',
    timeout: 120000,
    env: {
      ...process.env,
      // The production build is the subject under test; the runtime still
      // needs the isolated SQLite database prepared by globalSetup locally or
      // by the CI step for an external server, so keep the application in its
      // explicit test mode rather than weakening the production Postgres
      // fail-closed guard.
      ...(useProductionServer ? { NODE_ENV: 'test' } : {}),
      ...(useProductionServer && process.env.ZURI_E2E_SERVER_DIAGNOSTICS === '1'
        ? { NODE_OPTIONS: appendServerTimingsPreload(process.env.NODE_OPTIONS) }
        : {}),
      // Same `target` object global setup reads, so the server and the seeded
      // database are the same database by construction rather than by two
      // literals that happen to match.
      DATABASE_URL: target.databaseUrl,
      // SQLite only: a query waiting on a lock parks a Prisma engine worker
      // thread (default: one per CPU). On a 4-core runner the waiters take them
      // all, the lock holder cannot finish, and each waiter fails after 5 s
      // (P1008). Give the server more threads than its two pools can park.
      // .brain/rca/2026-12-23-e2e-sqlite-engine-thread-starvation.md
      TOKIO_WORKER_THREADS: String(Math.max(32, os.cpus().length * 4 + 4)),
      PUBLIC_BASE_URL: target.baseURL,
      ZURI_SESSION_SECRET: E2E_SESSION_SECRET,
      // @req FR-301 — test-only pepper for this isolated server.
      ZURI_PIN_PEPPER: E2E_PIN_PEPPER,
      ZURI_SEED_OWNER_PASSWORD: E2E_PASSWORD,
      // @req FR-123 — the plugin boundary is fail-closed without a registered
      // client, so the consent screen cannot be reached at all unless this run
      // registers one. Test-only, and only for this isolated server.
      ZURI_PLUGIN_CLIENT_ID: E2E_PLUGIN_CLIENT_ID,
      ZURI_PLUGIN_CLIENT_NAME: E2E_PLUGIN_CLIENT_NAME,
      ZURI_PLUGIN_REDIRECT_URIS: e2ePluginRedirectUri(),
    },
  },
})
