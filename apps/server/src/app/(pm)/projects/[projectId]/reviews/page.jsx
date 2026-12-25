'use client'

// @req FR-302 — one Project's review queue; decisions use the FR-272 route.
// @spec ADR-103
// @tested tests/unit/delivery-governance-ui.test.js
import { useState } from 'react'
import { useParams } from 'next/navigation'
import { ErrorState, PageHeader, TruncationNotice } from '@/components/ui'
import { api, LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { ReviewQueue } from '@/modules/project-manager/views/governance/GovernanceViews'

export default function ProjectReviewsPage() {
  const { projectId } = useParams()
  const base = `/api/projects/${encodeURIComponent(projectId)}`
  const { data, error, reload } = useFetch(`${base}/approvals`)
  const [busyIds, setBusyIds] = useState(() => new Set())
  const [failure, setFailure] = useState(null)

  const decide = async (approval, decision, reason) => {
    const id = approval.approvalRequestId
    setBusyIds((current) => new Set(current).add(id))
    setFailure(null)
    try {
      await api(`${base}/execution-runs/${encodeURIComponent(approval.executionRunId)}/approvals/${encodeURIComponent(approval.approvalRequestId)}/decision`, {
        method: 'POST',
        body: { decision, ...(reason ? { reason } : {}) },
      })
    } catch (err) {
      setFailure(err.message)
    } finally {
      await reload()
      setBusyIds((current) => new Set([...current].filter((value) => value !== id)))
    }
  }

  return (
    <div>
      <PageHeader title="การตรวจทาน" />
      {failure && <p role="alert" className="mb-2 text-xs" style={{ color: 'var(--danger)' }}>{failure}</p>}
      {error ? <ErrorState detail={error} retry={reload} />
        : !data ? <LoadingCard />
          : (
            <>
              {data.truncated && <TruncationNotice shown={data.approvals.length} limit={data.limit} noun="คำขอ" />}
              <ReviewQueue approvals={data.approvals} busyIds={busyIds} onDecide={decide} />
            </>
          )}
    </div>
  )
}
