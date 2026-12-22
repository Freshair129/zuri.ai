// @req FR-299 — the arithmetic behind the phone board and work list.
// @req FR-063 — every status stays reachable, one at a time.
// @tested tests/unit/work-board-phone.test.js
import { describe, expect, it } from 'vitest'
import { WORK_STATUSES } from '@/lib/validation/enums'
import { defaultBoardStatus, groupByStream, rowsForChip, statusCounts, stepStatus, swipeStep } from '@/lib/work-board-view'

const item = (id, status, stream) => ({ id, status, workstream: stream })

describe('phone board', () => {
  it('counts every status, including the empty ones', () => {
    const counts = statusCounts([item(1, 'DONE'), item(2, 'DONE'), item(3, 'CANCELLED'), item(4, 'UNKNOWN')])
    expect(Object.keys(counts)).toEqual([...WORK_STATUSES])
    expect(counts).toMatchObject({ DONE: 2, CANCELLED: 1, PLANNED: 0 })
  })

  it('opens on work in progress, else the first status with work', () => {
    expect(defaultBoardStatus(statusCounts([item(1, 'PLANNED'), item(2, 'IN_PROGRESS')]))).toBe('IN_PROGRESS')
    expect(defaultBoardStatus(statusCounts([item(1, 'DONE')]))).toBe('DONE')
    expect(defaultBoardStatus(statusCounts([]))).toBe('IN_PROGRESS')
  })

  it('steps through all statuses and stops at both ends', () => {
    let status = WORK_STATUSES[0]
    const seen = [status]
    for (let i = 0; i < WORK_STATUSES.length + 2; i += 1) { status = stepStatus(status, 1); seen.push(status) }
    expect(new Set(seen)).toEqual(new Set(WORK_STATUSES))
    expect(status).toBe(WORK_STATUSES.at(-1))
    expect(stepStatus(WORK_STATUSES[0], -1)).toBe(WORK_STATUSES[0])
  })

  it('reads a horizontal drag only', () => {
    expect(swipeStep(-80, 10)).toBe(1)
    expect(swipeStep(80, -10)).toBe(-1)
    expect(swipeStep(30, 0)).toBe(0)
    expect(swipeStep(-80, 70)).toBe(0)
  })
})

describe('phone work list', () => {
  const rows = [item(1, 'PLANNED'), item(2, 'BLOCKED'), item(3, 'REVIEW'), item(4, 'DONE'), item(5, 'CANCELLED')]

  it('filters by the shortcut chips, and none shows everything', () => {
    expect(rowsForChip(rows, 'unfinished').map((r) => r.id)).toEqual([1, 2, 3])
    expect(rowsForChip(rows, 'blocked').map((r) => r.id)).toEqual([2])
    expect(rowsForChip(rows, 'review').map((r) => r.id)).toEqual([3])
    expect(rowsForChip(rows, null)).toHaveLength(5)
  })

  it('groups by stream, naming the project only across projects', () => {
    const a = { id: 'a', name: 'ตกแต่ง', project: { name: 'สาขา 2' } }
    const list = [item(1, 'PLANNED', a), item(2, 'PLANNED', null), item(3, 'DONE', a)]
    expect(groupByStream(list).map((g) => [g.label, g.items.length])).toEqual([['ตกแต่ง', 2], ['ไม่มีกลุ่มงาน', 1]])
    expect(groupByStream(list, { withProject: true })[0].label).toBe('สาขา 2 · ตกแต่ง')
  })
})
