'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { Archive } from 'lucide-react'
import { PageHeader, Card, SectionTitle, StatusPill, EmptyState, ErrorState } from '@/components/ui'
import { SLUG_BY_MODE } from '@/lib/validation/enums'
import { modeLabelTh } from '@/lib/presentation/labels-th'
import { useFetch, api, LoadingCard } from '@/modules/project-manager/components/useApi'
import ProgressExplain from '@/modules/project-manager/components/ProgressExplain'
import WorkstreamModal from '@/modules/project-manager/components/WorkstreamModal'
import ProjectModal from '@/modules/project-manager/components/ProjectModal'

// @req FR-043 - Project context is Business-owned; schema Workspace is shown as Space metadata.
// @spec ADR-014, SDD-021
// @tested tests/unit/project-business-context.test.js

export default function ProjectDetailPage() {
  const { projectId } = useParams()
  const [wsModal, setWsModal] = useState(false)
  const [editWs, setEditWs] = useState(null)
  const [editProject, setEditProject] = useState(false)
  const project = useFetch(`/api/projects/${projectId}`)
  const progress = useFetch(`/api/progress/project/${projectId}`)

  if (project.loading) return <LoadingCard />
  if (project.error) return <ErrorState detail={project.error} retry={project.reload} />
  const p = project.data
  if (!p) {
    return (
      <EmptyState
        title="ไม่พบโปรเจกต์ที่ต้องการ"
        hint="โปรเจกต์นี้อาจถูกลบหรือย้ายไปแล้ว"
        action={<Link href="/projects" className="btn btn-primary">ดูโปรเจกต์ทั้งหมด</Link>}
      />
    )
  }

  const reloadAll = () => {
    project.reload()
    progress.reload()
  }

  return (
    <div>
      <PageHeader
        eyebrow={`${p.business?.name || 'โปรเจกต์ร่วม'} · โปรเจกต์และงาน`}
        title={p.name}
        subtitle={p.description || 'ยังไม่มีคำอธิบาย'}
        actions={
          <>
            <StatusPill status={p.status} />
            <button type="button" className="btn" onClick={() => setEditProject(true)}>แก้ไข</button>
            <button
              type="button"
              className="btn flex items-center gap-1"
              onClick={async () => {
                if (window.confirm(`เก็บถาวร “${p.name}” ใช่หรือไม่?`)) {
                  await api(`/api/projects/${p.id}`, { method: 'DELETE' })
                  window.location.href = '/projects'
                }
              }}
            >
              <Archive size={12} aria-hidden /> เก็บถาวร
            </button>
          </>
        }
      />

      <Card warm className="mb-4">
        <SectionTitle caption="รวมความคืบหน้าของทุกกลุ่มงานตามน้ำหนัก (กด “อธิบาย” เพื่อดูวิธีคำนวณ)">ความคืบหน้าโปรเจกต์</SectionTitle>
        {progress.loading ? (
          <p className="text-xs text-muted">กำลังคำนวณ…</p>
        ) : progress.error ? (
          <p className="text-xs" style={{ color: 'var(--danger)' }}>{progress.error}</p>
        ) : (
          <ProgressExplain result={{ ...progress.data, evidence: { strategy: 'WEIGHTED_ROLLUP', formula: progress.data.formula, totalWeight: progress.data.totalWeight } }} />
        )}
      </Card>

      <div className="mb-3 flex items-center justify-between">
        <SectionTitle caption="แต่ละกลุ่มงานมีรูปแบบการทำงานและวิธีวัดความคืบหน้าของตัวเอง">กลุ่มงาน</SectionTitle>
      </div>
      {(p.workstreams || []).length === 0 ? (
        <EmptyState title="ยังไม่มีกลุ่มงาน" hint="นำเข้าแผนงานเพื่อแตกเป้าหมายนี้เป็นกลุ่มงานตามรูปแบบการทำงาน" />
      ) : (
        <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
          {(progress.data?.workstreams || p.workstreams).map((ws) => (
            <Card key={ws.workstreamId || ws.id}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold">{ws.name}</p>
                  <p className="mt-0.5 text-[10px] text-muted">{modeLabelTh(ws.executionMode)} · น้ำหนัก {ws.progressWeight}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Link
                    className="btn px-2 py-1 text-[10px]"
                    href={`/projects/${p.id}/execution/${SLUG_BY_MODE[ws.executionMode]}`}
                  >
                    เปิดดู
                  </Link>
                  <button
                    type="button"
                    className="btn px-2 py-1 text-[10px]"
                    onClick={() => {
                      const raw = p.workstreams.find((w) => w.id === (ws.workstreamId || ws.id))
                      setEditWs(raw)
                      setWsModal(true)
                    }}
                  >
                    แก้ไข
                  </button>
                </div>
              </div>
              <div className="mt-3">
                {ws.percent != null ? (
                  <ProgressExplain result={ws} compact />
                ) : (
                  <p className="text-[10px] text-muted">กำลังรอคำนวณความคืบหน้า…</p>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {wsModal && (
        <WorkstreamModal
          open={wsModal}
          onClose={() => {
            setWsModal(false)
            setEditWs(null)
          }}
          projectId={p.id}
          workstream={editWs}
          onSaved={reloadAll}
        />
      )}
      {editProject && (
        <ProjectModal open={editProject} onClose={() => setEditProject(false)} project={p} onSaved={reloadAll} />
      )}
    </div>
  )
}
