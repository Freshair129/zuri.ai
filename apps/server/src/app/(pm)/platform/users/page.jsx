'use client'

// @req FR-038 — owner-only role and per-domain Membership permission administration.
// @spec SDD-017, SEC-003, docs/features/FR-038-profile-and-permissions.md
// @tested tests/unit/profile-permission-service.test.js
// @req FR-062 — the list only contains what this caller may administer; a row
// the server did not mark manageable renders read-only, and a failed save is
// reported rather than silently discarded.
// @spec SDD-035
// @tested tests/unit/fr062-permissions-read-scope.test.js
// @req FR-106 — the Enterprise API key panel: list, mint (raw key shown exactly
// once, with a copy affordance), and revoke behind a confirmation.
// @spec SEC-006
// @tested tests/unit/platform-users-view.test.js
// @req FR-299 — below 768px the same page draws summary rows and a permission
// sheet; the form state and the writes below are shared with the desktop cards.
// @spec ADR-125 D4, D6
// @tested tests/e2e/fr299-mobile-members.spec.js
// @req FR-038 — a Membership that is not ACTIVE stays listed, says so, and is
// read-only: it is never drawn as granting a role or a domain.
// @spec ADR-077 D2, BR-033
// @tested tests/e2e/fr038-member-status.spec.js
import { useState } from 'react'
import { ShieldCheck, KeyRound, Copy, UserPlus, History } from 'lucide-react'
import { Card, ErrorState, Field, PageHeader, SectionTitle } from '@/components/ui'
import { api, LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { DOMAINS } from '@/config/domains'
import { useScope } from '@/context/ScopeContext'
import {
  DOMAIN_OPTIONS,
  buildApiKeyPanel,
  describeInviteFailure,
  inviteBusinessOptions,
  validateMemberInvite,
} from '@/modules/identity/platform-users-view'
import PhoneMembers, { PhoneAddMember, PhoneMember } from '@/modules/identity/ui/phone/PhoneMembers'
import { inactiveState } from '@/modules/identity/member-list-view'
import { LoadFailure } from '@/components/phone/PhoneNotices'
import { useIsPhone } from '@/lib/use-is-phone'

function usePermissionForm(membership, onSaved) {
  const [role, setRole] = useState(membership.role)
  const [domainKeys, setDomainKeys] = useState(membership.domainKeys)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  // @req FR-062 — authority is the server's statement, not a client inference.
  // A row the server did not mark manageable is read-only here; previously every
  // row rendered a working-looking Save, and three quarters of them could only
  // ever 404.
  const manageable = membership.manageable !== false
  const inactive = inactiveState(membership)
  const editable = manageable && !inactive
  const toggle = (key) => setDomainKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])
  const save = async () => {
    setBusy(true)
    setError(null)
    setSaved(false)
    try {
      await api('/api/platform/users', { method: 'PATCH', body: { membershipId: membership.id, role, domainKeys } })
      setSaved(true)
      onSaved()
    } catch (caught) {
      // This `catch` is the point of the fix: without it a rejected save became
      // an unhandled rejection — the button un-greyed, nothing was written, and
      // the page reported success by saying nothing at all.
      setError(caught?.message || 'บันทึกไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }
  const dirty = role !== membership.role || [...domainKeys].sort().join() !== [...membership.domainKeys].sort().join()
  return { manageable, inactive, editable, role, setRole, domainKeys, toggle, busy, error, saved, dirty, save }
}

function PermissionRow({ membership, onSaved }) {
  const { manageable, inactive, editable, role, setRole, domainKeys, toggle, busy, error, save } = usePermissionForm(membership, onSaved)
  // An owner's "every domain" is a grant in force; an inactive row has none, so
  // it shows only what was stored on it.
  const effectiveKeys = !inactive && role === 'OWNER' ? DOMAINS.map((domain) => domain.key) : domainKeys
  return (
    <Card data-testid="member-card">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[180px] flex-1"><p className="text-sm font-bold">{membership.person.displayName}</p><p className="text-[10px] text-muted">{membership.person.code} · {membership.business?.name || 'ทั้ง Tenant'}</p></div>
        <select className="input w-auto" value={role} disabled={!editable} onChange={(event) => setRole(event.target.value)} aria-label={`บทบาทของ ${membership.person.displayName}`}><option value="OWNER">เจ้าของ</option><option value="MEMBER">สมาชิก</option></select>
        {inactive && <span className="rounded-md bg-[var(--status-danger-bg)] px-2 py-0.5 text-[11px] font-bold text-[var(--status-danger)]">{inactive.label}</span>}
        {editable
          ? <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>บันทึก</button>
          : <span className="text-[10px] text-muted">อ่านอย่างเดียว</span>}
      </div>
      <div className={`mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-[var(--border)] pt-3 ${inactive ? 'opacity-60' : ''}`}>
        {inactive && <p className="w-full text-[10px] text-muted">โดเมนที่บันทึกไว้ในรายการนี้ (ไม่มีผล)</p>}
        {DOMAINS.map((domain) => (
          <label key={domain.key} className="flex items-center gap-1.5 text-[11px]">
            <input type="checkbox" checked={effectiveKeys.includes(domain.key)} disabled={!editable || role === 'OWNER'} onChange={() => toggle(domain.key)} /> {domain.label}
          </label>
        ))}
      </div>
      {!inactive && role === 'OWNER' && <p className="mt-2 text-[10px] text-muted">สิทธิ์การมองเห็นของเจ้าของผูกกับบทบาท ครอบคลุมทุกโดเมนในปัจจุบัน</p>}
      {inactive && <p className="mt-2 text-[11px] font-bold text-[var(--status-danger)]">{inactive.reason}</p>}
      {!inactive && !manageable && <p className="mt-2 text-[10px] text-muted">การเป็นสมาชิกระดับ Tenant — แสดงไว้ที่นี่ แต่ต้องจัดการนอกหน้านี้</p>}
      {error && <p className="mt-2 text-[10px] text-[var(--danger)]" role="alert">{error}</p>}
    </Card>
  )
}

/**
 * @req FR-038 — the missing half of Membership administration: attaching an
 * existing Person to a Business. Until this form the roster could only be
 * edited, never added to, so a colleague with an account had no path to a first
 * Business-level grant (D3-identity-onboarding-forms-12).
 */
function useAddMemberForm({ onResult, onAdded }) {
  const scope = useScope()
  const { options, defaultId } = inviteBusinessOptions({
    businesses: scope.businesses,
    activeBusinessId: scope.shell?.activeBusinessId ?? null,
  })
  const [businessId, setBusinessId] = useState(defaultId || '')
  const [identifier, setIdentifier] = useState('')
  const [domainKeys, setDomainKeys] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const selected = businessId || defaultId || ''
  const toggle = (key) => setDomainKeys((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])

  const submit = async (event) => {
    event.preventDefault()
    setError(null)
    onResult(null)
    const check = validateMemberInvite({ businessId: selected, identifier, domainKeys })
    if (!check.ok) {
      setError(check.error)
      return
    }
    setBusy(true)
    try {
      const created = await api('/api/platform/users/memberships', { method: 'POST', body: check.payload })
      // The confirmation lives on the page, not in this card: `onAdded` reloads the
      // roster, the page swaps to its loading card while it does, and this card
      // unmounts — state kept here was lost before anyone could read it.
      onResult(created)
      setIdentifier('')
      setDomainKeys([])
      onAdded()
      return created
    } catch (caught) {
      setError(describeInviteFailure(caught))
    } finally {
      setBusy(false)
    }
  }
  return { options, selected, setBusinessId, identifier, setIdentifier, domainKeys, toggle, busy, error, submit }
}

function AddMemberCard({ added, onResult, onAdded }) {
  const { options, selected, setBusinessId, identifier, setIdentifier, domainKeys, toggle, busy, error, submit } = useAddMemberForm({ onResult, onAdded })

  return (
    <Card>
      <form onSubmit={submit}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[200px] flex-1">
            <Field label="ธุรกิจ">
              <select className="input" value={selected} onChange={(event) => setBusinessId(event.target.value)} aria-label="ธุรกิจที่จะเพิ่มสมาชิก">
                <option value="">— เลือกธุรกิจ —</option>
                {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            </Field>
          </div>
          <div className="min-w-[220px] flex-1">
            <Field label="รหัสบุคคล หรืออีเมล" hint="ต้องตรงทุกตัวอักษร และบุคคลต้องมีบัญชีอยู่แล้ว">
              <input className="input" value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="PER-0001 หรือ name@example.com" aria-label="รหัสบุคคลหรืออีเมล" />
            </Field>
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <UserPlus size={14} aria-hidden /> {busy ? 'กำลังเพิ่ม…' : 'เพิ่มสมาชิก'}
          </button>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-[var(--border)] pt-3">
          {DOMAIN_OPTIONS.map((option) => (
            <label key={option.key} className="flex items-center gap-1.5 text-[11px]">
              <input type="checkbox" checked={domainKeys.includes(option.key)} onChange={() => toggle(option.key)} /> {option.label}
            </label>
          ))}
        </div>
        <p className="mt-2 text-[10px] text-muted">เพิ่มเป็น MEMBER เสมอ — การเลื่อนเป็น OWNER ทำได้ในรายการด้านล่าง และถูกบันทึกแยกกัน</p>
        {added && <p className="mt-2 text-[10px] text-[var(--ok,#16a34a)]" role="status">เพิ่ม {added.person?.displayName} ({added.person?.code}) เข้า {added.business?.name} แล้ว</p>}
        {error && <p className="mt-2 text-[10px] text-[var(--danger)]" role="alert">{error}</p>}
      </form>
    </Card>
  )
}

function PhoneMemberForm({ membership, onSaved, ...view }) {
  return <PhoneMember membership={membership} {...usePermissionForm(membership, onSaved)} {...view} />
}

/**
 * The add form's state is held here, above the screen that shows it, so a
 * half-typed or refused invite is still there after the screen is closed.
 */
function PhoneUsers({ memberships, added, onResult, reload }) {
  const form = useAddMemberForm({ onResult, onAdded: reload })
  return (
    <PhoneMembers
      memberships={memberships}
      added={added}
      renderMember={(membership, { key, ...view }) => <PhoneMemberForm key={key} membership={membership} onSaved={reload} {...view} />}
      renderAdd={(view) => <PhoneAddMember {...form} {...view} />}
      apiKeys={<ApiKeyPanel />}
      accessHistory={<AccessHistoryPanel />}
    />
  )
}

/**
 * @req FR-106 — list / mint / revoke for Enterprise API keys. The raw secret is
 * rendered once, from the mint response, and is never re-fetchable: the list
 * endpoint carries metadata only.
 */
function ApiKeyPanel() {
  const keys = useFetch('/api/platform/api-access-keys')
  const [label, setLabel] = useState('')
  const [tenantId, setTenantId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [minted, setMinted] = useState(null)
  const [copied, setCopied] = useState(false)

  if (keys.loading) return <LoadingCard />
  // A refusal here is not the page's headline — the roster above still works —
  // so it is reported in place rather than replacing the whole page.
  if (keys.error) return <Card><p className="text-[11px] text-[var(--danger)]" role="alert">{keys.error}</p></Card>

  const panel = buildApiKeyPanel(keys.data || {})
  if (!panel.available) {
    return <Card><p className="text-[11px] text-muted">ต้องเป็นเจ้าของระดับ Tenant หรือผู้ดูแลระบบติดตั้ง จึงจะจัดการคีย์ Enterprise API ได้</p></Card>
  }
  const selectedTenant = tenantId || panel.defaultTenantId || ''

  const mint = async (event) => {
    event.preventDefault()
    setError(null)
    setMinted(null)
    setCopied(false)
    if (!label.trim()) {
      setError('ตั้งชื่อกำกับคีย์ก่อน')
      return
    }
    setBusy(true)
    try {
      const created = await api('/api/platform/api-access-keys', { method: 'POST', body: { label: label.trim(), tenantId: selectedTenant } })
      setMinted(created)
      setLabel('')
      keys.reload()
    } catch (caught) {
      setError(caught?.message || 'สร้างคีย์ไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (row) => {
    // Irreversible and immediate — a revoked key stops working on the very next
    // request, and there is no un-revoke. The confirmation is the only thing
    // standing between a mis-click and a broken integration.
    if (typeof window !== 'undefined' && !window.confirm(`เพิกถอนคีย์ "${row.label}" ? การเชื่อมต่อที่ใช้คีย์นี้จะหยุดทำงานทันที`)) return
    setError(null)
    try {
      await api(`/api/platform/api-access-keys/${row.id}`, { method: 'DELETE', body: { reason: 'REVOKED_FROM_CONSOLE' } })
      if (minted?.id === row.id) setMinted(null)
      keys.reload()
    } catch (caught) {
      setError(caught?.message || 'เพิกถอนคีย์ไม่สำเร็จ')
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(minted.key)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Card>
      <form onSubmit={mint} className="flex flex-wrap items-end gap-3">
        <div className="min-w-[180px] flex-1">
          <Field label="Tenant">
            <select className="input" value={selectedTenant} onChange={(event) => setTenantId(event.target.value)} aria-label="Tenant ของคีย์">
              {panel.tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name || tenant.code}</option>)}
            </select>
          </Field>
        </div>
        <div className="min-w-[200px] flex-1">
          <Field label="ชื่อกำกับคีย์" hint="เช่น ชื่อระบบที่จะเรียกใช้">
            <input className="input" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="erp-integration" aria-label="ชื่อกำกับคีย์" />
          </Field>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <KeyRound size={14} aria-hidden /> {busy ? 'กำลังสร้าง…' : 'สร้างคีย์'}
        </button>
      </form>

      {minted?.key && (
        <div className="mt-3 border-t border-[var(--border)] pt-3" role="status">
          <p className="text-[11px] font-bold">คีย์นี้แสดงเพียงครั้งเดียว — คัดลอกและเก็บไว้ในที่ปลอดภัยก่อนออกจากหน้านี้</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-[var(--surface-2,rgba(0,0,0,0.05))] px-2 py-1 text-[11px]">{minted.key}</code>
            <button type="button" className="btn" onClick={copy}><Copy size={13} aria-hidden /> คัดลอก</button>
            {copied && <span className="text-[10px] text-muted">คัดลอกแล้ว</span>}
          </div>
        </div>
      )}

      <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-3">
        {panel.rows.length === 0 && <p className="text-[11px] text-muted">ยังไม่มีคีย์ Enterprise API ใน Tenant ของคุณ</p>}
        {panel.rows.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center gap-3">
            <div className="min-w-[180px] flex-1">
              <p className="text-[12px] font-bold">{row.label}</p>
              <p className="text-[10px] text-muted">{row.prefix} · {row.tenantLabel} · {row.statusLabel}</p>
            </div>
            {row.canRevoke
              ? <button type="button" className="btn" onClick={() => revoke(row)}>เพิกถอน</button>
              : <span className="text-[10px] text-muted">เพิกถอนแล้ว</span>}
          </div>
        ))}
      </div>
      {error && <p className="mt-2 text-[10px] text-[var(--danger)]" role="alert">{error}</p>}
    </Card>
  )
}

/**
 * @req FR-199 — a Business owner can read the access history of their own
 * scope. Read-only on purpose: this is evidence for a review, not one more
 * place to make a change — every mutation still goes through the FR-191
 * lifecycle surface above.
 * @spec ADR-080 D3/D4, SEC-001
 * @tested tests/unit/platform-users-view.test.js
 */
/**
 * Split out from `AccessHistoryPanel` so its two `useFetch` calls exist only
 * while a Business is actually selected — mounted, not merely branched on. A
 * hook called with a null path every render (even one that resolves to "do
 * nothing") is still a hook call the default render makes, which is exactly
 * the invariant `platform-users-page-render.test.js` checks: the page's
 * default render asks for the roster and the key listing, and nothing else.
 */
function SelectedBusinessAccessHistory({ businessId }) {
  const roster = useFetch(`/api/platform/businesses/${businessId}/grants`, [businessId])
  const history = useFetch(`/api/platform/access-history?businessId=${businessId}`, [businessId])

  return (
    <>
      <p className="text-[11px] font-bold">ผู้มีสิทธิ์เข้าถึงในปัจจุบัน</p>
      {roster.loading && <p className="text-[10px] text-muted">กำลังโหลด…</p>}
      {roster.error && <p className="text-[10px] text-[var(--danger)]" role="alert">{roster.error}</p>}
      {roster.data && (
        <div className="mt-1 space-y-1.5">
          {roster.data.grants.length === 0 && <p className="text-[10px] text-muted">ยังไม่มีผู้ได้รับสิทธิ์</p>}
          {roster.data.grants.map((grant) => (
            <div key={grant.id} className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-1.5 text-[11px]">
              <span className="min-w-[140px] flex-1 font-bold">{grant.person?.displayName} <span className="font-normal text-muted">({grant.person?.code})</span></span>
              <span className="text-muted">{grant.role}</span>
              <span className={grant.status === 'ACTIVE' ? 'text-[var(--ok,#16a34a)]' : 'text-muted'}>{grant.status}</span>
              {grant.grantedBy && <span className="text-[10px] text-muted">มอบสิทธิ์โดย {grant.grantedBy.displayName}{grant.grantReason ? ` — ${grant.grantReason}` : ''}</span>}
              {grant.status === 'REVOKED' && grant.revokedBy && (
                <span className="text-[10px] text-muted">เพิกถอนโดย {grant.revokedBy.displayName}{grant.revokeReason ? ` — ${grant.revokeReason}` : ''}</span>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="mt-3 text-[11px] font-bold">ประวัติการเปลี่ยนแปลง</p>
      {history.loading && <p className="text-[10px] text-muted">กำลังโหลด…</p>}
      {history.error && <p className="text-[10px] text-[var(--danger)]" role="alert">{history.error}</p>}
      {history.data && (
        <div className="mt-1 space-y-1.5">
          {history.data.events.length === 0 && <p className="text-[10px] text-muted">ยังไม่มีประวัติ</p>}
          {history.data.events.map((event) => (
            <div key={event.id} className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-1.5 text-[11px]">
              <span className="min-w-[150px] text-[10px] text-muted">{new Date(event.occurredAt).toLocaleString('th-TH')}</span>
              <span className="font-bold">{event.action}</span>
              {event.actor && <span className="text-muted">โดย {event.actor.displayName}</span>}
              {event.reason && <span className="text-[10px] text-muted">— {event.reason}</span>}
            </div>
          ))}
          {history.data.truncated && <p className="text-[10px] text-muted">แสดงเฉพาะ {history.data.limit} รายการล่าสุด</p>}
        </div>
      )}
    </>
  )
}

function AccessHistoryPanel() {
  const scope = useScope()
  const { options } = inviteBusinessOptions({
    businesses: scope.businesses,
    activeBusinessId: scope.shell?.activeBusinessId ?? null,
  })
  const [businessId, setBusinessId] = useState('')
  const selected = businessId || ''

  if (!options.length) {
    return <Card><p className="text-[11px] text-muted">ต้องเป็นเจ้าของธุรกิจอย่างน้อยหนึ่งแห่ง จึงจะดูประวัติการเข้าถึงได้</p></Card>
  }

  return (
    <Card>
      <div className="mb-3 min-w-[220px] max-w-[360px]">
        <Field label="ธุรกิจ">
          <select className="input" value={selected} onChange={(event) => setBusinessId(event.target.value)} aria-label="ธุรกิจที่จะดูประวัติการเข้าถึง">
            <option value="">— เลือกธุรกิจ —</option>
            {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </Field>
      </div>

      {!selected && <p className="text-[11px] text-muted">เลือกธุรกิจเพื่อดูรายชื่อผู้มีสิทธิ์เข้าถึงในปัจจุบัน และประวัติการเปลี่ยนแปลง</p>}
      {selected && <SelectedBusinessAccessHistory businessId={selected} />}
    </Card>
  )
}

export default function UsersPermissionsPage() {
  const users = useFetch('/api/platform/users')
  const [added, setAdded] = useState(null)
  const isPhone = useIsPhone()
  // On a phone the list stays up while it reloads, so the open sheet and its
  // "saved" line are not thrown away by the save that triggered the reload.
  if (users.loading && !(isPhone && users.data)) return <LoadingCard />
  if (users.error) {
    if (isPhone) return <LoadFailure status={users.errorStatus} deniedTitle="คุณยังไม่มีสิทธิ์ดูผู้ใช้และสิทธิ์" failedTitle="โหลดรายชื่อสมาชิกไม่สำเร็จ" onRetry={users.reload} />
    return <ErrorState title="ไม่มีสิทธิ์เข้าถึง" detail={users.error} retry={users.reload} />
  }
  if (isPhone) return <PhoneUsers memberships={users.data} added={added} onResult={setAdded} reload={users.reload} />
  return (
    <div>
      <PageHeader eyebrow="แพลตฟอร์ม" title="ผู้ใช้และสิทธิ์" subtitle="บทบาทสมาชิกและสิทธิ์มองเห็นรายโดเมน — เฉพาะเจ้าของเท่านั้น" />
      <SectionTitle caption="เพิ่มบุคคลที่มีบัญชีอยู่แล้วเข้าธุรกิจที่คุณเป็นเจ้าของ เป็น MEMBER พร้อมสิทธิ์โดเมนที่เลือก">เพิ่มสมาชิกเข้าธุรกิจ</SectionTitle>
      <AddMemberCard added={added} onResult={setAdded} onAdded={users.reload} />
      <SectionTitle caption="ทุกการเปลี่ยนแปลงถูกบันทึกตรวจสอบ MEMBER จะไม่เห็นอะไรเลยจนกว่าจะได้รับสิทธิ์อย่างน้อยหนึ่งโดเมน">การเป็นสมาชิก</SectionTitle>
      <div className="space-y-3">{users.data.map((membership) => <PermissionRow key={membership.id} membership={membership} onSaved={users.reload} />)}</div>
      <SectionTitle caption="คีย์สำหรับ Enterprise API — ผูกกับ Tenant เดียว แสดงค่าเต็มครั้งเดียวตอนสร้าง และเพิกถอนได้ทันที">คีย์ Enterprise API</SectionTitle>
      <ApiKeyPanel />
      <SectionTitle caption="อ่านอย่างเดียว — ใครมีสิทธิ์เข้าถึงธุรกิจนี้อยู่ตอนนี้ และมีการเปลี่ยนแปลงอะไรเกิดขึ้นบ้าง การแก้ไขทำที่รายการด้านบนเท่านั้น"><History size={14} aria-hidden className="mr-1 inline" />ประวัติการเข้าถึง</SectionTitle>
      <AccessHistoryPanel />
      <p className="mt-3 flex items-center gap-1.5 text-[10px] text-muted"><ShieldCheck size={13} aria-hidden /> DEV เป็นสิทธิ์ระดับแพลตฟอร์มที่แยกต่างหาก และจะไม่ปรากฏเป็นบทบาทของการเป็นสมาชิก</p>
    </div>
  )
}
