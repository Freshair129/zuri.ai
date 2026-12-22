// @req FR-299 — the Business overview below 768px: attention rows, domain rows,
//   the empty, failure and no-permission states.
// @req FR-060
// @spec ADR-125 D4, open item 1
// @tested tests/unit/overview-phone.test.js
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import PhoneOverview from '@/modules/project-manager/components/phone/PhoneOverview'
import { DOMAINS } from '@/config/domains'
import { buildBusinessHomeReadModel } from '@/modules/business/application/business-home-read-model'
import { attentionRows, isEmptyBusiness, overviewDateTh, overviewDomainRows, phoneChecklist } from '@/lib/overview-phone-view'

globalThis.React = React

vi.mock('next/link', async () => {
  const { createElement } = await import('react')
  return { default: ({ href, children, ...rest }) => createElement('a', { href, ...rest }, children) }
})

const NOW = new Date('2026-12-22T03:00:00Z').getTime()
const project = {
  id: 'p1', code: 'PRJ-1', name: 'เปิดสาขา 2',
  gates: [{ id: 'g1', title: 'ตรวจรับงานตกแต่ง', required: true, status: 'OPEN', targetAt: '2026-12-01T00:00:00Z' }],
  milestones: [],
}
const strategy = {
  roadmaps: [{ horizons: [{ goals: [{ id: 'go1', title: 'ขยายสาขา', status: 'PLANNED', projects: [], keyResults: [] }] }] }],
  kpis: [{ kpis: [{ id: 'k1', name: 'ยอดขาย', perspective: 'FINANCIAL', resultStatus: 'BAD' }] }],
  wigExecution: { overdueSessions: [{ id: 's1', weekStartAt: '2026-12-07T00:00:00Z', missingSteps: [] }] },
}
const home = buildBusinessHomeReadModel({ projects: [project], strategy, domains: DOMAINS, now: NOW })

const html = (extra = {}) => renderToStaticMarkup(createElement(PhoneOverview, {
  dateLabel: 'อังคาร 22 ธ.ค.', loading: false, error: null, onRetry: () => {}, strategyState: { loading: false, error: null },
  attention: home.attention, canOpenProjects: true, figures: [{ label: 'กลุ่มงาน', value: 5 }], empty: false, isOwner: true,
  domainRows: [], checklist: null, sections: [], ...extra,
}))

describe('overview phone rules', () => {
  it('writes the Bangkok date the way the design does', () => {
    expect(overviewDateTh(new Date('2026-12-21T20:00:00Z'))).toBe('อังคาร 22 ธ.ค.')
  })

  it('keeps one row per read-model item and never links a row to this page', () => {
    const rows = attentionRows(home.attention, { canOpenProjects: true })
    expect(rows).toHaveLength(home.attention.length)
    const byKind = Object.fromEntries(rows.map((row) => [row.kind, row]))
    expect(byKind.gate).toMatchObject({ title: 'ด่านตรวจที่ต้องผ่านเลยกำหนด', detail: 'ตรวจรับงานตกแต่ง · เปิดสาขา 2', href: '/projects/p1', section: null })
    expect(byKind.goal).toMatchObject({ href: null, section: 'plan' })
    expect(byKind.kpi).toMatchObject({ href: null, section: 'kpi' })
    expect(byKind.session).toMatchObject({ href: null, section: 'wig' })
    expect(attentionRows(home.attention).find((row) => row.kind === 'gate')).toMatchObject({ href: null, section: null })
  })

  it('lists only granted domains, and gives a status to Projects & Work alone', () => {
    const rows = overviewDomainRows({ grantedKeys: ['projects', 'inventory', 'commerce'], health: home.health, attention: home.attention })
    expect(rows.map((row) => [row.key, row.status])).toEqual([['commerce', null], ['inventory', null], ['projects', 'WATCH']])
    expect(overviewDomainRows({ grantedKeys: ['projects'], health: home.health, attention: [] })[0].status).toBe('ON_PLAN')
    expect(overviewDomainRows({ grantedKeys: [], health: home.health, attention: [] })).toEqual([])
  })

  it('counts a Business as empty only when both reads answered with nothing', () => {
    const nothing = { projects: [], strategy: { roadmaps: [], kpis: [{ kpis: [] }] }, attention: [] }
    expect(isEmptyBusiness(nothing)).toBe(true)
    expect(isEmptyBusiness({ ...nothing, strategy: null })).toBe(false)
    expect(isEmptyBusiness({ ...nothing, projects: [project] })).toBe(false)
    expect(isEmptyBusiness({ ...nothing, strategy })).toBe(false)
  })

  it('drops the create-project step for a viewer who does not own the Business', () => {
    const checklist = { visible: true, total: 2, doneCount: 0, steps: [{ id: 'create-project', done: false }, { id: 'add-product', done: false }] }
    expect(phoneChecklist(checklist, { isOwner: true })).toBe(checklist)
    expect(phoneChecklist(checklist, { isOwner: false })).toMatchObject({ total: 1, doneCount: 0, visible: true })
  })
})

describe('overview phone states', () => {
  it('previews three attention rows and keeps the rest one press away', () => {
    const markup = html()
    expect(markup).toContain(`ดูทั้งหมด ${home.attention.length} เรื่อง`)
    expect(markup).not.toContain('การชำระรอตรวจ')
    expect(markup).not.toContain('สินค้าต่ำกว่าขั้นต่ำ')
  })

  it('does not claim nothing needs attention while the strategy read failed', () => {
    const markup = html({ attention: [], strategyState: { loading: false, error: 'boom', reload: () => {} } })
    expect(markup).toContain('รายการนี้อาจไม่ครบ')
    expect(markup).not.toContain('ตอนนี้ไม่มีเรื่องที่ต้องดูแล')
  })

  it('gives an empty Business one next step and no figures', () => {
    const owner = html({ empty: true, attention: [] })
    expect(owner).toContain('href="/projects/new"')
    expect(owner).not.toContain('<dl')
    expect(owner).not.toContain('เรื่องที่ต้องดูแล</h2>')
    const member = html({ empty: true, isOwner: false, domainRows: [{ key: 'commerce', label: 'x', path: '/commerce', status: null }] })
    expect(member).not.toContain('/projects/new')
    expect(member.match(/btn-primary/g)).toHaveLength(1)
  })

  it('separates no permission from a failed load', () => {
    const denied = html({ error: 'Business not found', errorStatus: 404 })
    expect(denied).toContain('คุณยังไม่มีสิทธิ์ดูภาพรวมของธุรกิจนี้')
    expect(denied).toContain('href="/businesses"')
    expect(denied).not.toContain('<dl')
    const failed = html({ error: 'x', errorStatus: 500 })
    expect(failed).toContain('โหลดภาพรวมธุรกิจไม่สำเร็จ')
    expect(failed).toContain('ลองใหม่')
  })
})
