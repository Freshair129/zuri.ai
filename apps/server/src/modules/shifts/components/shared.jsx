'use client'

// @req FR-315 — the frame the three shift screens share: the Business from the
//   shell, the Branch picker, the tabs, the module-off and refusal states.
// @spec ADR-132
// @tested tests/unit/shifts/shifts-labels.test.js
import Link from 'next/link'
import { useState } from 'react'
import { Card, EmptyState, ErrorState, ModuleTabs, PageHeader } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import { refusalText } from './labels'

const TABS = [
  { key: 'board', label: 'ตอนนี้', path: '/people/shifts' },
  { key: 'schedule', label: 'ตารางกะ', path: '/people/shifts/schedule' },
  { key: 'settings', label: 'ตั้งค่ากะ', path: '/people/shifts/settings' },
]

export default function ShiftsFrame({ title, subtitle, managerOnly = false, actions, children }) {
  const scope = useScope()
  const businessId = scope.shell.activeBusinessId
  const [chosen, setChosen] = useState(null)
  const query = businessId ? new URLSearchParams({ businessId, ...(chosen?.businessId === businessId ? { branchId: chosen.branchId } : {}) }) : null
  const setup = useFetch(query ? `/api/shifts/setup?${query}` : null, [], `shifts:${businessId}`)

  const data = setup.data
  const tabs = data && !data.canManage ? TABS.filter((tab) => tab.key !== 'settings') : TABS
  let body
  if (setup.error === 'MODULE_DISABLED') {
    body = (
      <Card>
        <EmptyState
          title="ธุรกิจนี้ยังไม่ได้เปิดใช้ระบบกะพนักงาน"
          hint="เจ้าของธุรกิจเปิดได้ที่หน้าตั้งค่า"
          action={<Link href="/settings" className="btn btn-primary">ไปหน้าตั้งค่า</Link>}
        />
      </Card>
    )
  } else if (setup.error) {
    body = <ErrorState title="เปิดหน้านี้ไม่ได้" detail={refusalText(setup.error)} retry={setup.reload} />
  } else if (!data) {
    body = <LoadingCard />
  } else if (!data.branchId) {
    body = <Card><EmptyState title="ยังไม่มีสาขา" hint="เพิ่มสาขาก่อน จึงจะจัดกะได้" /></Card>
  } else if (managerOnly && !data.canManage) {
    body = <Card><EmptyState title="หน้านี้สำหรับผู้จัดการกะ" /></Card>
  } else {
    body = children({ setup: data, businessId, branchId: data.branchId, reloadSetup: setup.reload })
  }

  return (
    <div>
      <PageHeader
        eyebrow="ทีมงานและบุคลากร · กะพนักงาน"
        title={title}
        subtitle={subtitle}
        actions={data?.branches?.length > 0 && (
          <>
            <select
              className="input"
              aria-label="สาขา"
              value={data.branchId ?? ''}
              onChange={(event) => setChosen({ businessId, branchId: event.target.value })}
            >
              {data.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
            {actions}
          </>
        )}
      />
      <ModuleTabs tabs={tabs} />
      {body}
    </div>
  )
}
