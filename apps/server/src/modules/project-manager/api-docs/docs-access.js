import { NextResponse } from 'next/server'
import { resolveRequestViewer } from '@/modules/identity/request-viewer'
import { resolveApiAccessViewer } from '@/modules/identity/api-access-auth'

// @req FR-019, FR-106 — one access rule for the JSON contract and its readable
// page, so the two can never disagree about who may read them.
// @spec SEC-006 — exact loopback hosts need no session; every other request must
// resolve a trusted identity (a session, or an Enterprise API access key).
// @tested tests/unit/public-read-route-auth.test.js, tests/integration/enterprise-api-auth.test.js

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])

export function isLoopbackHost(hostname) {
  return LOOPBACK_HOSTS.has(hostname.replace(/^\[|\]$/g, ''))
}

/** Returns a refusal response, or null when the caller may read the contract. */
export async function refuseUnlessMayReadDocs(request) {
  const url = new URL(request.url)
  if (isLoopbackHost(url.hostname)) return null
  const keyViewer = await resolveApiAccessViewer(request)
  if (keyViewer) return null
  try {
    await resolveRequestViewer(request)
  } catch (error) {
    return NextResponse.json(
      { error: error?.message || 'AUTH_REQUIRED' },
      { status: Number(error?.status) || 500 },
    )
  }
  return null
}
