'use client'

// @req FR-307 — the Warehouse slot's page: a place-first view over the
//   Inventory ledger, hidden in all but name when the Business keeps no stock.
// @req FR-169 — a Business that turned `physicalStock` off has no warehouse.
// @spec ADR-129
// @tested tests/e2e/fr307-warehouse-console.spec.js

import { Card, PageHeader } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { businessHasCapability } from '@/lib/business-capabilities'
import WarehouseConsole from '@/modules/inventory/components/warehouse/WarehouseConsole'

export default function WarehousePage() {
  const { currentBusiness } = useScope()
  const off = currentBusiness && !businessHasCapability(currentBusiness, 'physicalStock')
  if (currentBusiness?.id && !off) return <WarehouseConsole key={currentBusiness.id} businessId={currentBusiness.id} />
  return <div className="space-y-4">
    <PageHeader title="คลังสินค้า" />
    <Card className="p-4 text-sm">{off ? 'Business นี้ปิดการใช้สต็อกสินค้าจริง เปิดได้ที่หน้าตั้งค่า' : 'เลือก Business ก่อนเพื่อดูคลังสินค้า'}</Card>
  </div>
}
