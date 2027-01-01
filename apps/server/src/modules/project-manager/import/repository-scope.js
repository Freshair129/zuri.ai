// @req FR-073 — which existing Repository a plan import may update and link
// @spec SEC-001, SEC-008
// @tested tests/integration/plan-import-repository-scope.test.js
import { ownsBusiness } from '@/modules/identity/viewer-authority'

/**
 * `Repository.code` is unique across the installation, so finding a row by code
 * says nothing about who it belongs to. Allowed: the target Business's own
 * Repository; one of another Business the caller has authority over; and an
 * older row with no Business whose every link is inside the target Business.
 */
export async function canImportRepository(db, repository, businessId, viewer) {
  if (!businessId) return false
  if (repository.businessId === businessId) return true
  if (repository.businessId) {
    if (viewer?.isApiAccess !== true) return ownsBusiness(viewer, repository.businessId)
    const owner = await db.business.findUnique({ where: { id: repository.businessId }, select: { tenantId: true } })
    return Boolean(viewer.tenantId) && owner?.tenantId === viewer.tenantId
  }
  // Projects are read separately: the bundle preview's in-memory database cannot
  // follow a relation to a Project that only exists in the preview.
  const links = await db.projectRepository.findMany({ where: { repoId: repository.id }, select: { projectId: true } })
  const projectIds = [...new Set(links.map((link) => link.projectId))]
  if (projectIds.length === 0) return false
  const projects = await db.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, businessId: true } })
  return projects.length === projectIds.length && projects.every((project) => project.businessId === businessId)
}
