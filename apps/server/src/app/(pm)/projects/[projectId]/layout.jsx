'use client'

import { useParams, usePathname } from 'next/navigation'
import ProjectTabs from '@/modules/project-manager/components/ProjectTabs'
import { authorizedProjectFromScope, moduleForProjectPath } from '@/modules/project-manager/navigation'
import { useScope } from '@/context/ScopeContext'

// @req FR-250 — Project module selection uses complete route segments and the
// already authorized scope inventory; a URL parameter or persisted selection
// never grants access to a Project.
// @req FR-039, FR-043 — BusinessShellGuard remains the authorization boundary.
// @spec ADR-096, SDD-018
// @tested tests/unit/project-work-route.test.js, tests/unit/project-execution-backpath.test.js
export default function ProjectLayout({ children }) {
  const pathname = usePathname()
  const { projectId } = useParams()
  const scope = useScope()
  const authorizedProject = authorizedProjectFromScope(scope, projectId)
  const activeModule = moduleForProjectPath(pathname, projectId)

  return (
    <div>
      {/* @req FR-299 — the board and work list draw their own phone header. */}
      <div className={/\/(board|all-work)$/.test(pathname) ? 'max-md:hidden' : undefined}>
        <ProjectTabs
          projectId={projectId}
          activeModule={activeModule}
          authorizedProject={authorizedProject}
        />
      </div>
      {children}
    </div>
  )
}
