'use client'

// @req FR-292 — managed originals use the recovery workflow, never local relink.
import { ManagedBlobRecovery } from './ManagedBlobRecovery'

// @req FR-254 — Files links to knowledge history and reports admission read failures.
// @tested tests/e2e/fr254-knowledge-console.spec.js

// @req FR-045 - Business and Project File Manager controls over one managed model.
// @req FR-173 - Files and Project Files admit Text/Markdown through the shared
// knowledge service and show durable job/publication state.
// @req FR-058 - hosts the grid/timeline/by-project/preview view switcher over the
// same managed asset list; the panel itself gains no new persistence or route.
// @spec SDD-023, SEC-007, ADR-016, SDD-031
// @tested tests/unit/fr045-api-ui-contract.test.js, tests/unit/fr058-file-manager-views-ui.test.js
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, FileText, FolderOpen, Plus, RefreshCw, Search, Trash2, UploadCloud } from 'lucide-react'
import { Card, EmptyState, ErrorState, Field, Modal, SectionTitle, StatusPill } from '@/components/ui'
import { api, LoadingCard, useFetch } from './useApi'
import { knowledgeStatusLabelTh, fileStorageKindLabelTh, fileAssetStateLabelTh } from '@/lib/presentation/knowledge-labels-th'
import FileManagerViews from './FileManagerViews'

function bytes(size = 0) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('อ่านไฟล์ที่เลือกไม่สำเร็จ'))
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.readAsDataURL(file)
  })
}

const KNOWLEDGE_MIMES = new Set(['text/plain', 'text/markdown', 'text/x-markdown', 'application/markdown', 'application/x-markdown'])
const KNOWLEDGE_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.mdown', '.mkdn', '.mkd'])

function knowledgeAsset(asset) {
  if (!asset || asset.state !== 'ACTIVE' || !['LOCAL_FILE', 'MANAGED_BLOB'].includes(asset.storageKind)) return false
  const mime = String(asset.mime || '').split(';', 1)[0].trim().toLowerCase()
  const name = String(asset.name || '').toLowerCase()
  const dot = name.lastIndexOf('.')
  const extension = dot >= 0 ? name.slice(dot) : ''
  return KNOWLEDGE_MIMES.has(mime) || ((mime === 'text/*' || mime === 'application/octet-stream') && KNOWLEDGE_EXTENSIONS.has(extension))
}

// Knowledge list responses must never cross a Business/Project scope change.
// The shared useFetch hook predates this surface and deliberately has no
// cancellation/ignore-late guard, so keep the sequence local to the admission
// fetch instead of changing every existing caller.
function useScopedKnowledgeFetch(businessId, projectId) {
  const path = businessId
    ? `/api/knowledge/ingestions?businessId=${encodeURIComponent(businessId)}${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ''}&limit=${KNOWLEDGE_LIST_LIMIT}`
    : null
  const scopeKey = `${businessId || ''}:${projectId || ''}`
  const sequence = useRef(0)
  const [state, setState] = useState({ scopeKey: null, data: null, loading: Boolean(path), error: null })
  const reload = useCallback(async () => {
    const requestSequence = ++sequence.current
    if (!path) {
      setState({ scopeKey, data: null, loading: false, error: null })
      return
    }
    setState((current) => ({
      scopeKey,
      data: current.scopeKey === scopeKey ? current.data : null,
      loading: true,
      error: null,
    }))
    try {
      const data = await api(path)
      if (requestSequence !== sequence.current) return
      setState({ scopeKey, data, loading: false, error: null })
    } catch (error) {
      if (requestSequence !== sequence.current) return
      setState({ scopeKey, data: null, loading: false, error: error.message })
    }
  }, [path, scopeKey])

  useEffect(() => {
    // Clear old scope data synchronously from the next effect before the new
    // request is allowed to publish. Cleanup invalidates an in-flight request.
    sequence.current += 1
    setState({ scopeKey, data: null, loading: Boolean(path), error: null })
    reload()
    return () => { sequence.current += 1 }
  }, [path, scopeKey, reload])

  if (state.scopeKey !== scopeKey) return { data: null, loading: Boolean(path), error: null, reload }
  return { data: state.data, loading: state.loading, error: state.error, reload }
}

function TextKnowledgeModal({ businessId, projectId, onSaved, onClose }) {
  const [sourceKey, setSourceKey] = useState('')
  const [version, setVersion] = useState('1')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  return (
    <Modal open onClose={onClose} title="เพิ่มข้อความหรือ Markdown">
      <form onSubmit={async (event) => {
        event.preventDefault()
        setError(null)
        setSaving(true)
        try {
          const key = sourceKey.trim()
          const sourceVersion = version.trim()
          if (!key) throw new Error('กรุณากรอกคีย์ต้นทาง (Source key)')
          if (!sourceVersion) throw new Error('กรุณากรอกรุ่น')
          if (!content.trim()) throw new Error('กรุณากรอกเนื้อหา')
          await api('/api/knowledge/ingestions', {
            method: 'POST',
            body: {
              businessId,
              projectId,
              idempotencyKey: `files:text:${key}:${sourceVersion}`,
              source: { kind: 'TEXT', sourceKey: key, version: sourceVersion, title: title.trim() || undefined, content },
            },
          })
          onSaved()
          onClose()
        } catch (err) { setError(err.message) } finally { setSaving(false) }
      }}>
        <Field label="คีย์ต้นทาง (Source key)"><input className="input" value={sourceKey} onChange={(event) => setSourceKey(event.target.value)} required /></Field>
        <Field label="รุ่น"><input className="input" value={version} onChange={(event) => setVersion(event.target.value)} required /></Field>
        <Field label="ชื่อเรื่อง"><input className="input" value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
        <Field label="ข้อความหรือ Markdown"><textarea className="input min-h-40" value={content} onChange={(event) => setContent(event.target.value)} required /></Field>
        {error && <p role="alert" className="mb-3 text-xs text-[var(--danger)]">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>ยกเลิก</button><button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'กำลังเข้าคิว…' : 'เข้าคิวเพิ่มเข้าคลัง'}</button></div>
      </form>
    </Modal>
  )
}

// The admission API's own maximum; the table pages through what it returns.
const KNOWLEDGE_LIST_LIMIT = 100
const KNOWLEDGE_PAGE_SIZE = 10

function shortTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })
}

function KnowledgeJobs({ data, onReload, onMessage }) {
  const items = data?.items || []
  const [page, setPage] = useState(0)
  const pageCount = Math.max(1, Math.ceil(items.length / KNOWLEDGE_PAGE_SIZE))
  // A reload can shrink the list; never leave the view on a page that no longer exists.
  const current = Math.min(page, pageCount - 1)
  const visible = items.slice(current * KNOWLEDGE_PAGE_SIZE, (current + 1) * KNOWLEDGE_PAGE_SIZE)
  const pending = items.some((item) => ['QUEUED', 'RUNNING'].includes(item.status))
  useEffect(() => {
    if (!pending) return undefined
    const timer = window.setInterval(() => { onReload() }, 3000)
    return () => window.clearInterval(timer)
  }, [pending, onReload])
  if (!items.length) return null
  const withdraw = async (item) => {
    if (!item.source?.id || item.source.revoked) return
    try {
      await api(`/api/knowledge/sources/${encodeURIComponent(item.source.id)}`, {
        method: 'DELETE',
        body: { expectedVersion: item.source.version },
      })
      onReload()
    } catch (error) { onMessage(error.message) }
  }
  const statusDetail = (item) => {
    if (item.status === 'QUEUED') return 'รอประมวลผล'
    if (item.status === 'RUNNING') return 'กำลังประมวลผล'
    if (item.status === 'PUBLISHED') return 'เผยแพร่แล้ว'
    if (item.status === 'FAILED') return 'ประมวลผลไม่สำเร็จ'
    if (item.status === 'SUPERSEDED') return 'ถูกแทนที่ด้วยรุ่นใหม่'
    if (item.status === 'WITHDRAWN') return 'ถอนออกแล้ว'
    return 'สถานะมีการเปลี่ยนแปลง'
  }
  return <Card className="mt-4" data-testid="knowledge-admissions">
    <div className="mb-2 flex items-center justify-between gap-2"><SectionTitle>การเพิ่มเข้าคลังความรู้</SectionTitle><button className="btn px-2" type="button" onClick={onReload} aria-label="รีเฟรชรายการเพิ่มเข้าคลังความรู้"><RefreshCw size={13} /></button></div>
    <div className="overflow-x-auto">
      <table className="w-full min-w-[40rem] text-left text-xs" data-testid="knowledge-admissions-table">
        <thead>
          <tr className="border-b border-[var(--border)] text-[10px] uppercase text-muted">
            <th className="py-2 pr-2 font-semibold">สถานะ</th>
            <th className="py-2 pr-2 font-semibold">ต้นทาง</th>
            <th className="py-2 pr-2 font-semibold">รอบแก้ไข</th>
            <th className="py-2 pr-2 font-semibold">รายละเอียด</th>
            <th className="py-2 pr-2 font-semibold">อัปเดตเมื่อ</th>
            <th className="py-2 font-semibold"><span className="sr-only">การดำเนินการ</span></th>
          </tr>
        </thead>
        <tbody>
          {visible.map((item) => <tr className="border-b border-[var(--border)] last:border-b-0" data-testid={`knowledge-status-${item.id}`} key={item.id}>
            <td className="py-2 pr-2"><StatusPill status={item.status} label={knowledgeStatusLabelTh(item.status)} /></td>
            <td className="max-w-[18rem] truncate py-2 pr-2" title={item.source?.title || item.sourceVersion}>{item.source?.title || item.sourceVersion}</td>
            <td className="py-2 pr-2 text-muted">{item.revision}</td>
            <td className="py-2 pr-2 text-muted">{statusDetail(item)}{item.failureCode ? ` · ${item.failureCode}` : ''}</td>
            <td className="whitespace-nowrap py-2 pr-2 text-muted">{shortTime(item.updatedAt || item.createdAt)}</td>
            <td className="py-2 text-right">{item.source?.id && !item.source.revoked && <button className="btn px-2 text-[10px]" data-testid={`knowledge-withdraw-${item.source.id}`} type="button" onClick={() => withdraw(item)}>ถอนออก</button>}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-muted" data-testid="knowledge-admissions-pager">
      <span>{items.length} รายการ · หน้า {current + 1}/{pageCount}</span>
      <div className="flex gap-2">
        <button className="btn px-2 text-[11px]" type="button" onClick={() => setPage(current - 1)} disabled={current === 0} aria-label="หน้าก่อนหน้าของรายการเพิ่มเข้าคลังความรู้">ก่อนหน้า</button>
        <button className="btn px-2 text-[11px]" type="button" onClick={() => setPage(current + 1)} disabled={current >= pageCount - 1} aria-label="หน้าถัดไปของรายการเพิ่มเข้าคลังความรู้">ถัดไป</button>
      </div>
    </div>
  </Card>
}

function KnowledgeQuery({ businessId, projectId, onMessage }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    if (!query.trim()) return
    setBusy(true)
    try {
      const result = await api('/api/knowledge/queries', { method: 'POST', body: { businessId, projectId, query: query.trim(), topK: 10 } })
      setResults(result)
    } catch (error) { onMessage(error.message) } finally { setBusy(false) }
  }
  return <Card className="mb-4">
    <SectionTitle>ค้นหาความรู้ที่เพิ่มเข้าคลังแล้ว</SectionTitle>
    <form className="mt-2 flex flex-wrap gap-2" onSubmit={submit} data-testid="knowledge-query-form">
      <input className="input min-w-[16rem] flex-1" data-testid="knowledge-query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="ถามเกี่ยวกับไฟล์เหล่านี้" aria-label="คำค้นหาความรู้" />
      <button className="btn btn-primary flex items-center gap-1" data-testid="knowledge-query-submit" type="submit" disabled={busy}><Search size={13} /> {busy ? 'กำลังค้นหา…' : 'ค้นหา'}</button>
    </form>
    {results && <div className="mt-3 space-y-2" aria-live="polite">
      <p className="text-[10px] text-muted">คลังความรู้รุ่นที่ {results.corpusGeneration ?? '—'}</p>
      {results.results?.length ? results.results.map((result) => <div className="rounded border border-[var(--border)] p-2 text-xs" key={result.citationId || result.id}>
        <p>{result.text}</p>
        {result.citationId && <a className="mt-1 inline-block text-[10px] text-[var(--brand-dark)]" href={`/api/knowledge/citations/${encodeURIComponent(result.citationId)}`} target="_blank" rel="noreferrer">เปิดแหล่งอ้างอิง</a>}
      </div>) : <p className="text-xs text-muted">ไม่พบความรู้ที่ตรงกัน</p>}
    </div>}
  </Card>
}

function AddManagedFile({ businessId, projectId, mounts, onSaved, onClose }) {
  const [kind, setKind] = useState(mounts.length ? 'LOCAL_FILE' : 'EXTERNAL_URL')
  const [file, setFile] = useState(null)
  const [externalUrl, setExternalUrl] = useState('')
  const [relativePath, setRelativePath] = useState('Documents/')
  const [mountId, setMountId] = useState(mounts[0]?.id || '')
  const [error, setError] = useState(null)
  return (
    <Modal open onClose={onClose} title="เพิ่มไฟล์ในระบบ">
      <form onSubmit={async (event) => {
        event.preventDefault()
        setError(null)
        try {
          const local = kind === 'LOCAL_FILE'
          if (local && !file) throw new Error('เลือกไฟล์จากเครื่อง')
          const payload = local ? {
            businessId, projectId, storageKind: kind, mountId,
            relativePath: `${relativePath.replace(/[\\/]+$/, '')}/${file.name}`,
            contentBase64: await toBase64(file), name: file.name,
            mime: file.type || 'application/octet-stream', size: file.size,
          } : {
            businessId, projectId, storageKind: kind, externalUrl,
            name: new URL(externalUrl).pathname.split('/').pop() || 'ไฟล์ภายนอก',
            mime: 'application/octet-stream', size: 0,
          }
          await api('/api/files', { method: 'POST', body: payload })
          onSaved(); onClose()
        } catch (err) { setError(err.message) }
      }}>
        <Field label="ที่จัดเก็บ"><select className="input" value={kind} onChange={(event) => setKind(event.target.value)}><option value="EXTERNAL_URL">ลิงก์ภายนอก</option><option value="LOCAL_FILE" disabled={!mounts.length}>ไฟล์ในเครื่องที่ระบบจัดการ</option></select></Field>
        {kind === 'LOCAL_FILE' ? <>
          <Field label="ที่เชื่อมต่ออุปกรณ์ (Device mount)"><select className="input" value={mountId} onChange={(event) => setMountId(event.target.value)}>{mounts.map((mount) => <option key={mount.id} value={mount.id}>{mount.deviceKey} · {mount.rootPath}</option>)}</select></Field>
          <Field label="โฟลเดอร์ภายในที่เชื่อมต่อ"><input className="input" value={relativePath} onChange={(event) => setRelativePath(event.target.value)} required /></Field>
          <Field label="ไฟล์"><input className="input" type="file" onChange={(event) => setFile(event.target.files?.[0] || null)} required /></Field>
        </> : <Field label="ลิงก์ HTTPS"><input className="input" type="url" value={externalUrl} onChange={(event) => setExternalUrl(event.target.value)} required /></Field>}
        {error && <p role="alert" className="mb-3 text-xs text-[var(--danger)]">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>ยกเลิก</button><button className="btn btn-primary" type="submit">บันทึก</button></div>
      </form>
    </Modal>
  )
}

function ManagedFilesPanelBody({ businessId, projectId = null, businessTools = false }) {
  const [adding, setAdding] = useState(false)
  const [textAdding, setTextAdding] = useState(false)
  const [message, setMessage] = useState(null)
  const [view, setView] = useState('grid')
  const query = projectId ? `/api/files?projectId=${encodeURIComponent(projectId)}` : `/api/business/files?businessId=${encodeURIComponent(businessId)}`
  const files = useFetch(businessId ? query : null, [businessId, projectId])
  const mounts = useFetch(businessId ? `/api/files/mounts?businessId=${encodeURIComponent(businessId)}` : null, [businessId])
  const knowledge = useScopedKnowledgeFetch(businessId, projectId)
  const activeMounts = useMemo(() => (mounts.data || []).filter((mount) => mount.status === 'ACTIVE'), [mounts.data])
  const assets = files.data?.assets || []
  const groups = files.data?.groups || []
  const knowledgeByAssetId = useMemo(() => {
    const latest = new Map()
    for (const item of knowledge.data?.items || []) {
      if (item.source?.fileAssetId && !latest.has(item.source.fileAssetId)) latest.set(item.source.fileAssetId, item)
    }
    return latest
  }, [knowledge.data])
  const reloadKnowledge = knowledge.reload
  if (files.loading || mounts.loading) return <LoadingCard />
  if (files.error) return <ErrorState detail={files.error} retry={files.reload} />
  const admitAsset = async (asset) => {
    try {
      await api('/api/knowledge/ingestions', {
        method: 'POST',
        body: {
          businessId,
          projectId,
          idempotencyKey: `files:file:${asset.id}:${asset.sha256 || asset.version}`,
          source: { kind: 'FILE', fileAssetId: asset.id },
        },
      })
      reloadKnowledge()
    } catch (error) { setMessage(error.message) }
  }
  const runBusinessTool = async (path, confirm = false) => {
    const mountId = activeMounts[0]?.id
    if (!mountId) return setMessage('ตั้งค่าที่เชื่อมต่ออุปกรณ์ที่ใช้งานอยู่ก่อน')
    try {
      const result = await api(path, { method: 'POST', body: { businessId, mountId, confirm } })
      setMessage(JSON.stringify(result)); files.reload()
    } catch (error) { setMessage(error.message) }
  }
  return <>
    <div className="mb-4 flex flex-wrap gap-2">
      <button className="btn btn-primary flex items-center gap-1" type="button" onClick={() => setAdding(true)}><Plus size={14} /> เพิ่มไฟล์</button>
      <button className="btn flex items-center gap-1" data-testid="knowledge-admit-text" type="button" onClick={() => setTextAdding(true)}><UploadCloud size={14} /> เพิ่มข้อความ</button>
      <a className="btn inline-flex items-center gap-1" href={`/knowledge/console${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''}`}>คอนโซลความรู้</a>
      {businessTools && <>
        <button className="btn flex items-center gap-1" type="button" onClick={() => runBusinessTool('/api/files/reconcile', false)}><RefreshCw size={14} /> ดูตัวอย่างการกระทบยอด</button>
        <button className="btn" type="button" onClick={() => runBusinessTool('/api/files/reconcile', true)}>ยืนยันการกระทบยอด</button>
        <button className="btn" type="button" onClick={() => runBusinessTool('/api/files/cache/rebuild')}>สร้างแคชใหม่</button>
      </>}
    </div>
    {message && <pre className="card mb-4 overflow-auto text-[10px]">{message}</pre>}
    <KnowledgeQuery key={`query:${businessId}:${projectId || ''}`} businessId={businessId} projectId={projectId} onMessage={setMessage} />
    {!assets.length ? <EmptyState title="ยังไม่มีไฟล์ในระบบ" hint="เพิ่มไฟล์ของธุรกิจหรือโปรเจกต์ เนื้อหาในเครื่องต้องตั้งค่าที่เชื่อมต่ออุปกรณ์ก่อน" /> : <FileManagerViews
      view={view}
      onViewChange={setView}
      assets={assets}
      groups={groups}
      renderAsset={(asset) => <Card key={asset.id}>
        <div className="flex items-start gap-3"><FileText size={20} className="text-[var(--brand-dark)]" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{asset.name}</p><p className="text-[10px] text-muted">{asset.code} · {fileStorageKindLabelTh(asset.storageKind)} · {bytes(asset.size)} · {fileAssetStateLabelTh(asset.state)}</p>{asset.relativePath && <p className="truncate text-[10px] text-muted">{asset.relativePath}</p>}</div>
          <button className="btn px-2" type="button" aria-label={`ลบ ${asset.name}`} onClick={async () => { if (window.confirm(`ลบข้อมูลของไฟล์ ${asset.name} ออกจากระบบ?`)) { await api(`/api/files/${asset.id}`, { method: 'DELETE' }); files.reload() } }}><Trash2 size={13} /></button></div>
        <div className="mt-3 flex flex-wrap gap-2">
          {asset.externalUrl && <a className="btn text-[11px]" href={asset.externalUrl} target="_blank" rel="noreferrer"><ExternalLink size={13} /> เปิด</a>}
          {asset.storageKind === 'LOCAL_FILE' && asset.state === 'ACTIVE' && <a className="btn text-[11px]" href={`/api/files/${asset.id}/content`} target="_blank"><FileText size={13} /> ดู</a>}
          {asset.storageKind === 'MANAGED_BLOB' && asset.state === 'ACTIVE' && <ManagedBlobRecovery key={asset.id} file={asset} onChanged={files.reload} />}
          {asset.storageKind === 'LOCAL_FILE' && asset.localCapability?.available && <button className="btn text-[11px]" type="button" onClick={async () => { try { await api(`/api/files/${asset.id}/reveal`, { method: 'POST', headers: { 'x-zuri-local-intent': 'reveal' } }); setMessage('เปิดใน File Explorer แล้ว') } catch (error) { setMessage(error.message) } }}><FolderOpen size={13} /> แสดงในโฟลเดอร์</button>}
          {asset.storageKind === 'LOCAL_FILE' && <button className="btn text-[11px]" type="button" onClick={async () => { const relativePath = window.prompt('พาธสัมพัทธ์ภายในที่เชื่อมต่อที่ใช้งานอยู่', asset.relativePath || ''); if (!relativePath || !activeMounts[0]) return; try { await api(`/api/files/${asset.id}/relink`, { method: 'POST', body: { mountId: activeMounts[0].id, relativePath } }); files.reload() } catch (error) { setMessage(error.message) } }}>เชื่อมไฟล์ใหม่</button>}
          {knowledgeAsset(asset) && <button className="btn text-[11px]" data-testid={`knowledge-admit-file-${asset.id}`} type="button" onClick={() => admitAsset(asset)} disabled={['QUEUED', 'RUNNING'].includes(knowledgeByAssetId.get(asset.id)?.status)}><UploadCloud size={13} /> {knowledgeByAssetId.get(asset.id) ? 'เพิ่มรุ่นใหม่เข้าคลัง' : 'เพิ่มเข้าคลังความรู้'}</button>}
        </div>
      </Card>}
    />}
    {knowledge.error && <ErrorState title="โหลดรายการเพิ่มเข้าคลังความรู้ไม่สำเร็จ" detail={knowledge.error} retry={reloadKnowledge} />}
    {!knowledge.loading && !knowledge.error && <KnowledgeJobs key={`jobs:${businessId}:${projectId || ''}`} data={knowledge.data} onReload={reloadKnowledge} onMessage={setMessage} />}
    {adding && <AddManagedFile businessId={businessId} projectId={projectId} mounts={activeMounts} onSaved={files.reload} onClose={() => setAdding(false)} />}
    {textAdding && <TextKnowledgeModal key={`text:${businessId}:${projectId || ''}`} businessId={businessId} projectId={projectId} onSaved={reloadKnowledge} onClose={() => setTextAdding(false)} />}
  </>
}

export function ManagedFilesPanel({ businessId, projectId = null, businessTools = false }) {
  const scopeKey = `${businessId || ''}:${projectId || ''}`
  return <ManagedFilesPanelBody
    key={scopeKey}
    businessId={businessId}
    projectId={projectId}
    businessTools={businessTools}
  />
}

export default ManagedFilesPanel
