import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PM_MODULES, moduleForBusinessPath, moduleForProjectPath, projectPath } from '@/modules/project-manager/navigation'
import {
  ActivityFeed,
  ProjectPicker,
  ReleaseEvidence,
  ReviewQueue,
} from '@/modules/project-manager/views/governance/GovernanceViews'

// @req FR-302, FR-303, FR-304, FR-305 — what each Delivery Governance view
// shows, and that Risks stays planned.
// @spec ADR-096
// @tested tests/unit/delivery-governance-ui.test.js

globalThis.React = React

const render = (component, props) => renderToStaticMarkup(createElement(component, props))

const approval = (over = {}) => ({
  approvalRequestId: 'a1', executionRunId: 'r1', actionClass: 'MERGE', state: 'PENDING', commitSha: 'abc1234def',
  payloadSummary: { change: 'merge checkout' }, expectedEffects: { files: 4 }, requestedByName: 'ผู้ขอ',
  requestedAt: '2026-12-25T01:00:00.000Z', expiresAt: '2026-12-25T02:00:00.000Z', decidedByName: null,
  decidedAt: null, decisionReason: null, ownRequest: false, canDecide: true, ...over,
})

describe('Delivery Governance navigation', () => {
  const governance = PM_MODULES.find((module) => module.id === 'module.delivery-governance')

  it('opens the Project picker at Business level and three tabs inside a Project', () => {
    expect(governance).toMatchObject({ businessPath: '/governance', projectSuffix: '/reviews' })
    expect(governance.status).not.toBe('PLANNED_MODULE')
    expect(moduleForBusinessPath('/governance')?.id).toBe(governance.id)
    for (const suffix of ['/reviews', '/release-evidence', '/activity']) {
      expect(moduleForProjectPath(projectPath('p1', suffix), 'p1')?.id, suffix).toBe(governance.id)
    }
  })

  it('keeps Risks planned with no route', () => {
    expect(governance.plannedProjectTabs.map((tab) => tab.id)).toEqual(['dg.risks'])
    expect(governance.projectTabs.map((tab) => tab.id)).toEqual(['dg.reviews', 'dg.test-release', 'dg.activity'])
  })
})

describe('Delivery Governance views', () => {
  it('offers a decision only where this viewer may decide', () => {
    expect(render(ReviewQueue, { approvals: [approval()] })).toContain('อนุมัติ</button>')
    const own = render(ReviewQueue, { approvals: [approval({ ownRequest: true, canDecide: false })] })
    expect(own).not.toContain('<button')
    expect(own).toContain('ต้องให้คนอื่นอนุมัติ')
    const closed = render(ReviewQueue, { approvals: [approval({ state: 'EXPIRED', canDecide: false })] })
    expect(closed).not.toContain('<button')
    expect(closed).toContain('หมดอายุ')
  })

  it('says plainly that nothing has asked for a review yet', () => {
    expect(render(ReviewQueue, { approvals: [] })).toContain('ยังไม่มีขั้นตอนใดส่งคำขออนุมัติ')
  })

  it('counts passed and waived required gates and shows recorded evidence', () => {
    const gate = (id, status, required, evidence = {}) => ({ id, title: `gate ${id}`, status, required, evidence, targetAt: null })
    const html = render(ReleaseEvidence, { gates: [
      gate('1', 'PASSED', true, { test: '214/214', report: 'https://example.test/r' }),
      gate('2', 'WAIVED', true), gate('3', 'BLOCKED', true), gate('4', 'OPEN', false),
    ] })
    expect(html).toContain('ด่านบังคับผ่าน 2 จาก 3')
    expect(html).toContain('214/214')
    expect(html).toContain('href="https://example.test/r"')
    expect(html).toContain('ยังไม่มีหลักฐาน')
  })

  it('never turns non-web evidence into a link', () => {
    const html = render(ReleaseEvidence, { gates: [{ id: '1', title: 'g', status: 'OPEN', required: true, evidence: { x: 'javascript:alert(1)' }, targetAt: null }] })
    expect(html).not.toContain('href=')
  })

  it('labels activity in Thai with its record and actor', () => {
    const html = render(ActivityFeed, { events: [
      { id: 'e1', occurredAt: '2026-12-25T01:00:00.000Z', action: 'CREATED', entityType: 'WORK_ITEM', entityId: 'w', title: 'จัดชั้นวาง', actorType: 'LOCAL_USER', actorName: 'สมชาย' },
    ] })
    for (const text of ['สร้าง', 'งาน', 'จัดชั้นวาง', 'สมชาย']) expect(html).toContain(text)
  })

  it('never shows a stored action class or import code where Thai exists', () => {
    const html = render(ActivityFeed, { events: [
      { id: 'e1', occurredAt: '2026-12-25T01:00:00.000Z', action: 'PLAN_IMPORTED', entityType: 'PROJECT', entityId: 'p', title: 'ร้าน', actorType: 'SYSTEM', actorName: null },
      { id: 'e2', occurredAt: '2026-12-25T01:00:00.000Z', action: 'PM_APPROVAL_PENDING', entityType: 'PROJECT_APPROVAL_REQUEST', entityId: 'a', title: 'DEPLOY', actorType: 'SYSTEM', actorName: null },
    ] })
    expect(html).toContain('นำเข้าแผนงาน')
    expect(html).toContain('ปล่อยใช้งาน')
    expect(html).not.toContain('DEPLOY')
    expect(html).not.toContain('PLAN IMPORTED')
  })

  it('links each Project of the picker to its reviews', () => {
    const html = render(ProjectPicker, { projects: [{ id: 'p1', name: 'เปิดสาขา', pendingReviews: 2, requiredGates: 3, openRequiredGates: 1 }] })
    expect(html).toContain('href="/projects/p1/reviews"')
    expect(html).toContain('รอตรวจ 2')
    expect(html).toContain('ด่านบังคับค้าง 1')
  })
})
