'use client'

// @req FR-009 — renders one of the seven execution mode views, scoped to
// this Project (the project-scoped instance over the same neutral core
// model as the global route).
// @spec SDD-019, ADR-012 — `projectId` is the only thing that tells the shared
// view it is a drill-down inside `ProjectTabs`: it both selects this project's
// workstreams and turns on the breadcrumb back to the Project detail page that
// linked here. The global route passes none, and gets neither.
// @tested tests/unit/project-execution-backpath.test.js
import { useParams } from 'next/navigation'
import { MODE_SLUGS } from '@/lib/validation/enums'
import { EmptyState } from '@/components/ui'
import ExecutionModeView from '@/modules/project-manager/views/execution/ExecutionModeView'

export default function ProjectExecutionModePage() {
  const { projectId, mode } = useParams()
  const executionMode = MODE_SLUGS[mode]
  if (!executionMode) {
    return <EmptyState title="ไม่รู้จักรูปแบบการทำงานนี้" hint={`"${mode}" ไม่ใช่หนึ่งใน 7 รูปแบบการทำงานมาตรฐาน`} />
  }
  return <ExecutionModeView mode={executionMode} projectId={projectId} />
}
