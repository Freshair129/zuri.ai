'use client'

// @req FR-309, FR-310 — the booking overview: today's reservations and queue.
// @spec ADR-130
// @tested tests/unit/booking/booking-navigation.test.js
import Link from 'next/link'
import { Kpi, Card } from '@/components/ui'
import BookingScreen from '@/modules/booking/components/BookingScreen'
import { bangkokDate, bangkokInstant } from '@/modules/booking/components/booking-client'
import { businessHasCapability } from '@/lib/business-capabilities'
import { useFetch } from '@/modules/project-manager/components/useApi'

function Overview({ business, branch }) {
  const reserving = businessHasCapability(business, 'reservations')
  const queueing = businessHasCapability(business, 'walkInQueue')
  const where = `businessId=${business.id}&branchId=${branch.id}`
  const today = bangkokDate()
  const reservations = useFetch(reserving
    ? `/api/booking/reservations?${where}&from=${encodeURIComponent(bangkokInstant(today, '00:00'))}&to=${encodeURIComponent(bangkokInstant(today, '00:00', 1440))}`
    : null)
  const tickets = useFetch(queueing ? `/api/booking/queue-tickets?${where}` : null)
  const upcoming = reservations.data?.filter((row) => ['PENDING', 'CONFIRMED'].includes(row.status)).length
  const waiting = tickets.data?.filter((row) => row.status === 'WAITING').length

  return (
    <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
      {reserving && <Link href="/booking/reservations"><Kpi label="การจองวันนี้ที่รอมา" value={upcoming ?? '…'} meta="ดูรายการจอง" /></Link>}
      {queueing && <Link href="/booking/queue"><Kpi label="คิวที่กำลังรอ" value={waiting ?? '…'} meta="เปิดหน้าคิว" /></Link>}
      <Card>
        <p className="text-xs font-bold">ตั้งค่า</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Link className="btn" href="/booking/setup">โต๊ะและเวลาเปิด</Link>
          {queueing && <Link className="btn" href="/booking/displays">จอเรียกคิว</Link>}
        </div>
      </Card>
    </div>
  )
}

export default function BookingPage() {
  return (
    <BookingScreen title="จองและคิว" modules={['reservations', 'walkInQueue']}>
      {(context) => <Overview key={context.branch.id} {...context} />}
    </BookingScreen>
  )
}
