'use client'

// @req FR-308 — the owner switches the restaurant modules on or off, one by one
//   or all together with the preset. The server re-checks OWNER on every write.
// @spec ADR-130
// @tested tests/integration/fr309-fr310-booking-routes.test.js
import Link from 'next/link'
import { Card, SectionTitle } from '@/components/ui'
import { BUSINESS_CAPABILITIES, BUSINESS_PRESETS, businessHasCapability } from '@/lib/business-capabilities'
import { api, useFetch } from '@/modules/project-manager/components/useApi'
import { useSubmit } from './booking-client'

const LABELS = { reservations: 'การจองล่วงหน้า', walkInQueue: 'คิวหน้าร้านและจอเรียกคิว', tableService: 'ผังโต๊ะและการนั่งโต๊ะ' }

export default function RestaurantModulesCard({ scope }) {
  const business = scope.shell.activeBusiness
  const viewer = useFetch('/api/viewer')
  const submit = useSubmit()
  if (!business) return null
  const isOwner = viewer.data?.ownedBusinessIds?.includes(business.id) ?? false
  const modules = BUSINESS_PRESETS.restaurant
  const unbuilt = modules.filter((key) => !BUSINESS_CAPABILITIES[key].built)
  const anyOn = modules.some((key) => businessHasCapability(business, key))

  const write = (path, method, body) => submit.run(async () => {
    try {
      await api(`/api/businesses/${business.id}/${path}`, { method, body: { version: business.version, ...body } })
    } catch (failure) {
      submit.fail(failure)
    }
    await scope.refresh()
  })

  return (
    <Card>
      <SectionTitle caption="ปิดอยู่เป็นค่าเริ่มต้น เปิดแล้วจะมีเมนู “จองและคิว” และผังโต๊ะจะมีเมนู “ร้านอาหาร”">โมดูลร้านอาหาร</SectionTitle>
      {modules.map((key) => {
        const enabled = businessHasCapability(business, key)
        const built = BUSINESS_CAPABILITIES[key].built
        return (
          <label key={key} className="mb-2 flex items-center gap-2 text-xs">
            <input
              type="checkbox" checked={enabled} aria-label={LABELS[key]} disabled={submit.busy || !isOwner || !built}
              onChange={() => write('capabilities', 'PATCH', { capability: key, enabled: !enabled })}
            />
            {LABELS[key]}{built ? '' : ' (ยังไม่พร้อม)'}
          </label>
        )
      })}
      <button
        type="button" className="btn" disabled={submit.busy || !isOwner || unbuilt.length > 0}
        onClick={() => write('preset', 'POST', { preset: 'restaurant' })}
      >
        เปิดชุดร้านอาหารทั้งหมด
      </button>
      {unbuilt.length > 0 && <p className="mt-1 text-[10px] text-muted">เปิดทั้งชุดได้เมื่อ {unbuilt.map((key) => LABELS[key]).join(', ')} พร้อมใช้</p>}
      {anyOn && <Link className="mt-2 block text-xs font-bold underline" href="/booking">ไปที่จองและคิว</Link>}
      {!isOwner && <p className="mt-2 text-[10px] text-muted">เฉพาะ OWNER ของ Business นี้ที่ปรับได้</p>}
      {submit.error && <p role="alert" className="mt-2 text-[11px] text-red-700">{submit.error}</p>}
    </Card>
  )
}
