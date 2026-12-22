// @req FR-060 — Business Home first-run checklist: a new Business owner lands on
// an empty-looking dashboard, so this derives "what to do first" from counts the
// page already holds.
// @spec SDD-033 — a PURE, non-owning projection: no I/O, nothing persisted, no
// write path. A count that could not be read (undefined/null/NaN) OMITS its step
// rather than guessing, so a viewer without access to a domain never sees a
// step they cannot complete or verify.
// @tested tests/unit/first-run-checklist.test.js

const isCount = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0

const STEP_DEFS = [
  {
    id: 'create-project',
    label: 'สร้างโปรเจกต์แรก',
    hint: 'เริ่มวางแผนและติดตามงานของธุรกิจ',
    href: '/projects/new',
    count: (c) => c.projectCount,
    done: (n) => n >= 1,
  },
  {
    id: 'add-product',
    label: 'เพิ่มสินค้าในคลัง',
    hint: 'เพิ่มสินค้าหรือ SKU แรกเพื่อเริ่มจัดการสต็อก',
    href: '/inventory',
    count: (c) => c.productCount,
    done: (n) => n >= 1,
  },
  {
    id: 'connect-line',
    label: 'เชื่อมต่อ LINE OA',
    hint: 'รับข้อความลูกค้าและสั่งงานผ่าน LINE',
    href: '/line-oa/connections',
    count: (c) => c.lineAccountCount,
    done: (n) => n >= 1,
  },
  {
    id: 'invite-teammate',
    label: 'เชิญเพื่อนร่วมทีม',
    hint: 'เพิ่มสมาชิกให้ช่วยดูแลธุรกิจนี้',
    href: '/platform/users',
    count: (c) => c.memberCount,
    // The owner is themself one member; a teammate means more than one.
    done: (n) => n >= 2,
  },
]

/**
 * Members with access to one Business, counting the viewer once. HR people
 * records are not members, so they do not complete the invite step, and nor
 * does a row the roster states is not ACTIVE (revoked, suspended, expired).
 */
export function countBusinessMembers(memberships, { businessId, viewerId }) {
  if (!Array.isArray(memberships)) return undefined
  const others = memberships.filter((m) => m.businessId === businessId && m.personId !== viewerId
    && (!m.accessState || m.accessState === 'ACTIVE'))
  return 1 + new Set(others.map((m) => m.personId)).size
}

/**
 * @param {{projectCount?:number, productCount?:number, lineAccountCount?:number, memberCount?:number}} counts
 * @returns {{steps: Array<{id,label,hint,href,done:boolean}>, doneCount:number, total:number, visible:boolean}}
 */
export function buildFirstRunChecklist(counts = {}) {
  const input = counts || {}
  const steps = STEP_DEFS
    .map((def) => ({ def, n: def.count(input) }))
    .filter(({ n }) => isCount(n))
    .map(({ def, n }) => ({ id: def.id, label: def.label, hint: def.hint, href: def.href, done: def.done(n) }))
  const doneCount = steps.filter((s) => s.done).length
  return { steps, doneCount, total: steps.length, visible: steps.length > 0 && doneCount < steps.length }
}
