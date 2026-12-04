'use client'

// @req FR-185 — deterministic AskMarketing read-only UI exposes source state
// and never offers an action or provider call.
// @spec SDD-086, SEC-001, SEC-003
// @tested tests/e2e/marketing-p5.spec.js

import { useEffect, useRef, useState } from 'react'
import { Card, PageHeader, SectionTitle } from '@/components/ui'
import { marketingStatusLabelTh } from './marketing-labels-th'
import { api } from '@/modules/project-manager/components/useApi'
import { ScopeNotice } from './MarketingState'
import { PhasePill } from './PhasePill'

const SECTION_SOURCE_NAMES = Object.freeze({
  campaigns: 'MARKETING_CAMPAIGNS',
  operations: 'MARKETING_OPERATIONS',
  verifiedRevenue: 'VERIFIED_REVENUE',
})

function formatThbFromSatang(value) {
  if (value === null || value === undefined || value === '') return 'ไม่มีข้อมูล'
  const satang = Number(value)
  if (!Number.isFinite(satang)) return 'ไม่มีข้อมูล'
  return `${(satang / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท`
}

function measurementWindowLabel(window) {
  if (!window || typeof window !== 'object') return 'ไม่มีข้อมูล (ไม่มีหลักฐานช่วงเวลา)'
  const from = window.from ?? null
  const to = window.to ?? null
  if (from === null && to === null) return 'ตลอดช่วงเวลา (ไม่จำกัดวันเริ่มและสิ้นสุด)'
  if (from === null) return `ตั้งแต่ข้อมูลแรกสุดจนถึง ${to}`
  if (to === null) return `ตั้งแต่ ${from} เป็นต้นไป (ไม่จำกัดวันสิ้นสุด)`
  return `${from} ถึง ${to}`
}

function sourceForSection(section, sources) {
  const sourceName = SECTION_SOURCE_NAMES[section.key]
  return sourceName ? sources.find((item) => item.source === sourceName) : null
}

function stateForSection(section, sources) {
  return section.state || sourceForSection(section, sources)?.state || 'UNKNOWN'
}

function displaySectionValue(section, field, state) {
  const value = section[field]
  if (value === null || value === undefined || value === '') return state === 'UNKNOWN' ? 'ไม่ทราบ' : 'ไม่มีข้อมูล'
  if (section.key === 'verifiedRevenue' && field === 'value') return formatThbFromSatang(value)
  return String(value)
}

export default function AskMarketingWorkspace({ businessId }) {
  const [question, setQuestion] = useState('overview')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const mountedRef = useRef(true)
  const requestSequenceRef = useRef(0)
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false } }, [])
  useEffect(() => {
    requestSequenceRef.current += 1
    setResult(null)
    setLoading(false)
  }, [businessId])
  if (!businessId) return <ScopeNotice />
  const sources = Array.isArray(result?.sources) ? result.sources : []
  const sections = Array.isArray(result?.answer?.sections) ? result.answer.sections : []
  const unavailable = Array.isArray(result?.unavailable) ? result.unavailable : []
  async function ask(event) {
    event.preventDefault()
    const requestId = ++requestSequenceRef.current
    setLoading(true)
    try {
      const next = await api('/api/growth/ask-marketing', { method: 'POST', body: { businessId, question } })
      if (mountedRef.current && requestSequenceRef.current === requestId) setResult(next)
    } catch (error) {
      if (mountedRef.current && requestSequenceRef.current === requestId) setResult({ state: 'UNKNOWN', unavailable: [{ source: 'ASK_MARKETING', reasonCode: error.message }] })
    } finally {
      if (mountedRef.current && requestSequenceRef.current === requestId) setLoading(false)
    }
  }
  return <main className="mx-auto max-w-3xl min-w-0 p-5 max-md:p-3"><PageHeader eyebrow="การตลาด" title="ถามข้อมูลการตลาด" subtitle="คำตอบแบบอ่านอย่างเดียวที่ตายตัว อ้างอิงจากข้อมูลของเจ้าของข้อมูล" /><Card><form onSubmit={ask} className="flex flex-wrap items-end gap-2 sm:flex-nowrap"><input aria-label="คำถามเกี่ยวกับการตลาด" value={question} onChange={(event) => setQuestion(event.target.value)} className="input min-w-0 flex-1" /><button className="btn btn-primary shrink-0" disabled={loading}>{loading ? 'กำลังอ่าน…' : 'ถาม'}</button></form>{result && <div className="mt-5 min-w-0" aria-live="polite"><div className="flex items-start justify-between gap-2"><SectionTitle caption={result.intentType || 'ไม่มีการจัดประเภท'}>ผลลัพธ์</SectionTitle><PhasePill status={result.state || 'UNKNOWN'} /></div>{sections.length ? <div className="space-y-2">{sections.map((section) => { const state = stateForSection(section, sources); const hasCount = Object.prototype.hasOwnProperty.call(section, 'count'); const hasValue = Object.prototype.hasOwnProperty.call(section, 'value'); return <div key={section.key} className="min-w-0 rounded-lg border border-[var(--border)] p-3 text-xs"><div className="flex items-start justify-between gap-2"><strong className="min-w-0 break-words">{section.title || section.key}</strong><PhasePill status={state} /></div><div className="mt-2 grid gap-1 text-muted">{hasCount && <p className="break-words">จำนวน: {displaySectionValue(section, 'count', state)}</p>}{hasValue && <p className="break-words">ค่า: {displaySectionValue(section, 'value', state)}</p>}<p className="break-words">ช่วงเวลาที่วัดผล: {measurementWindowLabel(section.window)}</p></div></div> })}</div> : <p className="break-words rounded-lg bg-[var(--brand-tint)] p-3 text-xs">ยังไม่มีคำตอบที่วัดได้สำหรับคำถามนี้</p>}<section className="mt-5" aria-label="หลักฐานจากแหล่งข้อมูลของเจ้าของข้อมูล"><SectionTitle caption="แต่ละแหล่งเก็บสถานะ ข้อมูลอ้างอิง และช่วงเวลาที่วัดผลของตัวเอง">หลักฐานจากแหล่งข้อมูล</SectionTitle>{sources.length ? <div className="space-y-2">{sources.map((item, index) => <div key={`${item.owner || 'OWNER'}-${item.source || 'SOURCE'}-${index}`} className="flex min-w-0 items-start justify-between gap-3 rounded-lg border border-[var(--border)] p-3"><div className="min-w-0 flex-1"><p className="break-words text-xs font-bold">{item.owner || 'OWNER'} · {item.source || 'SOURCE'}</p><p className="mt-1 break-words text-[10px] text-muted">สถานะ: {marketingStatusLabelTh(item.state || 'UNKNOWN')}</p><p className="mt-1 break-words text-[10px] text-muted">ช่วงเวลาที่วัดผล: {measurementWindowLabel(item.window)}</p>{item.sourceVersion && <p className="mt-1 break-all text-[10px] text-muted">เวอร์ชันแหล่งข้อมูล: {item.sourceVersion}</p>}{item.ref && <p className="mt-1 break-all text-[10px] text-muted">อ้างอิง: {item.ref}</p>}{item.reasonCode && <p className="mt-1 break-all text-[10px] text-muted">เหตุผล: {item.reasonCode}</p>}</div><PhasePill status={item.state || 'UNKNOWN'} /></div>)}</div> : <p className="break-words rounded-lg bg-[var(--brand-tint)] p-3 text-xs">หลักฐานจากแหล่งข้อมูล: ไม่มีข้อมูล</p>}</section>{unavailable.length > 0 && <ul className="mt-3 space-y-1 text-[11px] text-muted">{unavailable.map((item, index) => <li className="break-all" key={`${item.source || 'SOURCE'}-${index}`}>{item.source || 'SOURCE'}: {item.reasonCode || 'UNKNOWN'}</li>)}</ul>}</div>}</Card></main>
}
