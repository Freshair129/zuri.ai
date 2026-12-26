'use client'

import { useState } from 'react'
import Link from 'next/link'
import { PageHeader, Card, SectionTitle, Field } from '@/components/ui'
import { MODE_LABELS, MODE_DEFAULT_STRATEGY } from '@/lib/validation/enums'
import { useScope } from '@/context/ScopeContext'
import { businessHasCapability } from '@/lib/business-capabilities'
import { api, useFetch } from '@/modules/project-manager/components/useApi'
import { isInstallationOperator } from '@/modules/identity/viewer-authority'
import RestaurantModulesCard from '@/modules/booking/components/RestaurantModulesCard'

/**
 * Developer database commands — rendered only in a development build.
 *
 * This card used to ship unconditionally, captioned "Reset and reseed the local
 * SQLite database" and offering `npm run db:reset` as something that "drops all
 * local data". On the production deployment both statements were false: it runs
 * against Supabase Postgres, and `requireProductionDatabaseUrl` in src/lib/db.js
 * refuses to start otherwise. So an operator read a reassurance about *local*
 * data next to the one command that would drop the production database.
 *
 * The wording was not the defect — presenting developer tooling in a shipped
 * console was. `process.env.NODE_ENV` is replaced at build time in the client
 * bundle, so the production image never carries this card at all rather than
 * carrying it behind a runtime check that could be wrong.
 *
 * The remaining caption says "development database" and not "SQLite": what a
 * developer points DATABASE_URL at is their business, and naming the engine
 * here would be a claim of the same kind that was just removed.
 */
function DataUtilitiesCard() {
  if (process.env.NODE_ENV === 'production') return null
  return (
    <Card>
      <SectionTitle caption="Reset and reseed your development database from the terminal">Data utilities</SectionTitle>
      <p className="mb-2 text-[11px] text-muted">Idempotent sample data seed (safe to re-run):</p>
      <code className="block rounded-lg bg-[#1F2937] p-2.5 text-[10px] text-[#D9E0E8]">npm run db:seed</code>
      <p className="mb-2 mt-3 text-[11px] text-muted">Full reset — drops every row in the database this checkout is configured against, then reseeds:</p>
      <code className="block rounded-lg bg-[#1F2937] p-2.5 text-[10px] text-[#D9E0E8]">npm run db:reset</code>
    </Card>
  )
}

// @req FR-074 — this form names no Workspace: the server places the new
// Business in the one the caller owns. When it cannot — the caller owns none,
// or owns several — it says which, and these lines say where to go instead of
// showing the refusal code. The codes themselves are asserted in
// tests/integration/fr074-portfolio-placement.test.js; this copy is not.
const ADD_BUSINESS_REFUSALS = {
  WORKSPACE_REQUIRED: 'คุณยังไม่มี Workspace ของตัวเอง กรุณาสร้าง Workspace ที่หน้า "ห้องรอ" (/waiting-room) ก่อน แล้วจึงเพิ่มธุรกิจ',
  PORTFOLIO_REQUIRED: 'คุณเป็นเจ้าของมากกว่าหนึ่ง Workspace กรุณาเพิ่มธุรกิจจากหน้า Workspace (/workspace-home) เพื่อเลือกว่าจะอยู่ใน Workspace ใด',
}

// @req FR-020 — the A → B transition lives here: the word "เครือ" appears for
// the first time when the owner adds a second business.
// @tested tests/e2e/smoke.spec.js, tests/integration/adaptive-shell.test.js
function AddBusinessCard({ scope }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState(null)
  const [error, setError] = useState(null)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setCreated(null)
    try {
      const result = await api('/api/scope', {
        method: 'POST',
        body: { entity: 'businessInGroup', data: { name: name.trim(), code: code.trim() || undefined } },
      })
      setCreated(result)
      setName('')
      setCode('')
      await scope.refresh()
      scope.select({ businessId: result.business.id })
    } catch (err) {
      setError(ADD_BUSINESS_REFUSALS[err.message] || err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <SectionTitle caption="ธุรกิจใหม่จะแยกข้อมูลออกจากธุรกิจเดิมโดยอัตโนมัติ พร้อม workspace เริ่มต้นให้ 1 อัน">
        เพิ่มธุรกิจใหม่ในเครือของคุณ
      </SectionTitle>
      <form onSubmit={submit}>
        <Field label="ชื่อธุรกิจ">
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="เช่น ครัวกลาง"
            aria-label="ชื่อธุรกิจใหม่"
          />
        </Field>
        <Field label="รหัสย่อ (ถ้าเว้นว่าง ระบบตั้งให้)" hint="ตัวอักษรอังกฤษ/ตัวเลข เช่น BUS-KITCHEN">
          <input
            className="input"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="BUS-…"
            aria-label="รหัสธุรกิจใหม่"
          />
        </Field>
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
          {busy ? 'กำลังสร้าง…' : 'เพิ่มธุรกิจ'}
        </button>
      </form>
      {error && (
        <p className="mt-2 rounded-lg px-2 py-1 text-[10px]" role="alert" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
          {error}
        </p>
      )}
      {created && (
        <p className="mt-2 text-[11px]">
          สร้าง <b>{created.business.name}</b> ({created.business.code}) แล้ว — workspace เริ่มต้น{' '}
          <b>{created.workspace.code}</b> · สลับธุรกิจได้จากมุมซ้ายบน
        </p>
      )}
    </Card>
  )
}

// @req FR-105 — an installation operator's one entry point into Platform
// Control from inside the BusinessShell; nobody else sees it.
// @req FR-075 — visibility is gated on the exact same `isInstallationOperator`
// capability the route itself enforces (src/lib/platform-control-guard.js),
// never re-derived from `isPlatform` or a role (D1-journey-states-tests-docs-12).
// @req FR-247 — the same card links to the error event list (ADR-095 D1).
// @req FR-248, FR-249 — and to the feature usage breakdown (ADR-095 D2).
// @spec ADR-048 D2, SEC-020
// @tested tests/unit/platform-control-guard.test.js
function PlatformControlCard() {
  const viewer = useFetch('/api/viewer')
  if (!isInstallationOperator(viewer.data)) return null
  return (
    <Card>
      <SectionTitle caption="สำหรับผู้ดูแลการติดตั้งเท่านั้น — โปรแกรมทั้งชุด (immutable static plan) แยกจาก Business shell">
        Platform Control
      </SectionTitle>
      <p className="text-xs">Programme Roadmap (FR-105) — read-only projection of the platform's own delivery plan.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href="/control/roadmap" className="btn inline-flex">
          ไปที่ Platform Control
        </Link>
        <Link href="/control/errors" className="btn inline-flex">
          Error events (FR-247)
        </Link>
        <Link href="/control/usage" className="btn inline-flex">
          Feature usage (FR-248, FR-249)
        </Link>
      </div>
    </Card>
  )
}

// @req FR-169 — the Physical Stock toggle. OWNER-only in the UI, matching the
//   route's own OWNER + ownsBusiness check: a non-owner viewer never sees a
//   control they would be refused for pressing. Turning it off hides the
//   Warehouse slot from the domain bar and the SCM sidebar entirely, not
//   merely disables it — DomainBar and Sidebar both read it from the same
//   Business object this card writes to, via /api/scope's next refresh.
// @spec ADR-069 D3
// @tested tests/unit/business-capability-navigation.test.js, tests/integration/fr169-business-capability.test.js
function PhysicalStockCard({ scope }) {
  const business = scope.shell.activeBusiness
  const viewer = useFetch('/api/viewer')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!business) return null
  // @spec SEC-008 — per-Business, not the global `role` label (the same
  // OWNER-of-A-is-not-OWNER-of-B distinction business-strategy-mutation-service.js
  // documents at length): a display-only gate, since the route re-checks
  // OWNER + ownsBusiness itself either way.
  const isOwner = viewer.data?.ownedBusinessIds?.includes(business.id) ?? false
  const enabled = business.capabilitiesJson ? JSON.parse(business.capabilitiesJson).physicalStock !== false : true

  const toggle = async () => {
    setBusy(true)
    setError(null)
    try {
      await api(`/api/businesses/${business.id}/capabilities`, {
        method: 'PATCH',
        body: { version: business.version, capability: 'physicalStock', enabled: !enabled },
      })
      await scope.refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <SectionTitle caption="เมื่อปิด โมดูล Warehouse จะหายไปจากแถบเมนูบนและเมนูซ้ายของ SCM ทั้งหมด — ธุรกิจที่ขายเฉพาะบริการมักไม่ต้องใช้">
        Physical Stock
      </SectionTitle>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={enabled} disabled={busy || !isOwner} onChange={toggle} aria-label="Physical Stock" />
        {enabled ? 'เปิดใช้ — Warehouse แสดงเป็นสล็อตสำรองใน SCM' : 'ปิดใช้ — ซ่อน Warehouse ออกจากเมนูทั้งหมด'}
      </label>
      {!isOwner && <p className="mt-2 text-[10px] text-muted">เฉพาะ OWNER ของ Business นี้ที่ปรับได้</p>}
      {error && <p role="alert" className="mt-2 text-[11px] text-red-700">{error}</p>}
    </Card>
  )
}

// @req FR-315 — the staff shift module switch (ADR-132), OWNER only; the route
//   re-checks. Turning it off hides nothing that is stored.
// @tested tests/unit/shifts/shifts-migration.test.js
function ShiftsModuleCard({ scope }) {
  const business = scope.shell.activeBusiness
  const viewer = useFetch('/api/viewer')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  if (!business) return null
  const isOwner = viewer.data?.ownedBusinessIds?.includes(business.id) ?? false
  const enabled = businessHasCapability(business, 'shifts')

  const toggle = async () => {
    setBusy(true)
    setError(null)
    try {
      await api(`/api/businesses/${business.id}/capabilities`, {
        method: 'PATCH',
        body: { version: business.version, capability: 'shifts', enabled: !enabled },
      })
      await scope.refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <SectionTitle caption="ตารางกะ หน้าดูกะสด และบันทึกเวลาโดยผู้จัดการ อยู่ใต้เมนูทีมงานและบุคลากร">
        กะพนักงาน
      </SectionTitle>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={enabled} disabled={busy || !isOwner} onChange={toggle} aria-label="กะพนักงาน" />
        {enabled ? 'เปิดใช้' : 'ปิดอยู่'}
      </label>
      {!isOwner && <p className="mt-2 text-[10px] text-muted">เฉพาะ OWNER ของ Business นี้ที่ปรับได้</p>}
      {error && <p role="alert" className="mt-2 text-[11px] text-red-700">{error}</p>}
    </Card>
  )
}

export default function SettingsPage() {
  const scope = useScope()
  return (
    <div>
      <PageHeader eyebrow="Settings" title="Settings" subtitle="Authenticated account, execution-mode reference, and data utilities." />
      <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
        <AddBusinessCard scope={scope} />
        <PhysicalStockCard scope={scope} />
        <ShiftsModuleCard scope={scope} />
        <RestaurantModulesCard scope={scope} />
        <PlatformControlCard />
        <Card>
          <SectionTitle caption="Your account and current Business memberships">Identity</SectionTitle>
          <p className="text-xs">Your signed-in account is governed by server-side credentials and memberships.</p>
          <p className="mt-2 text-[10px] text-muted">
            LINE identity links and cloud sync are managed separately from this account session.
          </p>
        </Card>
        <DataUtilitiesCard />
        <Card>
          <SectionTitle caption="Advanced: execution mode is normally chosen per workstream at planning time">Mode → default strategy</SectionTitle>
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-left text-muted"><th className="py-1">Mode</th><th>Default progress strategy</th></tr>
            </thead>
            <tbody>
              {Object.entries(MODE_LABELS).map(([mode, label]) => (
                <tr key={mode} className="border-t border-[var(--border)]">
                  <td className="py-1.5 font-semibold">{label}</td>
                  <td className="text-muted">{MODE_DEFAULT_STRATEGY[mode].replace(/_/g, ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[10px] text-muted">
            Manual overrides live on each workstream (edit workstream → progress strategy).
          </p>
        </Card>
        <Card>
          <SectionTitle caption="หน้าจอปรับตามจำนวนธุรกิจโดยอัตโนมัติ ไม่มีสวิตช์ให้ตั้งค่า">
            ขอบเขตข้อมูลของคุณ
          </SectionTitle>
          <ul className="space-y-1 text-[11px]">
            <li>
              {scope.businesses.length} ธุรกิจ —{' '}
              {scope.shell.multiBusiness ? 'โหมดเครือ (มี switcher + ภาพรวมทั้งเครือ)' : 'โหมดธุรกิจเดียว (ไม่มี switcher)'}
            </li>
            <li>{scope.workspaces.length} workspace</li>
            <li>{scope.projects.length} โปรเจกต์ที่ยังไม่เก็บถาวร</li>
          </ul>
          <p className="mt-2 text-[10px] text-muted">
            การแยกข้อมูลระหว่างธุรกิจทำที่หลังบ้าน ({scope.tenants.length} isolation boundary) — ไม่ต้องตั้งค่าเอง
          </p>
        </Card>
      </div>
    </div>
  )
}
