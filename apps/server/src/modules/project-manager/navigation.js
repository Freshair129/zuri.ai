import {
  BriefcaseBusiness,
  Columns3,
  FileText,
  Flag,
  GanttChartSquare,
  Layers,
  ListChecks,
  Map,
  Network,
  Rocket,
  Share2,
  Users,
} from 'lucide-react'

// @req FR-250 — Projects & Work presents six logical modules while retaining
// the existing Business and Project routes. This registry is presentation
// metadata only: grants, route guards, and API ownership remain unchanged.
// @req FR-251 — the existing Delivery Design module gains one read-only
// Execution Domains Project tab while its Business surfaces stay planned.
// @req FR-252 — the approved read-only Feature authority is reachable only
// from the authorized Project Delivery Design context.
// @req FR-305 — Delivery Governance is live at Business level (Project picker)
// and in a Project (reviews, release evidence, activity); Risks stays planned.
// @spec ADR-096, docs/architecture/project-manager-system/22-NAVIGATION-IMPLEMENTATION-BASELINE.md
// @tested tests/unit/fr250-navigation.test.js, tests/e2e/fr250-navigation.spec.js, tests/e2e/project-domain-view.spec.js, tests/e2e/project-feature-view.spec.js

const PROJECT_PREFIX = '/projects/'
const EXECUTION_MODES = new Set([
  'sprint',
  'migration',
  'b2b-sales',
  'b2c-campaign',
  'product-launch',
  'operations',
  'expansion',
])

export const PM_MODULES = [
  {
    id: 'module.project-management',
    label: 'การจัดการโปรเจกต์',
    status: 'CORE_LIVE',
    icon: BriefcaseBusiness,
    businessPath: '/projects',
    projectSuffix: '',
    businessTabs: [
      { id: 'pm.projects', label: 'โปรเจกต์', legacyBusinessId: 'b.dashboard', path: '/projects' },
    ],
    projectTabs: [
      { id: 'pm.project-overview', label: 'ภาพรวมโปรเจกต์', suffix: '' },
      { id: 'pm.inventory', label: 'สินค้าคงคลัง', suffix: '/inventory', readOnly: true },
    ],
  },
  {
    id: 'module.work-management',
    label: 'การจัดการงาน',
    status: 'CORE_LIVE',
    icon: ListChecks,
    businessPath: '/work',
    projectSuffix: '/structure',
    businessTabs: [
      { id: 'wm.all-work', label: 'งานทั้งหมด', legacyBusinessId: 'b.all-work', path: '/work' },
      { id: 'wm.execution', label: 'การดำเนินงาน', legacyBusinessId: 'b.execution', path: '/execution' },
      { id: 'wm.timeline', label: 'ไทม์ไลน์', legacyBusinessId: 'b.timeline', path: '/timeline' },
      { id: 'wm.dependencies', label: 'ความเชื่อมโยง', legacyBusinessId: 'b.dependencies', path: '/dependencies' },
      { id: 'wm.milestones', label: 'หมุดหมายและเกต', legacyBusinessId: 'b.milestones', path: '/milestones' },
    ],
    // The existing seven-view row is the only Work local view surface.
    projectTabs: [],
  },
  {
    id: 'module.delivery-design',
    label: 'การออกแบบการส่งมอบ',
    status: 'PLANNED_MODULE',
    icon: FileText,
    businessPath: null,
    // Project context can expose the read-only Execution Domains projection;
    // Business Delivery Design remains a planned, no-route module.
    projectSuffix: '/domain-view',
    businessTabs: [
      { id: 'dd.domains', label: 'โดเมน' },
      { id: 'dd.features', label: 'ฟีเจอร์' },
      { id: 'dd.requirements', label: 'ข้อกำหนด' },
      { id: 'dd.architecture', label: 'สถาปัตยกรรม' },
      { id: 'dd.api', label: 'API' },
      { id: 'dd.docs-decisions', label: 'เอกสารและการตัดสินใจ' },
    ],
    projectTabs: [
      { id: 'dd.domains', label: 'โดเมนการดำเนินงาน', suffix: '/domain-view', readOnly: true },
      { id: 'dd.features', label: 'ฟีเจอร์', suffix: '/feature-view', readOnly: true },
    ],
    plannedProjectTabs: [
      { id: 'dd.requirements', label: 'ข้อกำหนด' },
      { id: 'dd.architecture', label: 'สถาปัตยกรรม' },
      { id: 'dd.api', label: 'API' },
      { id: 'dd.docs-decisions', label: 'เอกสารและการตัดสินใจ' },
    ],
  },
  {
    id: 'module.resource-coordination',
    label: 'การประสานทรัพยากร',
    status: 'CORE_LIVE_WITH_PLANNED_WORKFORCE',
    icon: Users,
    businessPath: '/files',
    projectSuffix: '/team',
    businessTabs: [
      { id: 'rc.files', label: 'ไฟล์', legacyBusinessId: 'b.files', path: '/files' },
      { id: 'rc.repositories', label: 'คลังซอร์สโค้ด', legacyBusinessId: 'b.repositories', path: '/repositories' },
    ],
    plannedBusinessTabs: [
      { id: 'rc.resources', label: 'ทรัพยากร' },
      { id: 'rc.connections', label: 'การเชื่อมต่อที่ใช้' },
    ],
    projectTabs: [
      { id: 'rc.team', label: 'ทีม', suffix: '/team' },
      { id: 'rc.files', label: 'ไฟล์', suffix: '/files' },
      { id: 'rc.repositories', label: 'คลังซอร์สโค้ด', suffix: '/repositories' },
    ],
    plannedProjectTabs: [
      { id: 'rc.resources', label: 'ทรัพยากร' },
      { id: 'rc.connections', label: 'การเชื่อมต่อที่ใช้' },
    ],
  },
  {
    id: 'module.delivery-governance',
    label: 'ธรรมาภิบาลการส่งมอบ',
    status: 'CORE_LIVE_WITH_PLANNED_RISKS',
    icon: Network,
    businessPath: '/governance',
    projectSuffix: '/reviews',
    businessTabs: [],
    plannedBusinessTabs: [
      { id: 'dg.risks', label: 'ความเสี่ยง' },
    ],
    projectTabs: [
      { id: 'dg.reviews', label: 'การตรวจทาน', suffix: '/reviews' },
      { id: 'dg.test-release', label: 'หลักฐานทดสอบและปล่อยงาน', suffix: '/release-evidence', readOnly: true },
      { id: 'dg.activity', label: 'กิจกรรม', suffix: '/activity', readOnly: true },
    ],
    plannedProjectTabs: [
      { id: 'dg.risks', label: 'ความเสี่ยง' },
    ],
  },
  {
    id: 'module.agent-delivery',
    label: 'การส่งมอบด้วยเอเจนต์',
    status: 'PLANNED_MODULE',
    icon: Rocket,
    businessPath: null,
    projectSuffix: null,
    businessTabs: [
      { id: 'ad.command-center', label: 'ศูนย์บัญชาการ' },
      { id: 'ad.agents', label: 'เอเจนต์' },
      { id: 'ad.fleets', label: 'กลุ่มเอเจนต์' },
      { id: 'ad.workflows', label: 'ขั้นตอนอัตโนมัติ' },
    ],
    projectTabs: [],
  },
]

export const PM_SHARED_ACTIONS = {
  importPlan: {
    id: 'pm.import',
    label: 'นำเข้าแผนงาน',
    ownerModuleId: 'module.project-management',
    suffix: '/import',
    returnSuffix: '',
  },
}

export const PM_WORK_VIEWS = [
  { id: 'wm.roadmap', key: 'roadmap', label: 'แผนการดำเนินงาน', icon: Map, suffix: '/roadmap' },
  { id: 'wm.structure', key: 'structure', label: 'โครงสร้างงาน', icon: Layers, suffix: '/structure' },
  { id: 'wm.board', key: 'board', label: 'บอร์ด', icon: Columns3, suffix: '/board' },
  { id: 'wm.work-items', key: 'all-work', label: 'รายการงาน', icon: ListChecks, suffix: '/all-work' },
  { id: 'wm.schedule', key: 'timeline', label: 'ตารางเวลา', icon: GanttChartSquare, suffix: '/timeline' },
  { id: 'wm.milestones', key: 'milestones', label: 'หมุดหมาย', icon: Flag, suffix: '/milestones' },
  { id: 'wm.dependency-map', key: 'dependencies', label: 'แผนผังความเชื่อมโยง', icon: Share2, suffix: '/dependencies' },
]

// Complete-segment matching prevents `/projects/a` from claiming `/projects/ab`
// and prevents a route segment such as `/projects/a/not-a-project` from being
// mistaken for a known local surface.
export function pathMatches(base, pathname) {
  return pathname === base || pathname.startsWith(`${base}/`)
}

export function projectPath(projectId, suffix = '') {
  return `${PROJECT_PREFIX}${projectId}${suffix}`
}

export function projectIdFromPath(pathname) {
  const match = String(pathname || '').match(/^\/projects\/([^/]+)(?:\/|$)/)
  if (!match || match[1] === 'new') return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return null
  }
}

export function moduleForBusinessPath(pathname) {
  return PM_MODULES.find((module) => [module.businessPath, ...(module.businessTabs || []).map((tab) => tab.path)]
    .some((path) => path && pathMatches(path, pathname))) || null
}

export function moduleForProjectPath(pathname, projectId) {
  if (!projectId || !pathMatches(projectPath(projectId), pathname)) return null
  const relative = pathname.slice(projectPath(projectId).length)
  if (
    relative === ''
    || relative === '/inventory'
    || relative === '/import'
    || (relative.startsWith('/execution/') && EXECUTION_MODES.has(relative.slice('/execution/'.length)))
  ) {
    return PM_MODULES[0]
  }
  if (PM_WORK_VIEWS.some((view) => relative === view.suffix)) return PM_MODULES[1]
  const deliveryDesign = PM_MODULES.find((module) => module.id === 'module.delivery-design')
  if (deliveryDesign?.projectTabs.some((tab) => relative === tab.suffix)) return deliveryDesign
  const resources = PM_MODULES.find((module) => module.id === 'module.resource-coordination')
  if (resources?.projectTabs.some((tab) => relative === tab.suffix)) return resources
  const governance = PM_MODULES.find((module) => module.id === 'module.delivery-governance')
  if (governance?.projectTabs.some((tab) => relative === tab.suffix)) return governance
  return null
}

export function authorizedProjectFromScope(scope, projectId) {
  if (!projectId || !scope || scope.loaded === false || !Array.isArray(scope.projects)) return null
  const businessId = scope.shell?.activeBusinessId || scope.selection?.businessId || null
  if (!businessId) return null
  const project = scope.projects.find((candidate) => candidate.id === projectId)
  if (!project) return null
  if (project.businessId != null && project.businessId !== businessId) return null
  return project
}

export function projectActionPath(projectId, action = PM_SHARED_ACTIONS.importPlan) {
  return projectPath(projectId, action.suffix)
}
