'use client'

// @req FR-162 — Operations URLs preserve one scoped tab row and point to the
// aggregate/detail routes without inventing a second navigation layer.
// @spec SDD-089
// @tested tests/unit/marketing/marketing-operations-ui.test.js

export const OPERATIONS_TABS = Object.freeze([
  { key: 'intake', label: 'คำของาน' },
  { key: 'calendar', label: 'ปฏิทิน' },
  { key: 'approvals', label: 'การอนุมัติ' },
  { key: 'handoffs', label: 'การส่งมอบ' },
])

export const OPERATIONS_STATES = Object.freeze(['READY', 'EMPTY', 'PARTIAL', 'STALE', 'UNAVAILABLE', 'FORBIDDEN'])

export function operationsCollectionPath(businessId, tab = 'intake') {
  const params = new URLSearchParams({ businessId, tab })
  return `/api/growth/operations?${params.toString()}`
}

export function operationsPagePath(tab = 'intake', query = {}) {
  const params = new URLSearchParams({ tab, ...query })
  return `/growth/operations?${params.toString()}`
}

export function operationsIntakePath(id, businessId) {
  return `/api/growth/operations/intake/${encodeURIComponent(id)}?businessId=${encodeURIComponent(businessId)}`
}

export function operationsHandoffPath(id, businessId) {
  return `/api/growth/operations/handoffs/${encodeURIComponent(id)}?businessId=${encodeURIComponent(businessId)}`
}

export function intakePagePath(id) {
  return `/growth/operations/intake/${encodeURIComponent(id)}`
}

export function handoffPagePath(id) {
  return `/growth/operations/handoffs/${encodeURIComponent(id)}`
}

export function sectionFor(data, key) {
  return data?.sections?.[key] || { state: 'UNAVAILABLE', source: 'MARKETING_OPERATIONS', rows: [], warnings: ['ส่วนงานปฏิบัติการนี้ยังไม่พร้อมใช้งาน'], truncated: false }
}

export function formatOperationsDate(value) {
  if (!value) return 'ไม่มีวันที่'
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: 'numeric' }) : 'วันที่ไม่ถูกต้อง'
}
