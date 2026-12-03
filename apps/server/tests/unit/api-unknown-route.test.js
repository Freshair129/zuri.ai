import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DELETE, GET, OPTIONS, PATCH, POST, PUT } from '@/app/api/unknown-route/route'

// @req FR-044 — an unknown /api path answers with a JSON 404 `{ error, code }`
//   instead of the HTML not-found page; existing endpoint contracts are untouched.
// @spec ADR-015, SDD-022
// @tested tests/unit/api-unknown-route.test.js, tests/e2e/entry-demo-polish.spec.js

const require = createRequire(import.meta.url)

describe('unknown /api route handler', () => {
  it.each([['GET', GET], ['POST', POST], ['PUT', PUT], ['PATCH', PATCH], ['DELETE', DELETE], ['OPTIONS', OPTIONS]])(
    '%s answers 404 with the JSON NOT_FOUND shape and is never cached',
    async (_method, handler) => {
      const response = await handler(new Request('http://localhost/api/does/not/exist'))
      expect(response.status).toBe(404)
      expect(response.headers.get('content-type')).toContain('application/json')
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.json()).toEqual({ error: 'Not found', code: 'NOT_FOUND' })
    },
  )
})

describe('next.config.js unknown /api wiring', () => {
  const config = require('../../next.config.js')

  it('rewrites unclaimed /api paths to the handler as a FALLBACK, so no real route can be shadowed', async () => {
    const rewrites = await config.rewrites()
    // beforeFiles/afterFiles would run ahead of dynamic route handlers; only
    // `fallback` is consulted after every route has failed to match.
    expect(rewrites.beforeFiles).toEqual([])
    expect(rewrites.afterFiles).toEqual([])
    expect(rewrites.fallback).toEqual([{ source: '/api/:path*', destination: '/api/unknown-route' }])
  })

  it('points at a route handler that exists', () => {
    expect(existsSync(resolve(process.cwd(), 'src/app/api/unknown-route/route.js'))).toBe(true)
  })
})
