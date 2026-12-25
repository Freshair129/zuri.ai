'use client'

import { useState } from 'react'
import Link from 'next/link'
import { formatDateTh } from '@/lib/presentation/format-th'
import { SATISFIED_GATE_STATUSES } from '@/lib/validation/enums'
import { EmptyState } from '@/components/ui'

// @req FR-302 — review queue. @req FR-303 — release evidence from gates.
// @req FR-304 — activity feed. @req FR-305 — the Business-level Project picker.
// @spec ADR-096, ADR-103 — presentation only; the server decides every right.
// @tested tests/unit/delivery-governance-ui.test.js

const APPROVAL_STATE = {
  PENDING: ['รอตรวจ', 'pill-review'],
  APPROVED: ['อนุมัติแล้ว', 'pill-active'],
  CONSUMED: ['ใช้สิทธิ์แล้ว', 'pill-active'],
  REJECTED: ['ไม่อนุมัติ', 'pill-blocked'],
  REVOKED: ['ถูกเพิกถอน', 'pill-blocked'],
  EXPIRED: ['หมดอายุ', 'pill-done'],
  SUPERSEDED: ['ถูกแทนที่', 'pill-done'],
}
const ACTION_CLASS = {
  PROJECT_WRITE: 'แก้ข้อมูลโปรเจกต์',
  EXTERNAL_MESSAGE: 'ส่งข้อความภายนอก',
  SPEND: 'ใช้เงิน',
  CREDENTIAL_CHANGE: 'เปลี่ยนข้อมูลเข้าระบบ',
  MERGE: 'รวมโค้ด',
  DEPLOY: 'ปล่อยใช้งาน',
  DESTRUCTIVE: 'ลบหรือทำลายข้อมูล',
}
const GATE_STATE = {
  PASSED: ['ผ่าน', 'pill-active'],
  WAIVED: ['ยกเว้น', 'pill-done'],
  OPEN: ['เปิดอยู่', 'pill-review'],
  BLOCKED: ['ติดขัด', 'pill-blocked'],
}
const RECORD_TYPE = {
  PROJECT: 'โปรเจกต์',
  WORKSTREAM: 'เวิร์กสตรีม',
  WORK_CONTAINER: 'กลุ่มงาน',
  WORK_ITEM: 'งาน',
  MILESTONE: 'หมุดหมาย',
  GATE: 'ด่าน',
  DEPENDENCY: 'ความเชื่อมโยง',
  PROJECT_FILE: 'ไฟล์',
  FILE_ASSET: 'ไฟล์',
  EXECUTION_RUN: 'รอบดำเนินการ',
  PROJECT_APPROVAL_REQUEST: 'คำขออนุมัติ',
}
const ACTION = {
  CREATED: 'สร้าง',
  UPDATED: 'อัปเดต',
  DELETED: 'ลบ',
  ARCHIVED: 'เก็บถาวร',
  RESTORED: 'กู้คืน',
  STATUS_CHANGED: 'เปลี่ยนสถานะ',
  EXECUTION_STEP_SUCCEEDED: 'ขั้นตอนสำเร็จ',
  EXECUTION_STEP_SKIPPED: 'ข้ามขั้นตอน',
  EXECUTION_STEP_FAILED: 'ขั้นตอนล้มเหลว',
  PLAN_IMPORTED: 'นำเข้าแผนงาน',
  PLAN_DELTA_COMMITTED: 'ยืนยันการเปลี่ยนแผน',
  TEAM_MEMBER_ADDED: 'เพิ่มสมาชิกทีม',
  TEAM_ROLE_CHANGED: 'เปลี่ยนบทบาทสมาชิกทีม',
  TEAM_MEMBER_REMOVED: 'นำสมาชิกออกจากทีม',
  MISSION_SUBMITTED: 'ส่งภารกิจ',
  RELINKED: 'เชื่อมไฟล์อีกครั้ง',
  REVEALED: 'เปิดเผยไฟล์',
  PM_APPROVAL_PENDING: 'ขออนุมัติ',
  PM_APPROVAL_APPROVED: 'อนุมัติ',
  PM_APPROVAL_REJECTED: 'ไม่อนุมัติ',
  PM_APPROVAL_EXPIRED: 'คำขอหมดอายุ',
  PM_APPROVAL_REVOKED: 'เพิกถอนคำขอ',
  PM_APPROVAL_SUPERSEDED: 'แทนที่คำขอ',
  PM_APPROVAL_CONSUMED: 'ใช้สิทธิ์อนุมัติ',
}
export const recordTypeLabel = (type) => RECORD_TYPE[type] || String(type).replace(/_/g, ' ')
const actionLabel = (action) => ACTION[action] || String(action).replace(/_/g, ' ')
const when = (value) => formatDateTh(value, { withTime: true })

function Pill({ entry, fallback }) {
  const [label, tone] = entry || [fallback, 'pill-done']
  return <span className={`pill ${tone}`}>{label}</span>
}

function text(value) {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/** Free-form recorded values. Only http(s) text ever becomes a link. */
function Facts({ values }) {
  const entries = Object.entries(values || {})
  if (!entries.length) return null
  return (
    <dl className="mt-1 space-y-0.5 text-xs">
      {entries.map(([key, value]) => {
        const shown = text(value)
        return (
          <div key={key} className="flex gap-2">
            <dt className="shrink-0 text-muted">{key}</dt>
            <dd className="min-w-0 break-words">
              {/^https?:\/\//i.test(shown)
                ? <a className="underline" href={shown} target="_blank" rel="noreferrer noopener">{shown}</a>
                : shown}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

function Decision({ approval, busy, onDecide }) {
  const [choice, setChoice] = useState(null)
  const [reason, setReason] = useState('')
  const button = 'btn min-h-[44px] flex-1 justify-center'
  if (!choice) {
    return (
      <div className="flex gap-2">
        <button type="button" className={button} onClick={() => setChoice('REJECT')}>ไม่อนุมัติ</button>
        <button type="button" className={`${button} btn-primary`} onClick={() => setChoice('APPROVE')}>อนุมัติ</button>
      </div>
    )
  }
  const rejecting = choice === 'REJECT'
  return (
    <div className="space-y-2">
      {rejecting && (
        <textarea
          aria-label="เหตุผลที่ไม่อนุมัติ"
          placeholder="เหตุผลที่ไม่อนุมัติ"
          maxLength={500}
          className="w-full rounded-lg border border-[var(--border)] p-2 text-sm"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      )}
      <div className="flex gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => setChoice(null)}>ยกเลิก</button>
        <button
          type="button"
          className={`${button} btn-primary`}
          disabled={busy || (rejecting && !reason.trim())}
          onClick={() => onDecide(approval, choice, reason.trim())}
        >
          {rejecting ? 'ยืนยันไม่อนุมัติ' : 'ยืนยันอนุมัติ'}
        </button>
      </div>
    </div>
  )
}

export function ReviewQueue({ approvals, busyIds, onDecide }) {
  if (!approvals.length) {
    return <EmptyState title="ยังไม่มีคำขอตรวจทาน" hint="ยังไม่มีขั้นตอนใดส่งคำขออนุมัติเข้ามาในโปรเจกต์นี้" />
  }
  return (
    <ul className="space-y-2">
      {approvals.map((approval) => (
        <li key={approval.approvalRequestId} className="card grid gap-3 p-3 md:grid-cols-[minmax(0,1fr)_240px]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Pill entry={APPROVAL_STATE[approval.state]} fallback={approval.state} />
              <span className="text-sm font-bold">{ACTION_CLASS[approval.actionClass] || approval.actionClass}</span>
            </div>
            <p className="mt-1 text-xs text-muted">
              {`ผู้ขอ ${approval.requestedByName || 'ไม่ทราบชื่อ'} · ขอเมื่อ ${when(approval.requestedAt)}`}
              {approval.state === 'PENDING' && ` · หมดอายุ ${when(approval.expiresAt)}`}
            </p>
            {approval.commitSha && <p className="text-xs text-muted">commit {approval.commitSha.slice(0, 7)}</p>}
            <Facts values={approval.payloadSummary} />
            <Facts values={approval.expectedEffects} />
            {approval.decidedAt && (
              <p className="mt-1 text-xs text-muted">{`โดย ${approval.decidedByName || 'ไม่ทราบชื่อ'} · ${when(approval.decidedAt)}`}</p>
            )}
            {approval.decisionReason && <p className="text-xs text-muted">เหตุผล: {approval.decisionReason}</p>}
          </div>
          <div className="self-center">
            {approval.canDecide && <Decision approval={approval} busy={Boolean(busyIds?.has(approval.approvalRequestId))} onDecide={onDecide} />}
            {approval.state === 'PENDING' && !approval.canDecide && (
              <p className="text-xs text-muted">{approval.ownRequest ? 'คุณเป็นผู้ขอเอง ต้องให้คนอื่นอนุมัติ' : 'คุณไม่มีสิทธิ์ตรวจคำขอนี้'}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

export function ReleaseEvidence({ gates }) {
  if (!gates.length) {
    return <EmptyState title="ยังไม่มีด่านตรวจ" hint="เพิ่มด่านที่หน้า “หมุดหมาย” ของโปรเจกต์ แล้วบันทึกหลักฐานไว้กับด่าน" />
  }
  const required = gates.filter((gate) => gate.required)
  const passed = required.filter((gate) => SATISFIED_GATE_STATUSES.includes(gate.status)).length
  const open = required.length - passed
  return (
    <div className="space-y-2">
      <div className="card flex items-center justify-between gap-2 p-3">
        <div>
          <p className="text-sm font-bold">{`ด่านบังคับผ่าน ${passed} จาก ${required.length}`}</p>
          <p className="text-xs text-muted">{open ? 'ยังมีด่านบังคับค้างอยู่' : 'ไม่มีด่านบังคับค้าง'}</p>
        </div>
        {open > 0 && <span className="pill pill-blocked">{`ค้าง ${open}`}</span>}
      </div>
      <ul className="space-y-2">
        {gates.map((gate) => (
          <li key={gate.id} className="card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Pill entry={GATE_STATE[gate.status]} fallback={gate.status} />
              {gate.required && <span className="pill pill-done">บังคับ</span>}
              {gate.targetAt && <span className="ml-auto text-xs text-muted">กำหนด {formatDateTh(gate.targetAt)}</span>}
            </div>
            <p className="mt-1 text-sm font-bold">{gate.title}</p>
            {Object.keys(gate.evidence || {}).length
              ? <Facts values={gate.evidence} />
              : <p className="text-xs text-muted">ยังไม่มีหลักฐาน</p>}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function ActivityFeed({ events }) {
  if (!events.length) return <EmptyState title="ยังไม่มีกิจกรรม" />
  return (
    <ul className="card divide-y divide-[var(--border)] px-3">
      {events.map((event) => (
        <li key={event.id} className="py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="min-w-0 break-words text-sm">
              <b>{actionLabel(event.action)}</b> · {recordTypeLabel(event.entityType)}
            </p>
            <time className="shrink-0 text-xs text-muted" dateTime={event.occurredAt}>{when(event.occurredAt)}</time>
          </div>
          <p className="break-words text-xs text-muted">
            {[event.entityType === 'PROJECT_APPROVAL_REQUEST' ? ACTION_CLASS[event.title] || event.title : event.title, event.actorName || (event.actorType === 'LOCAL_USER' ? 'ผู้ใช้' : 'ระบบ')].filter(Boolean).join(' · ')}
          </p>
        </li>
      ))}
    </ul>
  )
}

export function ProjectPicker({ projects }) {
  if (!projects.length) return <EmptyState title="ยังไม่มีโปรเจกต์" />
  return (
    <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
      {projects.map((project) => (
        <li key={project.id}>
          <Link href={`/projects/${project.id}/reviews`} className="card block h-full p-3 hover:border-[var(--brand)]">
            <p className="text-sm font-bold">{project.name}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
              <span className={`pill ${project.pendingReviews ? 'pill-review' : 'pill-done'}`}>
                {project.pendingReviews ? `รอตรวจ ${project.pendingReviews}` : 'ไม่มีรายการรอ'}
              </span>
              <span>
                {!project.requiredGates ? 'ยังไม่มีด่านบังคับ'
                  : project.openRequiredGates ? `ด่านบังคับค้าง ${project.openRequiredGates}` : 'ด่านบังคับครบ'}
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}
