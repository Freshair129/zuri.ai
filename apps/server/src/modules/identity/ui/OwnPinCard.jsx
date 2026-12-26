'use client'

// @req FR-301 — a person sets their own counter PIN from the profile page; an
// OWNER also reaches the screen-lock settings from here.
// @spec SDD-115, ADR-127
// @tested tests/e2e/fr301-pos-screen-lock.spec.js

import { useState } from 'react'
import Link from 'next/link'
import { Card, SectionTitle } from '@/components/ui'
import { useFetch } from '@/modules/project-manager/components/useApi'
import { useScope } from '@/context/ScopeContext'
import PinForm from './PinForm'

export default function OwnPinCard({ personId, name }) {
  const mine = useFetch('/api/auth/pos-lock/pins')
  const { select } = useScope()
  const [editing, setEditing] = useState(null)
  const businesses = mine.data?.businesses ?? []
  if (!businesses.length) return null

  return (
    <Card>
      <SectionTitle caption="ใช้ปลดล็อกจอเครื่องขาย ได้สิทธิ์แคชเชียร์เท่านั้น">PIN เครื่องขาย</SectionTitle>
      {businesses.map((business) => (
        <div key={business.businessId} className="border-t border-[var(--border)] py-2 first:border-0">
          <div className="flex min-h-[44px] items-center justify-between gap-2 text-xs">
            <span className="min-w-0 break-words">{business.businessName} · {business.hasPin ? 'ตั้งแล้ว' : 'ยังไม่ตั้ง'}{business.enabled ? '' : ' · ล็อกจอปิดอยู่'}</span>
            <button type="button" className="btn min-h-[44px] shrink-0" aria-label={`ตั้ง PIN ของฉัน ${business.businessName}`} onClick={() => setEditing(business.businessId)}>{business.hasPin ? 'ตั้งใหม่' : 'ตั้ง PIN'}</button>
          </div>
          {business.isOwner && <Link href="/commerce/pos/lock" className="text-xs underline" onClick={() => select({ businessId: business.businessId })}>ตั้งค่าล็อกจอและ PIN พนักงาน</Link>}
          {editing === business.businessId && <PinForm businessId={business.businessId} personId={personId} self name={name} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); mine.reload() }} />}
        </div>
      ))}
    </Card>
  )
}
