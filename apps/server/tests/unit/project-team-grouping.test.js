// @req FR-089 — Project Team grouping controls respect Business scope and viewer manageability.
// @spec BR-018, ADR-037
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const apiMocks = vi.hoisted(() => ({ useFetch: vi.fn(), api: vi.fn() }))
const pageMocks = vi.hoisted(() => ({ useParams: vi.fn() }))
vi.mock('next/navigation', () => ({ useParams: pageMocks.useParams }))
vi.mock('@/modules/project-manager/components/useApi', () => ({
  api: apiMocks.api,
  LoadingCard: () => 'กำลังโหลดข้อมูล',
  useFetch: apiMocks.useFetch,
}))

import ProjectTeamGrouping, {
  getAvailablePeopleForTeam,
  getAvailableTeamsToAttach,
} from '@/modules/project-manager/components/ProjectTeamGrouping'
import ProjectTeamPage from '@/app/(pm)/projects/[projectId]/team/page'

globalThis.React = React

const render = (component, props) => renderToStaticMarkup(createElement(component, props))

describe('Project Team grouping helpers', () => {
  it('offers only active Business Teams not already attached to the Project', () => {
    const teams = [
      { id: 'attached', name: 'Attached', manageable: true },
      { id: 'available', name: 'Available', manageable: true },
      { id: 'archived', name: 'Archived', manageable: true, deletedAt: '2026-01-01T00:00:00.000Z' },
    ]

    expect(getAvailableTeamsToAttach(teams, [{ id: 'attached' }])).toEqual([
      { id: 'available', name: 'Available', manageable: true },
    ])
  })

  it('offers eligible Project Business or tenant-wide people once, excluding current Team members', () => {
    const businessPerson = { id: 'person-a', displayName: 'A', code: 'PER-A' }
    const tenantPerson = { id: 'person-b', displayName: 'B', code: 'PER-B' }
    const rows = [
      { personId: 'person-a', person: businessPerson },
      { personId: 'person-b', person: tenantPerson },
      { personId: 'person-a', person: businessPerson },
    ]

    expect(getAvailablePeopleForTeam(rows, [{ personId: 'person-b' }])).toEqual([businessPerson])
  })
})

describe('Project Team grouping controls', () => {
  beforeEach(() => {
    apiMocks.api.mockReset()
    apiMocks.useFetch.mockImplementation((path) => {
      if (path === '/api/projects/project-a/teams') {
        return {
          data: {
            projectId: 'project-a',
            businessId: 'business-a',
            manageable: false,
            teams: [{ id: 'team-a', code: 'TEAM-A', name: 'ทีมเอ', businessId: 'business-a' }],
          },
          loading: false,
          error: null,
          requestKey: 'project-a',
          reload: vi.fn(),
        }
      }
      if (path === '/api/projects/shared-project/teams') {
        return { data: null, loading: false, error: 'Project not found', errorStatus: 404, requestKey: 'shared-project', reload: vi.fn() }
      }
      if (path === '/api/teams?businessId=business-a') {
        return {
          data: [{ id: 'team-a', code: 'TEAM-A', name: 'ทีมเอ', businessId: 'business-a', memberCount: 2, manageable: false }],
          loading: false,
          error: null,
          requestKey: 'business-a',
          reload: vi.fn(),
        }
      }
      return { data: null, loading: false, error: null, reload: vi.fn() }
    })
  })

  it('shows the grants-nothing note and no write controls to a non-manageable viewer', () => {
    const html = render(ProjectTeamGrouping, {
      projectId: 'project-a',
      businessId: 'business-a',
      projectMembers: [],
    })

    expect(html).toContain('ทีมเป็นการจัดกลุ่ม ไม่ได้ให้สิทธิ์เข้าถึง')
    expect(html).toContain('ทีมที่ดูแลโปรเจกต์นี้')
    expect(html).toContain('ทีมเอ')
    expect(html).not.toContain('ทีมของธุรกิจ')
    expect(html).not.toContain('เชื่อมทีม')
    expect(html).not.toContain('ถอดทีม')
    expect(html).not.toContain('สร้างทีม')
    expect(html).not.toContain('เปลี่ยนชื่อ')
    expect(html).not.toContain('เก็บเข้าคลัง')
    expect(html).not.toContain('เพิ่มคนเข้าทีม')
    expect(html).not.toContain('นำออกจากทีม')
    expect(html).not.toContain('<button')
    expect(html).not.toContain('<form')
    expect(html).not.toContain('aria-label="เชื่อมทีมกับโปรเจกต์"')
    expect(html).not.toContain('aria-label="เปลี่ยนชื่อทีม ทีมเอ"')
    expect(html).not.toContain('aria-label="เก็บทีม ทีมเอ เข้าคลัง"')
  })

  it('renders shared Projects as unavailable without showing a page error', () => {
    const html = render(ProjectTeamGrouping, {
      projectId: 'shared-project',
      businessId: null,
      projectMembers: [],
    })

    expect(html).toContain('ใช้ไม่ได้กับโปรเจกต์ที่ใช้ร่วมกัน')
    expect(html).not.toContain('role="alert"')
  })

  it('shows the existing shared-Project team 404 when the Project has no Business', () => {
    pageMocks.useParams.mockReturnValue({ projectId: 'shared-project' })
    apiMocks.useFetch.mockImplementation((path) => {
      if (path === '/api/projects/shared-project') {
        return {
          data: { id: 'shared-project', code: 'PRJ-SHARED', name: 'Shared', businessId: null, workspace: { businessId: null } },
          loading: false,
          error: null,
          requestKey: path,
          reload: vi.fn(),
        }
      }
      if (path === '/api/projects/shared-project/team') {
        return { data: null, loading: false, error: 'Project not found', errorStatus: 404, requestKey: 'shared-project', reload: vi.fn() }
      }
      return { data: null, loading: false, error: null, reload: vi.fn() }
    })

    const html = render(ProjectTeamPage, {})

    expect(html).toContain('Project not found')
    expect(html).toContain('role="alert"')
    expect(html).not.toContain('ทีมเป็นการจัดกลุ่ม ไม่ได้ให้สิทธิ์เข้าถึง')
    expect(html).not.toContain('ส่วนนี้ใช้ไม่ได้กับโปรเจกต์ที่ใช้ร่วมกัน')
  })
})
