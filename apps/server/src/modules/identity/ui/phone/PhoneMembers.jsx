'use client'

// @req FR-299 — the member list and permissions below 768px: summary rows with
//   search and role chips, a permission sheet with one switch per domain, and the
//   add-member form behind one floating button.
// @req FR-038, FR-062 — the same rows, the same writes and the same read-only
//   rule as the desktop cards; the form state is owned by the page.
// @spec ADR-125 D4, D5, D6, SDD-035 — presentation only.
// @tested tests/e2e/fr299-mobile-members.spec.js, tests/unit/member-list-view.test.js,
//   tests/e2e/fr038-member-status.spec.js

import { useState } from 'react'
import { ChevronDown, ChevronRight, History, KeyRound, Lock, Plus, Search, ShieldCheck } from 'lucide-react'
import BottomSheet from '@/components/layouts/BottomSheet'
import PhoneScreen from '@/components/phone/PhoneScreen'
import { DOMAINS } from '@/config/domains'
import { useBackLayers } from '@/lib/use-back-layers'
import { domainSummary, inactiveState, matchingMemberIds, memberCounts, scopeLabel, spansBusinesses, visibleDomainKeys } from '../../member-list-view'

const card = 'rounded-2xl border border-[var(--border)] bg-white'
const field = 'input !h-[48px] w-full !text-[16px]'
const primary = 'btn btn-primary h-[48px] w-full justify-center !text-[15px] !text-[#1A1710]'
const pill = 'inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11.5px] font-bold'

function Failure({ title, children }) {
  return (
    <div role="alert" className="mb-2 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-bg)] p-3 text-[13px]">
      <p className="font-bold text-[var(--status-danger)]">{title}</p>
      <p className="break-words">{children}</p>
    </div>
  )
}

/** One row per domain, the whole row is the switch. */
function DomainSwitches({ keys, disabled, muted, onToggle }) {
  return (
    <div>
      {DOMAINS.map((domain) => {
        const on = keys.includes(domain.key)
        return (
          <button key={domain.key} type="button" role="switch" aria-checked={on} aria-label={domain.label} disabled={disabled} onClick={() => onToggle(domain.key)}
            className="flex min-h-[52px] w-full items-center gap-3 border-b border-[var(--border)] text-left disabled:opacity-60">
            <span className={`min-w-0 flex-1 text-[14px] ${on ? 'font-bold' : ''}`}>{domain.label}</span>
            <span aria-hidden className={`relative h-[28px] w-[48px] shrink-0 rounded-full ${on ? (muted ? 'bg-[#64748B]' : 'bg-[var(--brand)]') : 'bg-[#CBD5E1]'}`}>
              <span className={`absolute top-[3px] h-[22px] w-[22px] rounded-full bg-white shadow ${on ? 'left-[23px]' : 'left-[3px]'}`} />
            </span>
          </button>
        )
      })}
    </div>
  )
}

const avatar = (name) => (
  <span aria-hidden className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-full bg-[var(--surface-mid)] font-extrabold">{[...String(name || '?').replace(/^คุณ/, '')][0]}</span>
)

/** One member: the summary row, and its sheet while it is the open one. */
export function PhoneMember({ membership, showBusiness, hidden, open, onOpen, onClose, manageable, inactive, editable, role, setRole, domainKeys, toggle, busy, error, saved, dirty, save }) {
  const { person } = membership
  // An inactive row shows what was stored on it, never an owner's "every domain".
  const effective = visibleDomainKeys(inactive ? 'MEMBER' : role, domainKeys)
  const name = person.displayName
  const roleLabel = membership.role === 'OWNER' ? 'เจ้าของ' : 'สมาชิก'
  const meta = [person.code]
  if (!manageable) meta.push(scopeLabel(membership))
  else if (!inactive) meta.push(domainSummary(membership))
  if (!inactive && !manageable) meta.push(roleLabel)
  return (
    <>
      {!hidden && (
        <li data-testid="member-row">
          <button type="button" onClick={onOpen} aria-label={`${editable ? 'แก้ไขสิทธิ์' : 'ดูสิทธิ์'}ของ ${name}${inactive ? ` (${inactive.label})` : ''}`}
            className={`w-full rounded-2xl border border-[var(--border)] p-3 text-left ${editable ? 'bg-white' : 'bg-[var(--bg-subtle)]'}`}>
            <span className="flex items-center gap-2.5">
              {avatar(name)}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-bold">{name}</span>
                <span className="block truncate text-[12px] text-muted">{meta.join(' · ')}</span>
                {showBusiness && membership.business && <span className="block truncate text-[12px] text-muted">{membership.business.name}</span>}
              </span>
              {inactive
                ? <span className={`${pill} bg-[var(--status-danger-bg)] text-[var(--status-danger)]`}>{inactive.label}</span>
                : manageable
                ? <span className={`${pill} ${membership.role === 'OWNER' ? 'bg-[var(--brand-surface)] text-[var(--brand-dark)]' : 'bg-[var(--surface-mid)] text-muted'}`}>{membership.role === 'OWNER' ? 'เจ้าของ' : 'สมาชิก'}</span>
                : <span className={`${pill} bg-[var(--surface-mid)] text-muted`}><Lock size={12} aria-hidden /> อ่านอย่างเดียว</span>}
              <ChevronRight size={16} aria-hidden className="shrink-0 text-muted" />
            </span>
            {!inactive && !manageable && <span className="mt-1.5 block text-[12px] text-muted">จัดการนอกหน้านี้ — แสดงไว้เพื่อให้เห็นว่าใครเข้าถึงได้</span>}
            {error && <span className="mt-1.5 block text-[12px] font-bold text-[var(--status-danger)]">บันทึกไม่สำเร็จ — แตะเพื่อดู</span>}
          </button>
        </li>
      )}
      {open && (
        <BottomSheet title={name} onClose={onClose}>
          <p className="text-[12px] text-muted">{person.code} · {membership.business?.name || 'ทั้ง Tenant'}</p>
          <p id="member-role" className="mt-2.5 text-[12px] font-bold">บทบาท</p>
          <div role="radiogroup" aria-labelledby="member-role" className="mt-1 grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-mid)] p-1">
            {[['OWNER', 'เจ้าของ'], ['MEMBER', 'สมาชิก']].map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={role === value} disabled={!editable} onClick={() => setRole(value)}
                className={`h-[44px] rounded-lg text-[14px] disabled:opacity-60 ${role === value ? 'bg-white font-extrabold shadow-sm' : 'text-muted'}`}>{label}</button>
            ))}
          </div>
          <p className="mb-1 mt-3 text-[12px] font-bold text-muted">{inactive ? 'โดเมนที่บันทึกไว้ในรายการนี้ (ไม่มีผล)' : `โดเมนที่มองเห็น · เปิดอยู่ ${effective.length} จาก ${DOMAINS.length}`}</p>
          {!inactive && role === 'OWNER' && <p className="mb-1 text-[12px] text-muted">สิทธิ์การมองเห็นของเจ้าของผูกกับบทบาท ครอบคลุมทุกโดเมนในปัจจุบัน</p>}
          <DomainSwitches keys={effective} disabled={!editable || role === 'OWNER'} muted={Boolean(inactive)} onToggle={toggle} />
          <div className="sticky bottom-[-16px] -mx-4 -mb-4 border-t border-[var(--border)] bg-white px-4 pb-4 pt-2.5">
            {inactive && <p className="text-[13px] font-bold text-[var(--status-danger)]">{inactive.reason}</p>}
            {!inactive && !manageable && <p className="text-[12px] text-muted">การเป็นสมาชิกระดับ Tenant — แสดงไว้ที่นี่ แต่ต้องจัดการนอกหน้านี้</p>}
            {error && <Failure title="บันทึกไม่สำเร็จ">{error}</Failure>}
            {saved && !dirty && !error && <p role="status" className="mb-2 rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">บันทึกสิทธิ์แล้ว</p>}
            {editable && dirty && !busy && <p className="mb-2 text-[12px] text-muted">ยังไม่ได้บันทึกการแก้ไข</p>}
            {editable && <button type="button" className={primary} disabled={busy} onClick={save}>{busy ? 'กำลังบันทึก…' : 'บันทึกสิทธิ์'}</button>}
          </div>
        </BottomSheet>
      )}
    </>
  )
}

/** The add-member form on its own screen. What was typed stays while it is shut. */
export function PhoneAddMember({ open, onClose, options, selected, setBusinessId, identifier, setIdentifier, domainKeys, toggle, busy, error, submit }) {
  const send = async (event) => { if (await submit(event)) onClose() }
  if (!open) {
    return error ? <Failure title="เพิ่มสมาชิกไม่สำเร็จ">{error}</Failure> : null
  }
  return (
    <PhoneScreen title="เพิ่มสมาชิก" onClose={onClose}
      bar={<button type="submit" form="phone-add-member" className={primary} disabled={busy}>{busy ? 'กำลังเพิ่ม…' : 'เพิ่มสมาชิก'}</button>}>
      <form id="phone-add-member" onSubmit={send} noValidate>
        <label className="block text-[12px] font-bold" htmlFor="phone-add-business">ธุรกิจ</label>
        <select id="phone-add-business" className={`${field} mt-1`} value={selected} onChange={(event) => setBusinessId(event.target.value)} aria-label="ธุรกิจที่จะเพิ่มสมาชิก">
          <option value="">— เลือกธุรกิจ —</option>
          {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
        <label className="mt-3 block text-[12px] font-bold" htmlFor="phone-add-identifier">รหัสบุคคล หรืออีเมล</label>
        <input id="phone-add-identifier" className={`${field} mt-1`} value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder="PER-0001 หรือ name@example.com" aria-label="รหัสบุคคลหรืออีเมล" autoCapitalize="none" autoCorrect="off" />
        <p className="mt-1 text-[12px] text-muted">ต้องตรงทุกตัวอักษร และบุคคลต้องมีบัญชีอยู่แล้ว</p>
        {error && <div className="mt-2"><Failure title="เพิ่มสมาชิกไม่สำเร็จ">{error}</Failure></div>}
        <p className="mb-1 mt-3 text-[12px] font-bold text-muted">โดเมนที่มองเห็น · เลือกไว้ {domainKeys.length} จาก {DOMAINS.length}</p>
        <DomainSwitches keys={domainKeys} onToggle={toggle} />
        <p className="mt-2 text-[12px] text-muted">เพิ่มเป็น MEMBER เสมอ — การเลื่อนเป็น OWNER ทำได้จากรายชื่อสมาชิก และถูกบันทึกแยกกัน</p>
      </form>
    </PhoneScreen>
  )
}

/** Folded until asked for, then kept mounted so its state outlives folding. */
function Section({ title, icon: Icon, children }) {
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState(false)
  return (
    <section className="mt-3">
      <button type="button" aria-expanded={open} onClick={() => { setOpen((value) => !value); setOpened(true) }} className={`${card} flex min-h-[52px] w-full items-center gap-2 px-3 text-left text-[14px] font-bold`}>
        <Icon size={18} aria-hidden className="shrink-0 text-muted" />
        <span className="min-w-0 flex-1">{title}</span>
        <ChevronDown size={16} aria-hidden className={`shrink-0 text-muted ${open ? 'rotate-180' : ''}`} />
      </button>
      {opened && (
        <div hidden={!open} className="mt-2 [&_.btn]:!min-h-[44px] [&_.input]:!h-[48px] [&_.input]:!text-[16px] [&_.btn-primary]:!text-[#1A1710]">{children}</div>
      )}
    </section>
  )
}

export default function PhoneMembers({ memberships, added, renderMember, renderAdd, apiKeys, accessHistory }) {
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [openId, setOpenId] = useState(null)
  const [adding, setAdding] = useState(false)
  useBackLayers([openId && (() => setOpenId(null)), adding && (() => setAdding(false))].filter(Boolean))

  const counts = memberCounts(memberships)
  const shown = matchingMemberIds(memberships, { query, role })
  const showBusiness = spansBusinesses(memberships)
  const businessName = showBusiness ? null : memberships.find((row) => row.business)?.business.name
  const chips = [['all', 'ทั้งหมด'], ['OWNER', 'เจ้าของ'], ['MEMBER', 'สมาชิก']]
  if (counts.INACTIVE) chips.push(['INACTIVE', 'ไม่ได้ใช้งาน'])

  return (
    <div className="pb-20">
      <h1 className="text-[20px] font-extrabold">ผู้ใช้งาน</h1>
      <p className="mb-2.5 truncate text-[12px] text-muted">{businessName || 'บทบาทสมาชิกและสิทธิ์มองเห็นรายโดเมน'}</p>
      {added && <p role="status" className="mb-2.5 rounded-xl bg-[var(--status-success-bg)] px-3 py-2 text-[13px]">เพิ่ม {added.person?.displayName} ({added.person?.code}) เข้า {added.business?.name} แล้ว</p>}
      {!adding && renderAdd({ open: false })}
      <div className="relative">
        <Search size={18} aria-hidden className="pointer-events-none absolute left-3 top-[15px] text-muted" />
        <input type="search" className={`${field} !pl-10`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ค้นหาชื่อหรือรหัสบุคคล" aria-label="ค้นหาชื่อหรือรหัสบุคคล" />
      </div>
      <div role="group" aria-label="กรองตามบทบาท" className="mt-1.5 flex flex-wrap gap-1.5">
        {chips.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={role === value} onClick={() => setRole(value)} className="flex h-[44px] items-center">
            <span className={`flex h-[36px] items-center rounded-full border px-3 text-[13px] ${role === value ? 'border-[var(--brand)] bg-[var(--brand-surface)] font-bold' : 'border-[var(--border)] bg-white text-muted'}`}>{label} {counts[value]}</span>
          </button>
        ))}
      </div>
      <ul className="mt-1.5 space-y-2" aria-label="การเป็นสมาชิก">
        {memberships.map((membership) => renderMember(membership, {
          key: membership.id,
          showBusiness,
          hidden: !shown.has(membership.id),
          open: openId === membership.id,
          onOpen: () => setOpenId(membership.id),
          onClose: () => setOpenId(null),
        }))}
      </ul>
      {memberships.length === 0 && <p className={`${card} p-5 text-center text-[14px] font-bold`}>ยังไม่มีสมาชิก</p>}
      {memberships.length > 0 && shown.size === 0 && <p className={`${card} p-5 text-center text-[14px] text-muted`}>ไม่พบคนที่ตรงกับคำค้นหรือบทบาทที่เลือก</p>}
      <p className="mt-2 text-[12px] text-muted">ทุกการเปลี่ยนแปลงถูกบันทึกตรวจสอบ MEMBER จะไม่เห็นอะไรเลยจนกว่าจะได้รับสิทธิ์อย่างน้อยหนึ่งโดเมน</p>

      <Section title="คีย์ Enterprise API" icon={KeyRound}>
        <p className="mb-2 text-[12px] text-muted">คีย์สำหรับ Enterprise API — ผูกกับ Tenant เดียว แสดงค่าเต็มครั้งเดียวตอนสร้าง และเพิกถอนได้ทันที</p>
        {apiKeys}
      </Section>
      <Section title="ประวัติการเข้าถึง" icon={History}>
        <p className="mb-2 text-[12px] text-muted">อ่านอย่างเดียว — ใครมีสิทธิ์เข้าถึงธุรกิจนี้อยู่ตอนนี้ และมีการเปลี่ยนแปลงอะไรเกิดขึ้นบ้าง</p>
        {accessHistory}
      </Section>
      <p className="mt-3 flex items-start gap-1.5 text-[12px] text-muted"><ShieldCheck size={14} aria-hidden className="mt-0.5 shrink-0" /> DEV เป็นสิทธิ์ระดับแพลตฟอร์มที่แยกต่างหาก และจะไม่ปรากฏเป็นบทบาทของการเป็นสมาชิก</p>

      <button type="button" onClick={() => setAdding(true)} className="btn btn-primary fixed bottom-[calc(76px+env(safe-area-inset-bottom))] right-3.5 z-30 inline-flex items-center gap-2 whitespace-nowrap !h-[52px] !rounded-full !px-5 !text-[15px] !text-[#1A1710] shadow-lg">
        <Plus size={18} aria-hidden /> เพิ่มสมาชิก
      </button>
      {adding && renderAdd({ open: true, onClose: () => setAdding(false) })}
    </div>
  )
}
