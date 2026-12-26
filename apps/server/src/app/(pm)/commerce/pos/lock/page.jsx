'use client'

import PosLockSettings from '@/modules/identity/ui/PosLockSettings'
import { Card } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'

// @req FR-301 — the OWNER's screen-lock and staff PIN screen of the selected Business.
// @spec SDD-115, ADR-127
// @tested tests/e2e/fr301-pos-screen-lock.spec.js

export default function PosLockSettingsPage() {
  const business = useScope().shell.activeBusiness
  if (!business) return <Card><p className="text-sm text-muted">เลือก Business ก่อน</p></Card>
  return <PosLockSettings key={business.id} businessId={business.id} businessName={business.name} />
}
