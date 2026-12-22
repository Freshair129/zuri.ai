'use client'

// @req FR-299 — the Business overview below 768px: what needs attention first,
//   the summary figures two per row, the domains, then the rest folded away.
// @req FR-060 — same data as the desktop page; this file only presents it.
// @spec ADR-125 D1, D4, D5, open item 1
// @tested tests/unit/overview-phone.test.js, tests/e2e/fr299-mobile-overview.spec.js

import { useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CalendarCheck, ChevronDown, ChevronRight, Flag, Gauge, ShieldAlert, Target } from 'lucide-react'
import { LoadFailure } from '@/components/phone/PhoneNotices'
import { LoadingCard } from '@/modules/project-manager/components/useApi'
import FirstRunChecklistCard from '@/modules/project-manager/components/FirstRunChecklistCard'
import { ATTENTION_PREVIEW, DOMAIN_PREVIEW, attentionRows, phoneChecklist } from '@/lib/overview-phone-view'

const ICONS = { gate: ShieldAlert, milestone: Flag, goal: Target, keyResult: Target, kpi: Gauge, session: CalendarCheck }
const TONE = {
  HIGH: 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]',
  MED: 'bg-[var(--warning-bg)] text-[var(--warning)]',
  INFO: 'bg-[var(--surface-mid)] text-muted',
}
const SEVERITY_TH = { HIGH: 'เร่งด่วน', MED: 'ควรดู', INFO: 'ทราบไว้' }
const STATUS = { WATCH: { label: 'ควรดู', pill: 'pill-review' }, ON_PLAN: { label: 'ตามแผน', pill: 'pill-active' } }

const listCard = 'divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-white px-3'
const rowClass = 'flex min-h-[56px] w-full items-center gap-3 py-2 text-left'
const moreClass = 'flex min-h-[48px] w-full items-center justify-center text-[13px] font-bold text-[var(--brand-dark)]'

function AttentionRow({ row, onSection }) {
  const Icon = ICONS[row.kind] || AlertTriangle
  const content = (
    <>
      <span className={`grid h-[36px] w-[36px] shrink-0 place-items-center rounded-xl ${TONE[row.severity]}`}><Icon size={18} aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-bold leading-snug"><span className="sr-only">{SEVERITY_TH[row.severity]}: </span>{row.title}</span>
        <span className="block truncate text-[12px] text-muted">{row.detail}</span>
      </span>
      {(row.href || row.section) && <ChevronRight size={16} aria-hidden className="shrink-0 text-muted" />}
    </>
  )
  if (row.href) return <Link href={row.href} className={rowClass}>{content}</Link>
  if (row.section) return <button type="button" className={rowClass} onClick={() => onSection(row.section)}>{content}</button>
  return <div className={rowClass}>{content}</div>
}

function Attention({ rows, strategyState, onSection }) {
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, ATTENTION_PREVIEW)
  return (
    <section aria-labelledby="overview-attention">
      <h2 id="overview-attention" className="mb-1.5 text-[14px] font-extrabold">เรื่องที่ต้องดูแล</h2>
      {rows.length > 0 && (
        <div className={listCard}>
          {shown.map((row) => <AttentionRow key={row.id} row={row} onSection={onSection} />)}
          {rows.length > ATTENTION_PREVIEW && (
            <button type="button" aria-expanded={all} className={moreClass} onClick={() => setAll((value) => !value)}>
              {all ? 'ย่อรายการ' : `ดูทั้งหมด ${rows.length} เรื่อง`}
            </button>
          )}
        </div>
      )}
      {strategyState.loading && <p role="status" className="mt-1.5 text-[12px] text-muted">กำลังตรวจแผนและตัวชี้วัด…</p>}
      {strategyState.error && (
        <div role="alert" className="mt-1.5 rounded-2xl border border-[var(--border)] bg-white p-3">
          <p className="text-[14px] font-bold">โหลดแผนธุรกิจและตัวชี้วัดไม่สำเร็จ</p>
          <p className="text-[12px] text-muted">รายการนี้อาจไม่ครบ</p>
          <button type="button" className="btn mt-2 w-full" onClick={strategyState.reload}>ลองใหม่</button>
        </div>
      )}
      {rows.length === 0 && !strategyState.loading && !strategyState.error && (
        <p className="rounded-2xl border border-[var(--border)] bg-white p-3 text-[13px] text-muted">ตอนนี้ไม่มีเรื่องที่ต้องดูแล</p>
      )}
    </section>
  )
}

function Figure({ label, value, warn }) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-white px-3 py-2.5">
      <dt className="text-[12px] text-muted">{label}</dt>
      <dd className={`text-[22px] font-extrabold leading-tight tabular-nums ${warn ? 'text-[var(--warning)]' : ''}`}>{value}</dd>
    </div>
  )
}

function Domains({ rows }) {
  const [all, setAll] = useState(false)
  if (!rows.length) return null
  const shown = all ? rows : rows.slice(0, DOMAIN_PREVIEW)
  return (
    <section aria-labelledby="overview-domains">
      <h2 id="overview-domains" className="mb-1.5 text-[14px] font-extrabold">ด้านของธุรกิจ</h2>
      <div className={listCard}>
        {shown.map((row) => (
          <Link key={row.key} href={row.path} className={rowClass}>
            <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{row.label}</span>
            {row.status && <span className={`pill ${STATUS[row.status].pill}`}>{STATUS[row.status].label}</span>}
            <ChevronRight size={16} aria-hidden className="shrink-0 text-muted" />
          </Link>
        ))}
        {rows.length > DOMAIN_PREVIEW && (
          <button type="button" aria-expanded={all} className={moreClass} onClick={() => setAll((value) => !value)}>
            {all ? 'ย่อรายการ' : `ดูทุกด้าน (${rows.length})`}
          </button>
        )}
      </div>
    </section>
  )
}

function EmptyBusiness({ isOwner, domain }) {
  const action = 'btn btn-primary mt-3 flex h-[48px] w-full items-center justify-center'
  return (
    <section className="rounded-2xl border border-[var(--border)] bg-white p-4 text-center">
      <h2 className="text-[16px] font-extrabold">ธุรกิจนี้ยังไม่มีข้อมูลให้สรุป</h2>
      <p className="mt-1 text-[13px] text-muted">
        {isOwner ? 'เริ่มจากสร้างโปรเจกต์แรก แล้วภาพรวมจะแสดงงานและเรื่องที่ต้องดูแล' : 'เจ้าของธุรกิจเป็นผู้สร้างโปรเจกต์ เมื่อมีข้อมูลแล้วจะแสดงที่หน้านี้'}
      </p>
      {isOwner && <Link href="/projects/new" className={action}>สร้างโปรเจกต์แรก</Link>}
      {!isOwner && domain && <Link href={domain.path} className={action}>ไปที่{domain.label}</Link>}
    </section>
  )
}

/**
 * `sections` are `{ key, title, content }`; content mounts only while open, so a
 * closed section reads and draws nothing.
 */
export default function PhoneOverview({
  dateLabel, loading, error, errorStatus, onRetry, strategyState, attention, canOpenProjects,
  figures, empty, isOwner, domainRows, checklist, sections,
}) {
  const [open, setOpen] = useState({})
  const openSection = (key) => {
    setOpen((value) => ({ ...value, [key]: true }))
    requestAnimationFrame(() => document.getElementById(`overview-${key}`)?.scrollIntoView({ block: 'start' }))
  }

  return (
    <div className="phone-overview space-y-3.5">
      <div>
        <p className="text-[12px] font-bold text-[var(--brand-dark)]">{dateLabel}</p>
        <h1 className="text-[20px] font-extrabold leading-tight">ภาพรวมธุรกิจ</h1>
      </div>
      {loading && <LoadingCard />}
      {!loading && error && <LoadFailure status={errorStatus} deniedTitle="คุณยังไม่มีสิทธิ์ดูภาพรวมของธุรกิจนี้" failedTitle="โหลดภาพรวมธุรกิจไม่สำเร็จ" onRetry={onRetry} homeHref="/businesses" homeLabel="เลือกธุรกิจอื่น" />}
      {!loading && !error && (
        <>
          {empty ? <EmptyBusiness isOwner={isOwner} domain={domainRows[0]} /> : (
            <>
              <Attention rows={attentionRows(attention, { canOpenProjects })} strategyState={strategyState} onSection={openSection} />
              <dl className="grid grid-cols-2 gap-2">
                {figures.map((figure) => <Figure key={figure.label} {...figure} />)}
              </dl>
            </>
          )}
          <Domains rows={domainRows} />
          <FirstRunChecklistCard checklist={phoneChecklist(checklist, { isOwner })} />
          <div className="space-y-2">
            {sections.map((section) => (
              <section key={section.key} id={`overview-${section.key}`}>
                <h2>
                  <button
                    type="button"
                    aria-expanded={Boolean(open[section.key])}
                    onClick={() => setOpen((value) => ({ ...value, [section.key]: !value[section.key] }))}
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-[var(--border)] bg-white px-3 text-left text-[14px] font-bold"
                  >
                    <span className="min-w-0 flex-1">{section.title}</span>
                    <ChevronDown size={16} aria-hidden className={`shrink-0 text-muted ${open[section.key] ? 'rotate-180' : ''}`} />
                  </button>
                </h2>
                {open[section.key] && <div className="mt-2 [&_.card]:mb-2">{section.content}</div>}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
