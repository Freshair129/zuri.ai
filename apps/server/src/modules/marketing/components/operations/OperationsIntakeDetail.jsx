'use client'

// @req FR-162 — Intake detail guards response identity, preserves optimistic
// version writes and archives through the Marketing owner service.
// @spec SDD-089, SEC-001, SEC-003
// @tested tests/unit/marketing/marketing-operations-ui.test.js

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Card, ErrorState, PageHeader } from '@/components/ui'
import { LoadingCard, api, useFetch } from '@/modules/project-manager/components/useApi'
import { InlineNotice, MarketingDataState, ScopeNotice } from '../MarketingState'
import { PhasePill } from '../PhasePill'
import { intakePagePath, operationsIntakePath } from './operations-contract'
import OperationsIntakeForm from './OperationsIntakeForm'

export default function OperationsIntakeDetail({ businessId, intakeId }) {
  const router = useRouter()
  const detail = useFetch(businessId && intakeId ? operationsIntakePath(intakeId, businessId) : null, [businessId, intakeId])
  const intake = detail.data?.intake?.id === intakeId && detail.data?.intake?.businessId === businessId ? detail.data.intake : null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const update = async (fields) => {
    setBusy(true); setError(null)
    try { await api(operationsIntakePath(intake.id, businessId), { method: 'PATCH', body: { action: 'update', businessId, expectedVersion: intake.version, fields } }); await detail.reload() } catch (requestError) { setError(requestError.message) } finally { setBusy(false) }
  }
  const archive = async () => {
    setBusy(true); setError(null)
    try { await api(operationsIntakePath(intake.id, businessId), { method: 'PATCH', body: { action: 'archive', businessId, expectedVersion: intake.version } }); router.replace('/growth/operations?tab=intake') } catch (requestError) { setError(requestError.message); setBusy(false) }
  }
  if (!businessId) return <ScopeNotice />
  if (detail.loading && !intake) return <main className="mx-auto max-w-6xl p-5"><LoadingCard /></main>
  if (detail.error) return <main className="mx-auto max-w-6xl p-5"><ErrorState title="ไม่พบคำของานการตลาด" detail={detail.error} retry={detail.reload} /></main>
  if (!intake) return <main className="mx-auto max-w-6xl p-5"><ErrorState title="ไม่พบคำของานการตลาด" detail="คำของานที่ขอไม่อยู่ในธุรกิจที่เลือก" retry={detail.reload} /></main>
  return <main className="mx-auto max-w-6xl p-5 max-md:p-3">
    <PageHeader eyebrow="การตลาด / งานปฏิบัติการ / คำของาน" title={intake.title} subtitle={intake.objective} actions={<PhasePill status={intake.status} />} />
    <div className="mb-4 flex flex-wrap gap-2"><Link href="/growth/operations?tab=intake" className="btn"><ArrowLeft size={13} aria-hidden /> กลับไปหน้าคำของาน</Link>{intake.status !== 'ARCHIVED' && <button type="button" className="btn" onClick={archive} disabled={busy}>เก็บถาวร</button>}</div>
    {error && <div className="mb-4"><InlineNotice tone="error">{error}</InlineNotice></div>}
    <MarketingDataState loading={false} error={null} retry={detail.reload}>
      {intake.status === 'ARCHIVED' ? <Card><InlineNotice>คำของานนี้เก็บถาวรแล้วและอ่านได้อย่างเดียว</InlineNotice></Card> : <OperationsIntakeForm value={intake} busy={busy} submitLabel="บันทึกการเปลี่ยนแปลง" onSubmit={update} onCancel={() => router.push('/growth/operations?tab=intake')} />}
      <Card className="mt-4"><dl className="grid gap-3 text-xs md:grid-cols-2"><div><dt className="text-muted">เจ้าของความสามารถ</dt><dd className="font-semibold">{intake.capability}</dd></div><div><dt className="text-muted">วันที่ต้องการ</dt><dd className="font-semibold">{intake.requiredAt ? new Date(intake.requiredAt).toLocaleDateString('th-TH') : 'ไม่มีวันที่'}</dd></div><div><dt className="text-muted">รหัสผู้รับผิดชอบ</dt><dd className="font-semibold">{intake.responsibleOwnerId || 'ยังไม่มอบหมาย'}</dd></div><div><dt className="text-muted">เวอร์ชัน</dt><dd className="font-semibold">{intake.version}</dd></div><div className="md:col-span-2"><dt className="text-muted">หลักฐานอ้างอิง</dt><dd className="font-semibold">{intake.evidenceReference || 'ไม่มีหลักฐานอ้างอิง'}</dd></div></dl></Card>
    </MarketingDataState>
  </main>
}
