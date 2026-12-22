import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// @req FR-036, FR-038 — two defects found in the 2026-12-21 invite rehearsal.
// @spec SEC-001
// @tested tests/unit/team-invite-ui-polish.test.js
//
// Source-text assertions, the same style as project-wizard-preview-click.test.js:
// the failure modes are structural (where state lives, what a control is gated on),
// and a rendered test would pass either way if its fixture happened to be loaded.

const usersPage = readFileSync('src/app/(pm)/platform/users/page.jsx', 'utf8')
const teamPage = readFileSync('src/app/(pm)/projects/[projectId]/team/page.jsx', 'utf8')

describe('add-member confirmation survives the roster reload', () => {
  it('keeps the confirmation on the page, which does not unmount while it reloads', () => {
    expect(usersPage).toContain('function AddMemberCard({ added, onResult, onAdded })')
    expect(usersPage.match(/const \[added, setAdded\]/g)).toHaveLength(1)
    expect(usersPage).toMatch(/export default function UsersPermissionsPage\(\)[\s\S]*const \[added, setAdded\] = useState\(null\)/)
    expect(usersPage).toContain('<AddMemberCard added={added} onResult={setAdded} onAdded={users.reload} />')
  })
})

describe('team controls are shown only to someone the server would let use them', () => {
  it('gates the role picker, remove button and add form on canManage', () => {
    expect(teamPage).toContain('const canManage = mutable && Boolean(data.canManage)')
    // The picker sits behind the gate on an active row; an inactive row never
    // gets one, and its remove button sits behind the same gate.
    expect(teamPage).toContain(') : canManage && member.mutable ? (')
    expect(teamPage).toContain("{canManage && member.mutable && member.accessState !== 'REVOKED' && removeButton}")
    expect(teamPage).toContain('{canManage ? (')
  })
})
