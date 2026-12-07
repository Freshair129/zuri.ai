'use client'

// @req FR-254 — paged, scoped knowledge sources, processing history and exact cited evidence.
// @spec ADR-072, ADR-085, SEC-001, SEC-008
// @tested tests/e2e/fr254-knowledge-console.spec.js
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { FileText, RefreshCw, Search, UploadCloud } from 'lucide-react'
import { Card, EmptyState, ErrorState, Field, PageHeader, SectionTitle, StatusPill } from '@/components/ui'
import { useScope } from '@/context/ScopeContext'
import { api, LoadingCard } from '@/modules/project-manager/components/useApi'
import { knowledgeStatusLabelTh, fileStorageKindLabelTh } from '@/lib/presentation/knowledge-labels-th'

const SOURCE_STATUSES = ['QUEUED', 'RUNNING', 'PUBLISHED', 'FAILED', 'SUPERSEDED', 'WITHDRAWN']
const TABS = [['sources', 'ต้นทางความรู้'], ['runs', 'งานประมวลผล'], ['corpora', 'รุ่นของคลังความรู้'], ['query', 'ค้นหาความรู้']]
const enc = encodeURIComponent
const date = (value) => value ? new Date(value).toLocaleString('th-TH') : 'ไม่มีข้อมูล'
const KStatus = ({ status }) => <StatusPill {...{ status, label: knowledgeStatusLabelTh(status) }} />
const scopeQuery = (businessId, projectId) => `businessId=${enc(businessId)}${projectId ? `&projectId=${enc(projectId)}` : ''}`

// A response belongs to its exact path. Cleanup and request sequencing reject
// late reads; the render guard removes old data even before the next effect.
function useRead(path) {
  const sequence = useRef(0)
  const [state, setState] = useState({ path: null, data: null, loading: true, error: null, cursor: null })
  const read = useCallback(async (cursor = null) => {
    const request = ++sequence.current
    setState((current) => ({ path, data: cursor && current.path === path ? current.data : null, loading: Boolean(path), error: null, cursor }))
    if (!path) return
    try {
      const result = await api(`${path}${cursor ? `${path.includes('?') ? '&' : '?'}cursor=${enc(cursor)}` : ''}`)
      if (request !== sequence.current) return
      setState((current) => ({ path, data: cursor ? { ...result, items: [...(current.data?.items || []), ...(result.items || [])] } : result, loading: false, error: null, cursor: null }))
    } catch (error) {
      if (request === sequence.current) setState((current) => ({
        ...current,
        // An authorization failure invalidates even previously visible pages.
        // Retry must restart at page one after the current grant is resolved.
        ...([401, 403, 404].includes(error.status) ? { data: null, cursor: null } : {}),
        loading: false, error,
      }))
    }
  }, [path])
  useEffect(() => {
    read()
    return () => { sequence.current += 1 }
  }, [read])
  const current = state.path === path ? state : { data: null, loading: Boolean(path), error: null, cursor: null }
  return { ...current, reload: () => read(), retry: () => read(current.cursor), more: () => read(current.data?.nextCursor) }
}

function ReadError({ error, retry }) {
  if (!error) return null
  const title = error.status === 403 ? 'ไม่มีสิทธิ์เข้าถึง' : error.status === 503 ? 'ระบบประมวลผลยังไม่พร้อมใช้งาน' : 'โหลดข้อมูลความรู้ไม่สำเร็จ'
  return <ErrorState title={title} detail={error.message} retry={retry} />
}

function Pages({ resource, empty, children }) {
  const items = resource.data?.items || []
  return <div className="space-y-3">
    {children}
    {resource.loading && <LoadingCard />}
    <ReadError error={resource.error} retry={resource.retry} />
    {!resource.loading && !resource.error && resource.data && !items.length && <EmptyState title={empty} hint="ไม่พบรายการที่ตรงกันในขอบเขตที่คุณมีสิทธิ์" />}
    {resource.data && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
      <span>โหลดแล้ว {items.length} รายการ{!resource.data.hasMore && !resource.error && !resource.loading ? ' · โหลดครบทุกรายการที่ตรงกันแล้ว' : ''}</span>
      {resource.data.hasMore && <button type="button" className="btn" disabled={resource.loading} onClick={resource.more}>โหลดเพิ่ม</button>}
    </div>}
  </div>
}

function Refresh({ onClick, disabled }) {
  return <button type="button" className="btn inline-flex items-center gap-1" onClick={onClick} disabled={disabled}><RefreshCw size={14} /> รีเฟรช</button>
}

function Metadata({ values }) {
  return <dl className="grid gap-x-4 gap-y-2 text-xs sm:grid-cols-[auto_1fr]">
    {Object.entries(values).map(([label, value]) => <div className="contents" key={label}><dt className="text-muted">{label}</dt><dd className="min-w-0 break-all">{value ?? 'ไม่มีข้อมูล'}</dd></div>)}
  </dl>
}

function RunDetail({ executionRunId, onClose }) {
  const resource = useRead(`/api/knowledge/console/runs/${enc(executionRunId)}`)
  const data = resource.data
  return <Card className="space-y-4" data-testid="console-run-detail">
    <div className="flex flex-wrap items-center justify-between gap-2"><SectionTitle>หลักฐานของงานประมวลผล</SectionTitle><div className="flex gap-2"><Refresh onClick={resource.reload} disabled={resource.loading} /><button className="btn" type="button" onClick={onClose}>ปิดงานประมวลผล</button></div></div>
    {resource.loading && <LoadingCard />}
    <ReadError error={resource.error} retry={resource.retry} />
    {data && <>
      <Metadata values={{ 'รหัสงานประมวลผล': data.run.executionRunId, 'เส้นทางข้อมูล (Pipeline)': data.run.dataPipelineDefinitionId, 'สถานะ': knowledgeStatusLabelTh(data.run.status), 'สร้างเมื่อ': date(data.run.createdAt), 'สัญญาณล่าสุด': date(data.freshness?.lastHeartbeatAt) }} />
      {data.freshness?.stale && <p role="status" className="text-xs text-[var(--warning)]">หลักฐานล้าสมัยแล้ว {data.freshness.reason}</p>}
      <SectionTitle caption="แสดงทุกครั้งที่ระบบรายงานไว้ การไม่มีหลักฐานไม่ได้แปลว่างานเสร็จแล้ว">ขั้นตอนและจำนวนครั้งที่ลอง</SectionTitle>
      {!data.steps?.length && <p className="text-xs text-muted">ไม่มีหลักฐานของขั้นตอน</p>}
      {data.steps?.map((step) => <div key={`${step.executionStepId}:${step.attemptId}`} className="rounded-lg border border-[var(--border)] p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2"><strong className="text-xs">{step.label || step.pipelineStageId}</strong><KStatus status={step.status} /></div>
        <Metadata values={{ 'ขั้นตอน (Stage)': step.pipelineStageId, 'ครั้งที่ลอง': step.attemptId, 'เริ่มเมื่อ': date(step.startedAt), 'เสร็จเมื่อ': date(step.finishedAt), 'แฮชข้อมูลเข้า': step.inputHash, 'แฮชข้อมูลออก': step.outputHash, 'รหัสความล้มเหลว': step.failureCode }} />
      </div>)}
      <SectionTitle>หลักฐานด่านตรวจและการเผยแพร่</SectionTitle>
      {data.gates?.length ? <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(data.gates, null, 2)}</pre> : <p className="text-xs text-muted">ยังไม่มีหลักฐานด่านตรวจ</p>}
      {data.publication ? <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(data.publication, null, 2)}</pre> : <p className="text-xs text-muted">ยังไม่มีรายงานการเผยแพร่ที่ตรวจสอบแล้ว</p>}
    </>}
  </Card>
}

function SourceDetail({ sourceId, onClose, onRun }) {
  const resource = useRead(`/api/knowledge/sources/${enc(sourceId)}?limit=25`)
  return <Card data-testid="console-source-detail">
    <div className="flex items-start justify-between gap-2"><SectionTitle caption={sourceId}>{resource.data?.source?.title || 'ประวัติของต้นทาง'}</SectionTitle><button type="button" className="btn" onClick={onClose}>ปิดต้นทาง</button></div>
    <Pages resource={resource} empty="ไม่มีรุ่นของต้นทางที่เก็บไว้">
      {resource.data?.items?.map((version) => <div key={version.id} className="space-y-2 rounded-lg border border-[var(--border)] p-3">
        <div className="flex flex-wrap items-center gap-2"><strong className="text-xs">รุ่นของต้นทาง {version.sourceVersion}</strong><KStatus status={version.status} /></div>
        <Metadata values={{ 'รหัสการรับเข้า': version.id, 'รอบแก้ไข': version.revision, 'สแนปช็อต': version.snapshotId, 'ไฟล์ต้นฉบับ': version.rawArtifactId, 'ไฟล์ที่แยกข้อความแล้ว': version.parsedArtifactId, 'สร้างเมื่อ': date(version.createdAt) }} />
        {version.executionRunId ? <button className="btn text-xs" type="button" onClick={() => onRun(version.executionRunId)}>เปิดงานประมวลผล {version.executionRunId}</button> : <p className="text-xs text-muted">ยังไม่ได้ผูกกับงานประมวลผล</p>}
      </div>)}
    </Pages>
  </Card>
}

function supportedFile(asset) {
  if (asset.state !== 'ACTIVE' || !['LOCAL_FILE', 'MANAGED_BLOB'].includes(asset.storageKind)) return false
  const mime = String(asset.mime || '').split(';', 1)[0].trim().toLowerCase()
  return ['text/plain', 'text/markdown', 'text/x-markdown', 'application/markdown', 'application/x-markdown'].includes(mime)
    || (['text/*', 'application/octet-stream'].includes(mime) && /\.(txt|md|markdown|mdown|mkdn|mkd)$/i.test(asset.name || ''))
}

function Admission({ businessId, projectId, kind, onClose, onSaved }) {
  const files = useRead(kind === 'FILE' ? (projectId ? `/api/files?projectId=${enc(projectId)}` : `/api/business/files?businessId=${enc(businessId)}`) : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [fileId, setFileId] = useState('')
  const [sourceKey, setSourceKey] = useState('')
  const [version, setVersion] = useState('1')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const assets = (files.data?.assets || []).filter(supportedFile)
  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const asset = assets.find((item) => item.id === fileId)
    try {
      if (kind === 'FILE' && !asset) throw new Error('เลือกไฟล์ที่ลงทะเบียนไว้และระบบรองรับ')
      const source = kind === 'FILE' ? { kind, fileAssetId: asset.id } : { kind, sourceKey: sourceKey.trim(), version: version.trim(), title: title.trim() || undefined, content }
      const result = await api('/api/knowledge/ingestions', { method: 'POST', body: {
        businessId, projectId: projectId || null,
        idempotencyKey: kind === 'FILE' ? `files:file:${asset.id}:${asset.sha256 || asset.version}` : `files:text:${sourceKey.trim()}:${version.trim()}`,
        source,
      } })
      if (alive.current) onSaved(result)
    } catch (failure) { if (alive.current) setError(failure) } finally { if (alive.current) setBusy(false) }
  }
  return <Card data-testid="console-admission">
    <SectionTitle caption={projectId ? `โปรเจกต์ ${projectId}` : 'คลังความรู้ของธุรกิจ'}>{kind === 'TEXT' ? 'เพิ่มข้อความหรือ Markdown' : 'เพิ่มไฟล์ที่ลงทะเบียนไว้'}</SectionTitle>
    <form onSubmit={submit} className="space-y-3">
      {kind === 'TEXT' ? <>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="คีย์ต้นทาง (Source key)" hint="ใช้คีย์เดิมเพื่อเพิ่มรุ่นใหม่ของต้นทางเดียวกัน"><input className="input" maxLength={150} required value={sourceKey} onChange={(e) => setSourceKey(e.target.value)} /></Field><Field label="รุ่นของต้นทาง"><input className="input" maxLength={30} required value={version} onChange={(e) => setVersion(e.target.value)} /></Field></div>
        <Field label="ชื่อเรื่อง"><input className="input" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="ข้อความหรือ Markdown"><textarea className="input min-h-40" required value={content} onChange={(e) => setContent(e.target.value)} /></Field>
      </> : <>
        {files.loading && <LoadingCard />}
        <ReadError error={files.error} retry={files.retry} />
        {files.data && <Field label="ไฟล์ที่ลงทะเบียนไว้" hint="รองรับเฉพาะข้อความธรรมดาและ Markdown เซิร์ฟเวอร์ต้องอ่านเนื้อหาได้ ไฟล์ Windows ในเครื่องต้องใช้ที่เชื่อมต่อเดิม หากอ่านไม่ได้ ระบบจะแจ้งเมื่อเพิ่มเข้าคลัง"><select className="input" required value={fileId} onChange={(e) => setFileId(e.target.value)}><option value="">เลือกไฟล์</option>{assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name} · {fileStorageKindLabelTh(asset.storageKind)}</option>)}</select></Field>}
        {files.data && !assets.length && <p className="text-xs text-muted">ไม่มีไฟล์ที่ระบบรองรับในขอบเขตนี้ ให้ลงทะเบียนไฟล์ข้อความหรือ Markdown ในหน้าไฟล์ก่อน</p>}
      </>}
      <ReadError error={error} />
      <div className="flex flex-wrap justify-end gap-2"><button type="button" className="btn" onClick={onClose}>ยกเลิก</button><button type="submit" className="btn btn-primary" disabled={busy || (kind === 'FILE' && !fileId)}>{busy ? 'กำลังเข้าคิว…' : 'เข้าคิวเพิ่มเข้าคลัง'}</button></div>
    </form>
  </Card>
}

function Sources({ businessId, projectId, projectName, onRun }) {
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState({ q: '', status: '' })
  const [selected, setSelected] = useState(null)
  const [admitting, setAdmitting] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const resource = useRead(`/api/knowledge/sources?${scopeQuery(businessId, projectId)}&limit=25${filters.q ? `&q=${enc(filters.q)}` : ''}${filters.status ? `&status=${enc(filters.status)}` : ''}`)
  const capabilities = resource.data?.capabilities
  return <section className="space-y-4" data-testid="console-sources">
    <div className="flex flex-wrap gap-2"><button className="btn btn-primary inline-flex items-center gap-1" type="button" disabled={!capabilities?.admit} onClick={() => setAdmitting('TEXT')}><UploadCloud size={14} /> เพิ่มข้อความ</button><button className="btn inline-flex items-center gap-1" type="button" disabled={!capabilities?.admit} onClick={() => setAdmitting('FILE')}><FileText size={14} /> เลือกไฟล์ที่ลงทะเบียนไว้</button><Refresh onClick={resource.reload} disabled={resource.loading} /></div>
    {capabilities && !capabilities.admit && <p role="status" className="text-xs text-muted">ยังเพิ่มเข้าคลังไม่ได้ {capabilities.reason}</p>}
    {admitting && <Admission key={admitting} businessId={businessId} projectId={projectId} kind={admitting} onClose={() => setAdmitting(null)} onSaved={(result) => { setAdmitting(null); setReceipt(result); resource.reload() }} />}
    {receipt && <Card role="status" aria-label="ใบรับการเพิ่มเข้าคลัง"><p className="text-xs">รับเข้าคลังแล้ว การประมวลผลและการเผยแพร่จะติดตามแยกกัน</p><Metadata values={{ 'รหัสการรับเข้า': receipt.ingestion?.id || receipt.id, 'สถานะ': knowledgeStatusLabelTh(receipt.ingestion?.status || receipt.status) }} /></Card>}
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setSelected(null); setFilters((current) => ({ ...current, q: search.trim() })) }}>
      <Field label="ค้นหาชื่อต้นทาง"><input className="input" maxLength={200} value={search} onChange={(e) => setSearch(e.target.value)} /></Field>
      <Field label="สถานะการรับเข้า"><select className="input" value={filters.status} onChange={(e) => { setSelected(null); setFilters((current) => ({ ...current, status: e.target.value })) }}><option value="">ทุกสถานะ</option>{SOURCE_STATUSES.map((status) => <option key={status} value={status}>{knowledgeStatusLabelTh(status)}</option>)}</select></Field>
      <button type="submit" className="btn mb-3">กรองต้นทาง</button>
    </form>
    {selected && <SourceDetail key={selected} sourceId={selected} onClose={() => setSelected(null)} onRun={onRun} />}
    <Pages resource={resource} empty="ยังไม่มีต้นทางความรู้">
      {resource.data?.items?.map((source) => <Card key={source.id} data-testid={`console-source-${source.id}`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><button className="text-left text-sm font-bold text-[var(--brand-dark)] break-words" type="button" onClick={() => setSelected(source.id)}>{source.title || source.id}</button><KStatus status={source.status} /></div>
        <p className="mt-2 text-xs text-muted">{source.kind} · {projectName(source.projectId)} · รุ่นของต้นทาง {source.sourceVersion || 'ไม่มีข้อมูล'} · {date(source.updatedAt || source.createdAt)}</p>
      </Card>)}
    </Pages>
  </section>
}

function Runs({ businessId, projectId, onRun }) {
  const [status, setStatus] = useState('')
  const resource = useRead(`/api/knowledge/console/runs?${scopeQuery(businessId, projectId)}&limit=25${status ? `&status=${enc(status)}` : ''}`)
  return <section className="space-y-3" data-testid="console-runs">
    <div className="flex flex-wrap items-end justify-between gap-2"><Field label="สถานะงานประมวลผล"><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">ทุกสถานะ</option>{['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'PARTIAL', 'ROLLED_BACK', 'CANCELLED'].map((value) => <option key={value} value={value}>{knowledgeStatusLabelTh(value)}</option>)}</select></Field><Refresh onClick={resource.reload} disabled={resource.loading} /></div>
    <Pages resource={resource} empty="ยังไม่มีงานประมวลผล">
      {resource.data?.items?.map((run) => <Card key={run.executionRunId}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><strong className="text-xs">{run.dataPipelineDefinitionId}</strong><KStatus status={run.status} /></div>
        <button className="text-left text-xs text-[var(--brand-dark)] break-all" type="button" onClick={() => onRun(run.executionRunId)}>เปิดงานประมวลผล {run.executionRunId}</button>
        <p className="mt-2 text-xs text-muted">{date(run.createdAt)} · {run.admissionId ? `การรับเข้า ${run.admissionId}` : 'ไม่มีการรับเข้าความรู้ที่เชื่อมอยู่'}</p>
      </Card>)}
    </Pages>
  </section>
}

function Generations({ corpusId, onClose }) {
  const resource = useRead(`/api/knowledge/corpora/${enc(corpusId)}/generations?limit=25`)
  return <Card data-testid="console-generation-detail">
    <div className="flex flex-wrap justify-between gap-2"><SectionTitle caption={corpusId}>ประวัติรุ่นของคลังความรู้</SectionTitle><button className="btn" type="button" onClick={onClose}>ปิดประวัติ</button></div>
    <Pages resource={resource} empty="ยังไม่มีรุ่นที่เผยแพร่">
      {resource.data?.items?.map((generation) => <div key={generation.id} className="space-y-2 rounded-lg border border-[var(--border)] p-3">
        <div className="flex flex-wrap gap-2 text-xs"><strong>รุ่นของคลังความรู้ที่ {generation.number}</strong><KStatus status={generation.published ? 'PUBLISHED' : 'HISTORICAL'} /><span>{date(generation.createdAt)}</span></div>
        {generation.entries?.map((entry) => <p key={`${entry.sourceId}:${entry.snapshotId}`} className="break-all text-xs">{entry.title || entry.sourceId} · รุ่นของต้นทาง {entry.sourceVersion} · สแนปช็อต {entry.snapshotId}</p>)}
        {!generation.entries?.length && <p className="text-xs text-muted">ไม่มีต้นทางที่มองเห็นได้ในรุ่นนี้</p>}
      </div>)}
    </Pages>
  </Card>
}

function Corpora({ businessId, projectId, projectName }) {
  const resource = useRead(`/api/knowledge/corpora?${scopeQuery(businessId, projectId)}&limit=25`)
  const [selected, setSelected] = useState(null)
  return <section className="space-y-3" data-testid="console-corpora">
    <Refresh onClick={resource.reload} disabled={resource.loading} />
    {selected && <Generations key={selected} corpusId={selected} onClose={() => setSelected(null)} />}
    <Pages resource={resource} empty="ยังไม่มีคลังความรู้">
      {resource.data?.items?.map((corpus) => <Card key={corpus.id}>
        <button type="button" className="text-left text-sm font-bold text-[var(--brand-dark)]" onClick={() => setSelected(corpus.id)}>{projectName(corpus.projectId)}</button>
        <p className="mt-2 break-all text-xs text-muted">{corpus.id} · {corpus.generation > 0 ? `เผยแพร่รุ่นที่ ${corpus.generation}` : 'ยังไม่มีรุ่นที่เผยแพร่'}</p>
        <KStatus status={corpus.status} />
      </Card>)}
    </Pages>
  </section>
}

function Artifact({ citationId, onClose }) {
  const [kind, setKind] = useState('chunk')
  const path = `/api/knowledge/citations/${enc(citationId)}/artifact?kind=${kind}`
  const resource = useRead(path)
  const data = resource.data
  return <Card className="space-y-3" data-testid="console-artifact">
    <div className="flex flex-wrap items-center justify-between gap-2"><SectionTitle>หลักฐานที่อ้างอิงตรงตามต้นฉบับ</SectionTitle><button type="button" className="btn" onClick={onClose}>ปิดหลักฐาน</button></div>
    <nav className="flex flex-wrap gap-2" aria-label="ชั้นของหลักฐาน">{[['chunk', 'ข้อความที่อ้างอิง'], ['parsed', 'เอกสารที่แยกข้อความแล้ว'], ['raw', 'ต้นฉบับ']].map(([value, label]) => <button type="button" key={value} className={`btn ${kind === value ? 'btn-primary' : ''}`} aria-pressed={kind === value} onClick={() => setKind(value)}>{label}</button>)}</nav>
    {resource.loading && <LoadingCard />}
    <ReadError error={resource.error} retry={resource.retry} />
    {data && <>
      <Metadata values={{ 'ชื่อเรื่อง': data.title, 'แฮชเนื้อหา': data.contentHash, 'ไฟล์ต้นฉบับ': data.rawArtifactId, 'ไฟล์ที่แยกข้อความแล้ว': data.parsedArtifactId, 'ส่วนข้อความ (Chunk)': data.chunkId }} />
      {data.truncated && <p role="status" className="text-xs text-[var(--warning)]">แสดงตัวอย่างบางส่วน ดาวน์โหลดไฟล์ที่เก็บไว้เพื่ออ่านครบทั้ง {data.bytes} ไบต์</p>}
      <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[var(--surface)] p-3 text-xs" data-testid="console-artifact-content">{data.content}</pre>
      <a className="btn inline-flex" href={`${path}&download=true`}>ดาวน์โหลด ({kind})</a>
    </>}
  </Card>
}

function Query({ businessId, projectId, projectName }) {
  const corpora = useRead(`/api/knowledge/corpora?${scopeQuery(businessId, projectId)}&limit=25`)
  const [corpusId, setCorpusId] = useState('')
  const [query, setQuery] = useState('')
  const [result, setResult] = useState(null)
  const [citation, setCitation] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const sequence = useRef(0)
  useEffect(() => () => { sequence.current += 1 }, [])
  const selected = corpora.data?.items?.find((item) => item.id === corpusId)
  const capability = corpora.data?.capabilities
  const submit = async (event) => {
    event.preventDefault()
    if (!selected || !query.trim()) return
    const request = ++sequence.current
    setBusy(true); setError(null); setResult(null); setCitation(null)
    try {
      const data = await api('/api/knowledge/queries', { method: 'POST', body: { businessId, projectId: selected.projectId || null, query: query.trim(), topK: 10 } })
      if (request === sequence.current) setResult(data)
    } catch (failure) { if (request === sequence.current) setError(failure) } finally { if (request === sequence.current) setBusy(false) }
  }
  return <section className="space-y-4" data-testid="console-query">
    <Pages resource={corpora} empty="ยังไม่มีคลังความรู้ให้ค้นหา" />
    {capability && !capability.query && <p role="status" className="text-xs text-muted">ยังค้นหาไม่ได้ {capability.reason}</p>}
    <form className="space-y-3" onSubmit={submit}>
      <Field label="คลังความรู้ที่จะค้นหา" hint="เลือกหนึ่งคลัง ผลลัพธ์จะระบุรุ่นที่เผยแพร่ซึ่งใช้ค้นหา"><select className="input" required value={corpusId} onChange={(event) => { sequence.current += 1; setCorpusId(event.target.value); setResult(null); setCitation(null); setError(null); setBusy(false) }}><option value="">เลือกคลังความรู้ที่เผยแพร่แล้ว</option>{corpora.data?.items?.map((corpus) => <option key={corpus.id} value={corpus.id} disabled={!corpus.generation}>{projectName(corpus.projectId)} · รุ่นที่ {corpus.generation}</option>)}</select></Field>
      <Field label="คำค้นหา"><input className="input" value={query} required onChange={(event) => setQuery(event.target.value)} placeholder="ค้นข้อความในคลังความรู้" /></Field>
      <button className="btn btn-primary inline-flex items-center gap-1" type="submit" disabled={busy || !selected?.generation || !capability?.query}><Search size={14} />{busy ? 'กำลังค้นหา…' : 'ค้นหา'}</button>
    </form>
    <ReadError error={error} />
    {result && <div className="space-y-3" aria-live="polite"><p className="text-xs">ผลลัพธ์จากคลังความรู้รุ่นที่ {result.corpusGeneration}</p>
      {result.results?.length ? result.results.map((hit) => <Card key={hit.citationId || hit.chunkId}>
        <p className="whitespace-pre-wrap break-words text-sm">{hit.text}</p>
        <p className="mt-2 break-all text-xs text-muted">สแนปช็อต {hit.snapshotId} · รุ่นของสแนปช็อต {hit.generation}</p>
        {hit.citationId && <button className="btn mt-2" type="button" onClick={() => setCitation(hit.citationId)}>เปิดหลักฐาน</button>}
      </Card>) : <EmptyState title="ไม่พบความรู้ที่ตรงกัน" />}
    </div>}
    {citation && <Artifact key={citation} citationId={citation} onClose={() => setCitation(null)} />}
  </section>
}

function ConsoleBody({ businessId, projectId, projectName }) {
  const [tab, setTab] = useState('sources')
  const [runId, setRunId] = useState(null)
  return <div className="space-y-4">
    <nav className="flex flex-wrap gap-2 border-b border-[var(--border)] pb-3" aria-label="มุมมองคลังความรู้">{TABS.map(([key, label]) => <button key={key} type="button" className={`btn ${tab === key ? 'btn-primary' : ''}`} aria-pressed={tab === key} onClick={() => { setTab(key); setRunId(null) }}>{label}</button>)}</nav>
    {runId && <RunDetail key={runId} executionRunId={runId} onClose={() => setRunId(null)} />}
    {tab === 'sources' && <Sources businessId={businessId} projectId={projectId} projectName={projectName} onRun={setRunId} />}
    {tab === 'runs' && <Runs businessId={businessId} projectId={projectId} onRun={setRunId} />}
    {tab === 'corpora' && <Corpora businessId={businessId} projectId={projectId} projectName={projectName} />}
    {tab === 'query' && <Query businessId={businessId} projectId={projectId} projectName={projectName} />}
  </div>
}

function BusinessConsole({ businessId, projects, initialProjectId }) {
  const [projectId, setProjectId] = useState(initialProjectId || '')
  const projectName = (id) => id ? (projects.find((project) => project.id === id)?.name || `โปรเจกต์ ${id}`) : 'คลังความรู้ของธุรกิจ'
  return <div className="space-y-4" data-testid="knowledge-console">
    <PageHeader eyebrow="ฐานความรู้" title="คลังความรู้" subtitle="ต้นทาง รุ่นเอกสาร งานประมวลผล และหลักฐานที่ค้นพบในคลังความรู้" />
    <Field label="ขอบเขตโปรเจกต์" hint="เลือกทุกโปรเจกต์ที่มีสิทธิ์ จะรวมคลังความรู้ของธุรกิจด้วย หากไม่เลือกโปรเจกต์ตอนเพิ่มเข้าคลัง จะถือเป็นของธุรกิจ"><select className="input max-w-lg" value={projectId} onChange={(event) => setProjectId(event.target.value)}><option value="">ทุกโปรเจกต์ที่มีสิทธิ์</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></Field>
    <ConsoleBody key={`${businessId}:${projectId}`} businessId={businessId} projectId={projectId || null} projectName={projectName} />
  </div>
}

export default function KnowledgeConsole() {
  const scope = useScope()
  const search = useSearchParams()
  const businessId = scope.shell.activeBusinessId
  const projects = scope.projects.filter((project) => project.businessId === businessId)
  const requestedProject = search.get('projectId') || scope.selection.projectId
  const initialProjectId = projects.some((project) => project.id === requestedProject) ? requestedProject : null
  if (!businessId || !scope.loaded) return <LoadingCard />
  return <BusinessConsole key={`${businessId}:${initialProjectId || ''}`} businessId={businessId} projects={projects} initialProjectId={initialProjectId} />
}
