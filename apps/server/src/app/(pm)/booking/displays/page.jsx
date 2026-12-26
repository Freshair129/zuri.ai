'use client'

// @req FR-310 — register, pair and revoke queue displays.
// @spec ADR-130
// @tested tests/integration/fr310-walk-in-queue.test.js
import { useState } from 'react'
import { Card, EmptyState, ErrorState, Field, SectionTitle, StatusPill } from '@/components/ui'
import BookingScreen from '@/modules/booking/components/BookingScreen'
import { bangkokDate, bangkokTime, thaiError, useSubmit } from '@/modules/booking/components/booking-client'
import { api, LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'

const STATE = {
  PENDING: { tone: 'PLANNED', label: 'รอจับคู่' },
  PAIRED: { tone: 'ACTIVE', label: 'ใช้งานอยู่' },
  EXPIRED: { tone: 'BLOCKED', label: 'รหัสหมดอายุ' },
  REVOKED: { tone: 'CANCELLED', label: 'ยกเลิกแล้ว' },
}

function DeviceRow({ device, onChanged }) {
  const submit = useSubmit()
  const revoke = () => submit.run(async () => {
    if (!window.confirm(`ยกเลิกจอ “${device.name}”? จอจะหยุดแสดงคิวทันที`)) return
    try {
      await api(`/api/booking/displays/${device.id}/revoke`, { method: 'POST', body: { version: device.version } })
      await onChanged()
    } catch (failure) {
      submit.fail(failure)
    }
  })
  const { tone, label } = STATE[device.state]
  return (
    <li className="flex items-center gap-3 border-t border-[var(--border)] py-3 first:border-t-0">
      <div className="min-w-0 flex-1 text-xs">
        <p className="text-sm font-bold">{device.name}</p>
        <p className="text-muted">
          {device.lastSeenAt ? `ติดต่อล่าสุด ${bangkokDate(device.lastSeenAt)} ${bangkokTime(device.lastSeenAt)}` : 'ยังไม่เคยเชื่อมต่อ'}
        </p>
        {submit.error && <p role="alert" className="text-red-700">{submit.error}</p>}
      </div>
      <StatusPill status={tone} label={label} />
      {device.state !== 'REVOKED' && <button type="button" className="btn" disabled={submit.busy} onClick={revoke}>ยกเลิกจอ</button>}
    </li>
  )
}

function Displays({ business, branch }) {
  const list = useFetch(`/api/booking/displays?businessId=${business.id}&branchId=${branch.id}`)
  const [name, setName] = useState('')
  const [pairing, setPairing] = useState(null)
  const submit = useSubmit()

  const add = (event) => {
    event.preventDefault()
    submit.run(async () => {
      try {
        const created = await api('/api/booking/displays', { method: 'POST', body: { businessId: business.id, branchId: branch.id, name } })
        setPairing(created)
        setName('')
        await list.reload()
      } catch (failure) {
        submit.fail(failure)
      }
    })
  }

  return (
    <div className="grid grid-cols-2 items-start gap-4 max-md:grid-cols-1">
      <Card>
        <SectionTitle caption="จอแสดงเฉพาะหมายเลขคิว ไม่แสดงชื่อหรือเบอร์โทร">เพิ่มจอเรียกคิว</SectionTitle>
        <form onSubmit={add}>
          <Field label="ชื่อจอ"><input className="input w-full" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น ทีวีหน้าร้าน" /></Field>
          {submit.error && <p role="alert" className="mb-2 text-xs text-red-700">{submit.error}</p>}
          <button type="submit" className="btn btn-primary min-h-[44px] w-full" disabled={submit.busy}>สร้างรหัสจับคู่</button>
        </form>
        {pairing && (
          <div role="status" className="mt-3 rounded-xl border border-[var(--border)] p-3 text-center text-xs">
            <p>บนจอ เปิด <b className="break-all">{window.location.origin}/queue-display</b> แล้วกรอกรหัส</p>
            <p className="my-2 text-4xl font-bold tracking-widest" data-testid="pairing-code">{pairing.pairingCode}</p>
            <p className="text-muted">ใช้ได้ครั้งเดียว ถึงเวลา {bangkokTime(pairing.pairingExpiresAt)}</p>
            <button type="button" className="btn mt-2" onClick={() => { setPairing(null); list.reload() }}>ปิด</button>
          </div>
        )}
      </Card>
      <Card>
        <SectionTitle>จอของสาขานี้</SectionTitle>
        {list.error ? <ErrorState title="โหลดรายการจอไม่ได้" detail={thaiError(list.error)} retry={list.reload} />
          : !list.data ? <LoadingCard />
            : !list.data.length ? <EmptyState title="ยังไม่มีจอ" />
              : <ul>{list.data.map((device) => <DeviceRow key={device.id} device={device} onChanged={list.reload} />)}</ul>}
      </Card>
    </div>
  )
}

export default function DisplaysPage() {
  return (
    <BookingScreen title="จอเรียกคิว" modules={['walkInQueue']}>
      {(context) => <Displays key={context.branch.id} {...context} />}
    </BookingScreen>
  )
}
