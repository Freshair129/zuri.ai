'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { ErrorState } from '@/components/ui'
import ProjectNotFound from '@/components/layouts/ProjectNotFound'
import { useScope } from '@/context/ScopeContext'
import { useFetch, LoadingCard } from '@/modules/project-manager/components/useApi'
import { resolveBusinessShellDecision } from '@/lib/business-shell-guard'
import { SESSION_UNAVAILABLE_DETAIL_TH, SESSION_UNAVAILABLE_TITLE_TH } from '@/lib/viewer-failure'
import PosLockScreen from '@/modules/identity/ui/PosLockScreen'
import { SESSION_CHANGED_EVENT } from '@/lib/pos-lock-client'

// @req FR-044 — final BusinessShell chrome mounts only after viewer/business
// routing state is resolved.
// @req FR-046 — a SESSION_UNAVAILABLE decision renders a retry state instead
// of redirecting to /login like AUTH_REQUIRED (D1-journey-states-tests-docs-01).
// @req FR-301 — reloading a locked counter shows the lock screen; the shell stays
// mounted while the viewer reloads for the next person.
// @spec ADR-015, ADR-127, SDD-022, SDD-115 — guard states redirect before AppShell render.
// @tested tests/unit/business-shell-guard.test.js, tests/unit/entry-routing-boundary.test.js, tests/unit/viewer-failure.test.js

function Redirecting({ destination }) {
  return <LoadingCard label="กำลังพาไปยังหน้าที่ถูกต้อง…" />
}

export default function BusinessShellGuard({ children }) {
  const pathname = usePathname()
  const router = useRouter()
  const scope = useScope()
  const viewer = useFetch('/api/viewer')
  const decision = resolveBusinessShellDecision({
    pathname,
    scopeLoaded: scope.loaded,
    viewerLoading: viewer.loading && !viewer.data,
    // A mounted page is covered by AppShell's lock overlay, never unmounted.
    viewerError: viewer.error === 'SESSION_LOCKED' && viewer.data ? null : viewer.error,
    selection: scope.selection,
    businesses: scope.businesses,
    projects: scope.projects,
    viewer: viewer.data,
  })

  useEffect(() => {
    if (decision.redirect && pathname !== decision.redirect) {
      router.replace(decision.redirect)
    }
  }, [decision.redirect, pathname, router])

  // The person at the counter changed: reload who this is and what they see.
  const reloadViewer = viewer.reload
  const refreshScope = scope.refresh
  useEffect(() => {
    const onChange = () => { reloadViewer(); refreshScope() }
    window.addEventListener(SESSION_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(SESSION_CHANGED_EVENT, onChange)
  }, [reloadViewer, refreshScope])

  const counterToSelect = decision.state === 'SELECT_COUNTER' ? decision.businessId : null
  const selectScope = scope.select
  useEffect(() => {
    if (counterToSelect) selectScope({ businessId: counterToSelect })
  }, [counterToSelect, selectScope])

  if (decision.state === 'BYPASS') return children
  if (decision.state === 'SESSION_LOCKED') return <PosLockScreen onUnlocked={() => window.location.assign('/commerce/pos')} />
  if (decision.state === 'LOADING') return <LoadingCard />
  if (decision.state === 'SESSION_UNAVAILABLE') {
    return (
      <ErrorState
        title={SESSION_UNAVAILABLE_TITLE_TH}
        detail={SESSION_UNAVAILABLE_DETAIL_TH}
        retry={viewer.reload}
      />
    )
  }
  if (decision.redirect) return <Redirecting destination={decision.redirect} />
  if (decision.state === 'NOT_FOUND') {
    return <ProjectNotFound />
  }
  if (decision.state !== 'READY') return <LoadingCard />

  return children
}
