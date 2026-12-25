'use client'

// @req FR-303 — release evidence is the Project's gates, read-only.
// @spec ADR-096
// @tested tests/unit/delivery-governance-ui.test.js
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { ErrorState, PageHeader } from '@/components/ui'
import { LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { ReleaseEvidence } from '@/modules/project-manager/views/governance/GovernanceViews'

export default function ProjectReleaseEvidencePage() {
  const { projectId } = useParams()
  const { data, error, reload } = useFetch(`/api/milestones?projectId=${encodeURIComponent(projectId)}`)

  return (
    <div>
      <PageHeader title="หลักฐานทดสอบและปล่อยงาน" subtitle="มาจากด่านตรวจ (Gate) ของโปรเจกต์" />
      {error ? <ErrorState detail={error} retry={reload} />
        : !data ? <LoadingCard />
          : <ReleaseEvidence gates={data.gates} />}
      <Link href={`/projects/${projectId}/milestones`} className="mt-3 inline-flex min-h-[44px] items-center text-xs font-semibold underline">
        แก้ไขด่านที่หน้าหมุดหมาย
      </Link>
    </div>
  )
}
