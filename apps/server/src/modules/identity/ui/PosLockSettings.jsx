'use client'

// @req FR-301 — the OWNER turns the screen lock on per Business, sets the idle
// time and lock-after-sale, and sets staff PINs.
// @spec SDD-115, ADR-127; approved mockup docs/architecture/pos-screen-lock/approved-mockup-20261225.html
// @tested tests/e2e/fr301-pos-screen-lock.spec.js

import { useEffect, useState } from 'react'
import { Card, ErrorState, PageHeader, SectionTitle } from '@/components/ui'
import { LoadingCard, api, useFetch } from '@/modules/project-manager/components/useApi'
import PinForm from './PinForm'

const IDLE_CHOICES = [[30, '30 วินาที'], [60, '1 นาที'], [120, '2 นาที'], [300, '5 นาที'], [600, '10 นาที']]
const select = 'min-h-[44px] rounded-lg border border-[var(--border)] bg-white px-3 text-sm font-bold'
const row = 'flex min-h-[52px] flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] py-2 text-sm first:border-0'

export default function PosLockSettings({ businessId, businessName }) {
  const query = encodeURIComponent(businessId)
  const setting = useFetch(`/api/auth/pos-lock/settings?businessId=${query}`)
  const staff = useFetch(`/api/auth/pos-lock/pins?businessId=${query}`)
  const [draft, setDraft] = useState(null)
  const [editing, setEditing] = useState(null)
  const [saved, setSaved] = useState('')
  const [error, setError] = useState('')
  useEffect(() => { if (setting.data) setDraft(setting.data) }, [setting.data])

  if (setting.errorStatus === 404) return <ErrorState title="เฉพาะเจ้าของธุรกิจ" detail="ตั้งค่าล็อกจอและ PIN ของพนักงานได้โดยเจ้าของธุรกิจนี้เท่านั้น" />
  if (setting.error || staff.error) return <ErrorState title="โหลดการตั้งค่าไม่สำเร็จ" detail={setting.error || staff.error} retry={() => { setting.reload(); staff.reload() }} />
  if (!draft) return <LoadingCard />

  async function save(change) {
    const next = { ...draft, ...change }
    setDraft(next); setError(''); setSaved('')
    try {
      const { enabled, idleSeconds, lockAfterSale } = next
      await api('/api/auth/pos-lock/settings', { method: 'PUT', body: { businessId, enabled, idleSeconds, lockAfterSale } })
      setSaved('บันทึกแล้ว')
    } catch (failure) {
      setError(failure.message === 'PIN_UNAVAILABLE'
        ? 'ยังเปิดใช้ล็อกจอไม่ได้: เซิร์ฟเวอร์ยังไม่ได้ตั้งค่า ZURI_PIN_PEPPER กรุณาให้ผู้ดูแลระบบตั้งค่าก่อน'
        : 'บันทึกไม่สำเร็จ')
      setting.reload()
    }
  }
  const onOff = (label, key) => (
    <div className={row}>
      <span>{label}</span>
      <select className={select} aria-label={label} value={draft[key] ? 'on' : 'off'} onChange={(e) => save({ [key]: e.target.value === 'on' })}>
        <option value="off">ปิด</option><option value="on">เปิด</option>
      </select>
    </div>
  )

  return (
    <div className="max-w-[640px]">
      <PageHeader eyebrow="Commerce · Point of sale" title="ล็อกจอเครื่องขาย" subtitle={businessName} />
      <div className="grid gap-4">
        <Card>
          {onOff('เปิดใช้ล็อกจอ', 'enabled')}
          <div className={row}>
            <span>ล็อกเมื่อไม่มีการแตะจอ</span>
            <select className={select} aria-label="ล็อกเมื่อไม่มีการแตะจอ" value={draft.idleSeconds} onChange={(e) => save({ idleSeconds: Number(e.target.value) })}>
              {!IDLE_CHOICES.some(([value]) => value === draft.idleSeconds) && <option value={draft.idleSeconds}>{draft.idleSeconds} วินาที</option>}
              {IDLE_CHOICES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {onOff('ล็อกหลังขายเสร็จทุกบิล', 'lockAfterSale')}
          <div className={row}><span>ใส่ PIN ผิดได้</span><span className="font-bold">{draft.maxAttempts} ครั้ง แล้วต้องใช้รหัสผ่าน</span></div>
          {saved && <p role="status" className="text-xs text-muted">{saved}</p>}
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        </Card>
        <Card>
          <SectionTitle caption="เจ้าของตั้ง PIN ให้พนักงานได้ และจะรู้ PIN นั้น">PIN ของพนักงาน</SectionTitle>
          {(staff.data?.staff ?? []).map((person) => (
            <div key={person.personId} className="border-t border-[var(--border)] py-2 first:border-0">
              <div className="flex min-h-[44px] items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words">{person.displayName}{person.isOwner ? ' (เจ้าของ)' : ''}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className={`pill ${person.hasPin ? 'pill-done' : 'pill-planned'}`}>{person.blocked ? 'ถูกระงับ' : person.hasPin ? 'ตั้งแล้ว' : 'ยังไม่ตั้ง'}</span>
                  {(person.self || !person.isOwner) && <button type="button" className="btn min-h-[44px]" aria-label={`${person.hasPin ? 'ตั้งใหม่' : 'ตั้ง PIN'} ${person.displayName}`} onClick={() => setEditing(person.personId)}>{person.hasPin ? 'ตั้งใหม่' : 'ตั้ง PIN'}</button>}
                </span>
              </div>
              {editing === person.personId && <PinForm businessId={businessId} personId={person.personId} self={person.self} name={person.displayName} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); staff.reload() }} />}
            </div>
          ))}
        </Card>
      </div>
    </div>
  )
}
