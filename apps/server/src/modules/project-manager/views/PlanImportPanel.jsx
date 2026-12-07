'use client'

// Agent plan import: paste PlanEnvelope JSON → validate → dry-run preview
// (inserts/updates/conflicts) → confirm transactional commit. Plans are data,
// never executed.

import { useRef, useState } from 'react'
import { FileSpreadsheet, Download, WandSparkles } from 'lucide-react'
import { PageHeader, Card, SectionTitle, EmptyState } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { api, useFetch } from '../components/useApi'
import HumanPlanBuilderModal from '../components/HumanPlanBuilderModal'

const SAMPLE_HINT = 'วาง PlanEnvelope JSON (schemaVersion "1.0") — ดูตัวอย่างที่ contracts/sample-plan.json'

export default function PlanImportPanel({ projectId }) {
  const scope = useScope()
  const [text, setText] = useState('')
  const [workspaceId, setWorkspaceId] = useState('')
  // Project-scoped import page targets that project's workspace by default.
  const { data: contextProject } = useFetch(projectId ? `/api/projects/${projectId}` : null)
  const effectiveWorkspaceId = workspaceId || contextProject?.workspaceId || ''
  const [dryRun, setDryRun] = useState(null)
  const [errors, setErrors] = useState(null)
  const [committed, setCommitted] = useState(null)
  const [busy, setBusy] = useState(false)
  const [builderOpen, setBuilderOpen] = useState(false)
  const fileRef = useRef(null)

  // FR-018 — Excel surface: upload → convert (per-row errors) → same pipeline.
  const uploadXlsx = async (file) => {
    if (!file) return
    setBusy(true)
    setErrors(null)
    setCommitted(null)
    setDryRun(null)
    try {
      const form = new FormData()
      form.append('file', file)
      if (effectiveWorkspaceId) form.append('workspaceId', effectiveWorkspaceId)
      if (projectId) form.append('projectId', projectId)
      const res = await fetch('/api/import/xlsx', { method: 'POST', body: form })
      const result = await res.json()
      if (result.envelope) {
        // Surface the converted envelope so confirm reuses the shared commit path.
        setText(JSON.stringify(result.envelope, null, 2))
      }
      if (!result.valid) {
        setErrors(result.errors)
        if (result.preview) setDryRun(result)
      } else {
        setDryRun(result)
      }
    } catch (err) {
      setErrors([err.message])
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const parsePlan = () => {
    try {
      return JSON.parse(text)
    } catch {
      setErrors(['ข้อมูลที่วางไม่ใช่ JSON ที่ถูกต้อง'])
      return null
    }
  }

  const runDry = async (planOverride = null) => {
    setErrors(null)
    setCommitted(null)
    setDryRun(null)
    const plan = planOverride || parsePlan()
    if (!plan) return
    setBusy(true)
    try {
      const result = await api('/api/import/dry-run', {
        method: 'POST',
        body: { plan, workspaceId: effectiveWorkspaceId || undefined, projectId },
      })
      if (!result.valid && !result.preview) {
        setErrors(result.errors)
      } else {
        setDryRun(result)
        if (!result.valid) setErrors(result.errors)
      }
    } catch (err) {
      setErrors([err.message])
    } finally {
      setBusy(false)
    }
  }

  const generateHumanPlan = (plan) => {
    setBuilderOpen(false)
    setText(JSON.stringify(plan, null, 2))
    void runDry(plan)
  }

  const commit = async () => {
    const plan = parsePlan()
    if (!plan) return
    setBusy(true)
    try {
      const result = await api('/api/import/commit', {
        method: 'POST',
        body: { plan, workspaceId: effectiveWorkspaceId || undefined, projectId },
      })
      if (result.committed) {
        setCommitted(result)
        setDryRun(null)
        scope.refresh()
      } else {
        setErrors(result.errors)
      }
    } catch (err) {
      setErrors([err.message])
    } finally {
      setBusy(false)
    }
  }

  const PreviewList = ({ title, rows, tone }) => (
    <div>
      <p className="mb-1 text-[10px] font-extrabold uppercase tracking-wide text-muted">{title} ({rows.length})</p>
      {rows.length === 0 ? (
        <p className="text-[10px] text-muted">ไม่มี</p>
      ) : (
        <ul className="space-y-1">
          {rows.map((r, i) => (
            <li key={i} className="rounded-lg px-2 py-1 text-[10px]" style={{ background: tone.bg, color: tone.fg }}>
              <b>{r.kind}</b> {r.code} — {r.title || r.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  )

  return (
    <div>
      <PageHeader
        eyebrow="นำเข้าแผนจาก Agent"
        title="นำเข้า Plan Envelope"
        subtitle="ฟอร์มกรอกเอง ไฟล์ Excel หรือ JSON จาก Agent จะรวมเป็น PlanEnvelope เดียวกัน: ตรวจสอบ → ทดลองนำเข้า (dry run) → ยืนยัน"
        actions={
          <button type="button" className="btn btn-primary flex items-center gap-1.5" onClick={() => setBuilderOpen(true)}>
            <WandSparkles size={13} aria-hidden /> สร้างแผนด้วยฟอร์ม
          </button>
        }
      />
      <div className="grid grid-cols-[1.2fr_1fr] gap-4 max-md:grid-cols-1">
        <div>
        <Card className="mb-4" warm>
          <SectionTitle caption="ไม่ต้องเขียน JSON เอง — กรอกเป้าหมาย สายงาน และงานเริ่มต้น แล้วระบบจะสร้าง JSON ให้ตรวจสอบ">
            สร้างแผนด้วยฟอร์ม
          </SectionTitle>
          <button type="button" className="btn btn-primary flex items-center gap-1.5" onClick={() => setBuilderOpen(true)}>
            <WandSparkles size={13} aria-hidden /> เปิดฟอร์มสร้าง Plan
          </button>
        </Card>
        <Card className="mb-4">
          <SectionTitle caption="สำหรับข้อมูลในกระดาษ/ไฟล์เดิม — แบบฟอร์ม generate จาก schema ของระบบ (dropdown ครบ ไม่ drift)">
            แบบฟอร์ม Excel
          </SectionTitle>
          <div className="flex flex-wrap items-center gap-2">
            <a className="btn flex items-center gap-1.5" href="/api/import/template" download>
              <Download size={13} aria-hidden /> ดาวน์โหลดแบบฟอร์ม
            </a>
            <label className="btn btn-primary flex cursor-pointer items-center gap-1.5">
              <FileSpreadsheet size={13} aria-hidden /> {busy ? 'กำลังตรวจ…' : 'อัปโหลดไฟล์ที่กรอกแล้ว'}
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx"
                className="hidden"
                aria-label="อัปโหลดไฟล์ Excel ที่กรอกแล้ว"
                onChange={(e) => uploadXlsx(e.target.files?.[0])}
                disabled={busy}
              />
            </label>
          </div>
          <p className="mt-2 text-[10px] text-muted">
            ระบบตรวจรายแถว (บอกชีต + เลขแถวที่ผิด) แล้วแสดงพรีวิวก่อน — ยืนยันด้วยปุ่มเดียวกับ JSON
          </p>
        </Card>
        <Card>
          <SectionTitle caption={SAMPLE_HINT}>JSON ของแผน</SectionTitle>
          <textarea
            className="input h-72 font-mono text-[10px]"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder='{ "schemaVersion": "1.0", "project": { ... }, "workstreams": [ ... ] }'
            aria-label="JSON ของ Plan envelope"
          />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select className="input w-auto" value={effectiveWorkspaceId} onChange={(e) => setWorkspaceId(e.target.value)} aria-label="เลือก Space ปลายทางเอง">
              <option value="">Space ตามขอบเขตของแผน</option>
              {scope.scopedWorkspaces.map((w) => (
                <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
              ))}
            </select>
            <button type="button" className="btn" onClick={() => runDry()} disabled={busy || !text.trim()}>
              {busy ? 'กำลังทำงาน…' : 'ตรวจสอบและทดลองนำเข้า (dry run)'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={commit}
              disabled={busy || !dryRun || !dryRun.valid}
              title={!dryRun ? 'ทดลองนำเข้า (dry run) ก่อน' : !dryRun.valid ? 'แก้ไขข้อขัดแย้งก่อน' : 'นำเข้าในธุรกรรมเดียว'}
            >
              ยืนยันนำเข้า
            </button>
          </div>
        </Card>
        </div>
        <div>
          {errors && (
            <Card className="mb-3" role="alert">
              <SectionTitle>ข้อผิดพลาดจากการตรวจสอบ</SectionTitle>
              <ul className="space-y-1">
                {errors.map((e, i) => (
                  <li key={i} className="rounded-lg px-2 py-1 text-[10px]" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>
                    {e}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {dryRun?.preview && (
            <Card className="mb-3">
              <SectionTitle caption={`Space ปลายทาง: ${dryRun.workspace?.code || '?'} — ยังไม่มีการเขียนข้อมูลใด ๆ`}>
                พรีวิวทดลองนำเข้า (dry run)
              </SectionTitle>
              <div className="space-y-3">
                <PreviewList title="เพิ่มใหม่" rows={dryRun.preview.inserts} tone={{ bg: 'var(--success-bg)', fg: 'var(--success)' }} />
                <PreviewList title="อัปเดต" rows={dryRun.preview.updates} tone={{ bg: 'var(--rest-blue)', fg: 'var(--rest-blue-text)' }} />
                <PreviewList title="ขัดแย้ง" rows={dryRun.preview.conflicts} tone={{ bg: 'var(--danger-bg)', fg: 'var(--danger)' }} />
                <p className="text-[10px] text-muted">แผนนี้มีเส้นเชื่อมความสัมพันธ์ระหว่างงาน {dryRun.preview.dependencyCount} เส้น</p>
              </div>
            </Card>
          )}
          {committed && (
            <Card>
              <SectionTitle>{committed.replay ? 'นำเข้าแผนนี้แล้วก่อนหน้านี้' : 'นำเข้าแล้ว ✓'}</SectionTitle>
              <p className="text-xs">
                {committed.replay
                  ? 'แผนนี้ถูกนำเข้าแล้ว และไม่มีการเปลี่ยนแปลงในครั้งนี้'
                  : <>นำเข้าโปรเจกต์ <b>{committed.projectCode}</b> ในธุรกรรมเดียวแล้ว และบันทึกประวัติการตรวจสอบแล้ว</>}
              </p>
              <a className="btn btn-primary mt-3 inline-block" href={`/projects/${committed.projectId}`}>
                เปิดโปรเจกต์
              </a>
            </Card>
          )}
          {!errors && !dryRun && !committed && (
            <EmptyState title="ยังไม่ได้วิเคราะห์แผน" hint="วาง JSON ของแผนแล้วทดลองนำเข้า (dry run) เพื่อดูพรีวิวรายการที่เพิ่มใหม่ อัปเดต และขัดแย้ง" />
          )}
        </div>
      </div>
      <HumanPlanBuilderModal
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        workspaces={scope.scopedWorkspaces}
        defaultWorkspaceId={effectiveWorkspaceId}
        onGenerate={generateHumanPlan}
        busy={busy}
      />
    </div>
  )
}
