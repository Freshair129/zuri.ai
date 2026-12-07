// @req FR-005, FR-009, FR-086 — Thai display labels cover every enum key that
// enums.js declares, without changing any stored value.
// @tested tests/unit/presentation-labels-th.test.js
import { describe, it, expect } from 'vitest'
import {
  EXECUTION_MODES, ITEM_SUBTYPES, WORK_STATUSES, PROJECT_STATUSES, WORKSTREAM_STATUSES,
  MILESTONE_STATUSES, GATE_STATUSES, GOAL_STATUSES, PROJECT_PRIORITIES, CONTAINER_STATUSES,
  DEPENDENCY_TYPES, DEPENDENCY_ENDPOINT_TYPES,
} from '@/lib/validation/enums'
import {
  STATUS_LABELS_TH, PRIORITY_LABELS_TH, WORK_ITEM_TYPE_LABELS_TH, MODE_LABELS_TH, MODE_FLOW_TH,
  statusLabelTh, workItemTypeLabelTh, modeLabelTh, priorityLabelTh,
  DEPENDENCY_TYPE_LABELS_TH, DEPENDENCY_ENDPOINT_LABELS_TH, dependencyTypeLabelTh, dependencyEndpointLabelTh,
} from '@/lib/presentation/labels-th'

const THAI = /[฀-๿]/

describe('Thai display label maps', () => {
  it('label every project/work/milestone/gate/goal status in enums.js', () => {
    const all = new Set([
      ...PROJECT_STATUSES, ...WORKSTREAM_STATUSES, ...WORK_STATUSES, ...MILESTONE_STATUSES,
      ...GATE_STATUSES, ...GOAL_STATUSES, ...CONTAINER_STATUSES,
    ])
    for (const key of all) expect(STATUS_LABELS_TH[key], key).toMatch(THAI)
  })

  it('label every priority, work-item type and execution mode', () => {
    for (const key of PROJECT_PRIORITIES) expect(PRIORITY_LABELS_TH[key], key).toMatch(THAI)
    for (const key of ITEM_SUBTYPES) expect(WORK_ITEM_TYPE_LABELS_TH[key], key).toMatch(THAI)
    for (const key of EXECUTION_MODES) {
      expect(MODE_LABELS_TH[key], key).toMatch(THAI)
      expect(MODE_FLOW_TH[key], key).toMatch(THAI)
    }
  })

  it('label every dependency type and endpoint type, falling back readably', () => {
    for (const key of DEPENDENCY_TYPES) expect(DEPENDENCY_TYPE_LABELS_TH[key], key).toMatch(THAI)
    for (const key of DEPENDENCY_ENDPOINT_TYPES) expect(DEPENDENCY_ENDPOINT_LABELS_TH[key], key).toMatch(THAI)
    expect(dependencyTypeLabelTh('BLOCKS')).toBe(DEPENDENCY_TYPE_LABELS_TH.BLOCKS)
    expect(dependencyEndpointLabelTh('FUTURE_TYPE')).toBe('future type')
  })

  it('never carry a key that enums.js does not declare', () => {
    const statuses = new Set([
      ...PROJECT_STATUSES, ...WORK_STATUSES, ...MILESTONE_STATUSES, ...GATE_STATUSES,
    ])
    for (const key of Object.keys(STATUS_LABELS_TH)) expect(statuses.has(key), key).toBe(true)
    for (const key of Object.keys(WORK_ITEM_TYPE_LABELS_TH)) expect(ITEM_SUBTYPES).toContain(key)
    for (const key of Object.keys(MODE_LABELS_TH)) expect(EXECUTION_MODES).toContain(key)
  })

  it('fall back to a readable form for an unknown key and to empty for nothing', () => {
    expect(statusLabelTh('SOME_NEW_STATUS')).toBe('some new status')
    expect(statusLabelTh(null)).toBe('')
    expect(workItemTypeLabelTh('FUTURE_TYPE')).toBe('future type')
    expect(priorityLabelTh('HIGH')).toBe('สูง')
    expect(modeLabelTh('B2B_SALES')).toBe('ขายองค์กร')
  })
})
