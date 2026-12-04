'use client'

// @req FR-060 — read-only presentation of the Business Home first-run checklist.
// @spec SDD-033 — renders what `buildFirstRunChecklist` derived; no state, no writes.
// @tested tests/unit/first-run-checklist.test.js

import Link from 'next/link'
import { Check, Circle } from 'lucide-react'
import { Card, SectionTitle } from '@/components/ui'

export default function FirstRunChecklistCard({ checklist }) {
  if (!checklist?.visible) return null
  return (
    <Card className="mb-4" data-testid="first-run-checklist">
      <SectionTitle caption={`ทำแล้ว ${checklist.doneCount} จาก ${checklist.total} ขั้นตอน`}>เริ่มต้นใช้งาน</SectionTitle>
      <ul className="space-y-2">
        {checklist.steps.map((step) => (
          <li key={step.id}>
            <Link href={step.href} className="flex items-start gap-3 rounded-xl border border-[var(--border)] p-3 hover:bg-[var(--brand-surface)]">
              {step.done
                ? <Check size={16} className="mt-0.5 shrink-0 text-[var(--brand-dark)]" aria-label="เสร็จแล้ว" />
                : <Circle size={16} className="mt-0.5 shrink-0 text-muted" aria-label="ยังไม่ได้ทำ" />}
              <span className="min-w-0">
                <span className={`block text-xs font-bold ${step.done ? 'line-through opacity-60' : ''}`}>{step.label}</span>
                <span className="block text-[10px] text-muted">{step.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}
