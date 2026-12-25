'use client'

// @req FR-304 — one Project's activity feed.
// @spec SEC-008
// @tested tests/unit/delivery-governance-ui.test.js
import { useState } from 'react'
import { useParams } from 'next/navigation'
import { ErrorState, PageHeader } from '@/components/ui'
import { LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { ActivityFeed, recordTypeLabel } from '@/modules/project-manager/views/governance/GovernanceViews'

export default function ProjectActivityPage() {
  const { projectId } = useParams()
  const [entityType, setEntityType] = useState('')
  const [page, setPage] = useState(1)
  const query = new URLSearchParams({ page: String(page), ...(entityType ? { entityType } : {}) })
  const { data, error, reload } = useFetch(`/api/projects/${encodeURIComponent(projectId)}/activity?${query}`)
  const pageButton = 'btn min-h-[44px]'

  return (
    <div>
      <PageHeader title="กิจกรรม" />
      {error ? <ErrorState detail={error} retry={reload} />
        : !data ? <LoadingCard />
          : (
            <>
              <select
                aria-label="ประเภทรายการ"
                className="mb-3 min-h-[44px] rounded-lg border border-[var(--border)] bg-white px-3 text-sm"
                value={entityType}
                onChange={(event) => { setEntityType(event.target.value); setPage(1) }}
              >
                <option value="">ทุกประเภท</option>
                {data.entityTypes.map((type) => <option key={type} value={type}>{recordTypeLabel(type)}</option>)}
              </select>
              <ActivityFeed events={data.events} />
              {(page > 1 || data.hasMore) && (
                <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
                  <button type="button" className={pageButton} disabled={page === 1} onClick={() => setPage(page - 1)}>ใหม่กว่า</button>
                  <span>{`หน้า ${data.page} · ทั้งหมด ${data.total} รายการ`}</span>
                  <button type="button" className={pageButton} disabled={!data.hasMore} onClick={() => setPage(page + 1)}>เก่ากว่า</button>
                </div>
              )}
            </>
          )}
    </div>
  )
}
