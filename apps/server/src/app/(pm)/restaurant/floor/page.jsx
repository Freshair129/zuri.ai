'use client'

// @req FR-311, FR-313 — the restaurant floor: the POS / tablet view of the one
//   floor plan, with its separate edit mode.
// @spec ADR-131 (POS view first)
// @tested tests/e2e/fr311-restaurant-floor.spec.js

import { Card, PageHeader } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { businessHasCapability } from '@/lib/business-capabilities'
import FloorConsole from '@/modules/restaurant/ui/FloorConsole'

export default function RestaurantFloorPage() {
  const scope = useScope()
  const business = scope.shell.activeBusiness
  const off = business && !businessHasCapability(business, 'tableService')
  if (business?.id && !off) return <FloorConsole key={business.id} businessId={business.id} />
  return <div className="space-y-4">
    <PageHeader title="ผังร้าน" />
    <Card className="p-4 text-sm">{off ? 'Business นี้ยังไม่เปิดใช้งานโต๊ะและผังร้าน เปิดได้ที่หน้าตั้งค่า' : 'เลือก Business ก่อนเพื่อดูผังร้าน'}</Card>
  </div>
}
