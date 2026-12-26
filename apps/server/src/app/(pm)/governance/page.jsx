'use client'

// @req FR-305 — pick a Project to open its Delivery Governance views.
// @spec ADR-096
// @tested tests/unit/delivery-governance-ui.test.js
import { EmptyState, ErrorState, PageHeader } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { ProjectPicker } from '@/modules/project-manager/views/governance/GovernanceViews'

export default function GovernancePage() {
  const scope = useScope()
  const businessId = scope.shell?.activeBusinessId || scope.selection?.businessId || null
  const path = businessId ? `/api/projects/governance-overview?businessId=${encodeURIComponent(businessId)}` : null
  const { data, loading, error, reload } = useFetch(path)

  if (!scope.loaded) {
    return (
      <div>
        <PageHeader title="ธรรมาภิบาลการส่งมอบ" subtitle="เลือกโปรเจกต์เพื่อดูการตรวจทาน หลักฐานปล่อยงาน และกิจกรรม" />
        <LoadingCard />
      </div>
    )
  }

  if (!businessId) {
    return (
      <div>
        <PageHeader title="ธรรมาภิบาลการส่งมอบ" subtitle="เลือกโปรเจกต์เพื่อดูการตรวจทาน หลักฐานปล่อยงาน และกิจกรรม" />
        <EmptyState title="เลือกธุรกิจก่อน" hint="เลือกธุรกิจจากตัวเลือกด้านบนเพื่อดูรายการโปรเจกต์" />
      </div>
    )
  }

  return (
    <div>
      <PageHeader title="ธรรมาภิบาลการส่งมอบ" subtitle="เลือกโปรเจกต์เพื่อดูการตรวจทาน หลักฐานปล่อยงาน และกิจกรรม" />
      {error ? <ErrorState detail={error} retry={reload} />
        : loading || !data ? <LoadingCard />
          : <ProjectPicker projects={data.projects} />}
    </div>
  )
}
