'use client'

// @req FR-309, FR-310 — the frame of a booking screen: selected Business, chosen
//   Branch, and a plain message when the module is off or no Branch exists.
// @spec ADR-130; SEC-001 — every API call is checked again on the server.
// @tested tests/unit/booking/booking-navigation.test.js
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { EmptyState, ErrorState, PageHeader } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { businessHasCapability } from '@/lib/business-capabilities'
import { LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { thaiError } from './booking-client'

const BRANCH_KEY = 'zuri-booking-branch'

export default function BookingScreen({ title, subtitle, modules, allowNoBranch = false, children }) {
  const scope = useScope()
  const business = scope.shell.activeBusiness
  const enabled = business ? modules.filter((key) => businessHasCapability(business, key)) : []
  const branches = useFetch(business && enabled.length ? `/api/booking/branches?businessId=${business.id}` : null)
  const [chosen, setChosen] = useState(null)

  useEffect(() => {
    try { setChosen(localStorage.getItem(BRANCH_KEY)) } catch {}
  }, [])

  const list = branches.data ?? []
  const branch = list.find((entry) => entry.id === chosen) ?? list[0] ?? null
  const pick = (id) => {
    setChosen(id)
    try { localStorage.setItem(BRANCH_KEY, id) } catch {}
  }

  const header = (
    <PageHeader
      eyebrow="จองและคิว"
      title={title}
      subtitle={subtitle}
      actions={list.length > 1 && (
        <select className="input !w-auto" aria-label="สาขา" value={branch?.id ?? ''} onChange={(event) => pick(event.target.value)}>
          {list.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
      )}
    />
  )

  let body
  if (!business) body = <LoadingCard />
  else if (!enabled.length) {
    body = <EmptyState title="โมดูลนี้ยังไม่ได้เปิดใช้" hint="เจ้าของธุรกิจเปิดได้ที่หน้าตั้งค่า" action={<Link className="btn" href="/settings">ไปที่ตั้งค่า</Link>} />
  } else if (branches.error) body = <ErrorState title="เปิดหน้านี้ไม่ได้" detail={thaiError(branches.error)} retry={branches.reload} />
  else if (!branches.data) body = <LoadingCard />
  else if (!branch && !allowNoBranch) {
    body = <EmptyState title="ยังไม่มีสาขา" hint="เพิ่มสาขาก่อนจึงจะใช้การจองและคิวได้" action={<Link className="btn" href="/booking/setup">เพิ่มสาขา</Link>} />
  } else body = children({ business, branch, reloadBranches: branches.reload })

  return (
    <div>
      {header}
      {body}
    </div>
  )
}
