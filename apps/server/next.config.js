/** @type {import('next').NextConfig} */

// ADR-058 — the Docker image (Dockerfile, builder stage) builds with
// NEXT_OUTPUT=standalone so the runner ships `.next/standalone` + static assets
// instead of the whole node_modules tree. Local `npm run build` / `next start`
// stay exactly as before: standalone output is opt-in, never the default.
const standalone = process.env.NEXT_OUTPUT === 'standalone'

const nextConfig = {
  reactStrictMode: true,
  // Do not advertise the framework on every response.
  poweredByHeader: false,
  ...(standalone
    ? {
        output: 'standalone',
        // The app has its own lockfile and Docker build context. Keep standalone
        // tracing rooted here so local workspace lockfiles cannot relocate server.js.
        outputFileTracingRoot: __dirname,
        outputFileTracingIncludes: {
          '/**': ['./node_modules/.prisma/client/**', './node_modules/@zuri/prisma-postgres/**', './vendor/office-design/**', './src/modules/business/office-design/*.mjs'],
        },
      }
    : {}),
  serverExternalPackages: ['@zuri/prisma-postgres'],
  // Next also compiles the instrumentation entry for Edge. Its runtime guard
  // prevents execution there, but the Edge compiler still traces the dynamic
  // Node-only bootstrap and rejects Node built-ins from its Knowledge imports.
  // Keep that module out of the Edge graph; the Node server bundle retains it.
  // Regression: tests/integration/office-design-next-http.test.js boots Next dev.
  webpack(config, { isServer, nextRuntime, webpack }) {
    if (isServer && nextRuntime === 'edge') {
      config.plugins.push(new webpack.IgnorePlugin({
        resourceRegExp: /^\.\/instrumentation-node$/,
        contextRegExp: /[\\/]src$/,
      }))
    }
    return config
  },
  // @req NFR-008 — `next dev`'s on-demand-entries cache disposes a compiled
  // route after 60s of inactivity (Next's own default: maxInactiveAge, plus a
  // 5-route pagesBufferLength — see node_modules/next/dist/*/server/config-shared.js).
  // `tests/e2e/warmup.setup.js` compiles every route once, up front, on the
  // premise that "no test is the one that pays for a cold compile" — but a
  // route not revisited within that 60s window quietly falls back out of the
  // compiled cache and pays the cold-compile cost again at whatever moment a
  // test finally does touch it. In the full suite `/audit` is warmed only
  // once, anonymously, before any other spec runs, and is not visited again
  // (authenticated) until `navigation-reachability.spec.js`'s Platform search
  // case — minutes later, with dozens of other routes compiled in between —
  // so the default cache silently discards it before that test ever runs.
  // Extending the retention here keeps every route warm for the life of a
  // suite run (or an ordinary local dev session); it only affects `next dev`
  // and has no effect on `next build`/`next start`.
  onDemandEntries: {
    maxInactiveAge: 60 * 60 * 1000,
    // The app has 88 page routes today (tests/e2e/warmup-routes.js derives the
    // real count from src/app); this comfortably covers all of them
    // plus headroom, so nothing gets evicted purely for exceeding the buffer.
    pagesBufferLength: 200,
  },
  // `/line-oa/edge-connection` was renamed to `/line-oa/connections` when edge
  // execution was retired from LINE OA Studio. The old path is a page an owner may
  // have bookmarked, so it answers with a redirect rather than a 404. (Cited in
  // prose: a requirement id in this app-wide file would make every test that
  // loads the config count as evidence for it.)
  //
  // `permanent: false` (307) on purpose: a 308 is cached by the browser until the
  // user clears site data, so a permanent redirect to a path we might rename again
  // is a decision we could not take back from here.
  //
  // Baseline security headers. Conservative on purpose:
  //  * No Content-Security-Policy: a strict one breaks Next's inline bootstrap
  //    scripts, and a report-only one has no collector here, so it would be noise.
  //  * X-Frame-Options SAMEORIGIN, not DENY: the only iframe in the app (Knowledge
  //    Studio) embeds a *different* origin, so it is unaffected by our own response
  //    headers, but SAMEORIGIN keeps any same-origin embed working.
  //  * Permissions-Policy keeps the camera for our own origin: the asset scanner
  //    uses getUserMedia. Microphone, geolocation and payment are unused.
  //  * HSTS is ignored by browsers over plain HTTP, so it only bites behind the TLS
  //    tunnel the app is served through. No includeSubDomains / preload: neither is
  //    a decision this file can take back.
  //  * Referrer-Policy and nosniff skip `/api/` and `/oauth/`: file, citation,
  //    office-design, blob and Notion routes already set these (Notion's is the
  //    stricter `no-referrer`), and a second value would only fight theirs.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=15552000' },
        ],
      },
      {
        source: '/((?!api/|oauth/).*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
  // An unknown /api path must answer as an API (JSON 404), not with the HTML
  // not-found page. A *fallback* rewrite is consulted only after every route
  // handler, dynamic segment and static file has had its chance, so it can never
  // shadow an existing endpoint. Target: src/app/api/unknown-route/route.js.
  async rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [],
      fallback: [{ source: '/api/:path*', destination: '/api/unknown-route' }],
    }
  },
  async redirects() {
    return [
      { source: '/line-oa/edge-connection', destination: '/line-oa/connections', permanent: false },
    ]
  },
}

module.exports = nextConfig
