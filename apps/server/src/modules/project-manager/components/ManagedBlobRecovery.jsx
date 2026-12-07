'use client'

// @req FR-292, FR-293 — explicit original-byte recovery with truthful custody UX.
// @spec ADR-115, SEC-008
// @tested tests/browser/managed-blob-recovery-browser.test.js
import { useEffect, useRef, useState } from 'react'

// Display-only Thai labels; the stored operation state values are unchanged.
const STATE_TH = {
  PREPARED: 'เตรียมแล้ว', PREVIEWED: 'ดูตัวอย่างแล้ว', STAGING: 'กำลังเตรียมไฟล์', STAGED: 'เตรียมไฟล์แล้ว',
  COMMITTED: 'บันทึกแล้ว', ABANDONED: 'ยกเลิกแล้ว', UNKNOWN: 'ไม่ทราบสถานะ',
}

async function send(url, { method = 'GET', body, signal } = {}) {
  const headers = {}
  if (method === 'POST') {
    let response
    try { response = await fetch('/api/auth/csrf', { cache: 'no-store', signal }) }
    catch { throw Object.assign(new Error('ตรวจสอบเซสชันของคุณไม่สำเร็จ ยังไม่ได้ส่งคำขอกู้คืนใด ๆ'), { ambiguous: false }) }
    if (!response.ok) throw Object.assign(new Error('ตรวจสอบเซสชันของคุณไม่สำเร็จ กรุณาเข้าสู่ระบบอีกครั้งก่อนดำเนินการต่อ'), { ambiguous: false })
    headers['X-Zuri-API-Write-CSRF'] = (await response.json()).token
    if (!(body instanceof FormData)) headers['Content-Type'] = 'application/json'
  }
  let response
  try {
    response = await fetch(url, { method, headers, cache: 'no-store', signal,
      ...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }) })
  } catch { throw Object.assign(new Error('ไม่ได้รับผลตอบกลับของการกู้คืน'), { ambiguous: true }) }
  const data = await response.json().catch(() => null)
  if (!data) throw Object.assign(new Error('อ่านผลตอบกลับของการกู้คืนไม่ได้'), { ambiguous: true })
  if (!response.ok) throw Object.assign(new Error(data.message || 'คำขอกู้คืนถูกปฏิเสธ'), {
    code: data.code, status: response.status, retryable: data.retryable,
    ambiguous: response.status >= 500 && data.code !== 'MANAGED_BLOB_RECOVERY_NOT_QUALIFIED',
  })
  return data
}

export function ManagedBlobRecovery({ file, onChanged = () => {} }) {
  const [open, setOpen] = useState(false), [operation, setOperation] = useState(null)
  const [original, setOriginal] = useState(null), [binding, setBinding] = useState(null)
  const [knownId, setKnownId] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(null)
  const [needsStatus, setNeedsStatus] = useState(false), [prepareUncertain, setPrepareUncertain] = useState(false)
  const inFlight = useRef(false), controller = useRef(null)
  useEffect(() => () => { controller.current?.abort() }, [])
  const base = `/api/files/${encodeURIComponent(file.id)}/recovery-operations`
  async function run(action) {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setError(null)
    const abort = new AbortController(); controller.current = abort
    try {
      let next
      if (action === 'prepare') next = await send(base, { method: 'POST', body: { expectedVersion: file.version }, signal: abort.signal })
      else {
        const id = operation?.operationId || knownId.trim()
        if (!id) throw new Error('กรอกรหัสการดำเนินการจากการกู้คืนครั้งก่อนของไฟล์นี้')
        const url = `${base}/${encodeURIComponent(id)}`
        if (action === 'status') next = await send(url, { signal: abort.signal })
        else {
          let body
          if (action === 'preview') {
            if (!original || !operation?.descriptor) throw new Error('เลือกไฟล์ต้นฉบับที่ตรงกันก่อนดูตัวอย่าง')
            body = new FormData(); body.append('descriptor', JSON.stringify(operation.descriptor)); body.append('content', original)
          } else if (action === 'inspect') body = {}
          else if (action === 'abandon') body = { expectedOperationVersion: operation.version }
          else body = { confirmationBinding: binding, expectedOperationVersion: operation.version }
          next = await send(`${url}/${action}`, { method: 'POST', body, signal: abort.signal })
        }
      }
      if (abort.signal.aborted) return
      setNeedsStatus(false)
      if (next.confirmationBinding) setBinding(next.confirmationBinding)
      // Do not discard the descriptor on preview; it is matching evidence,
      // never a ref, permission or provider choice.
      setOperation(current => ({ ...current, ...next })); setKnownId(next.operationId)
      if (next.state === 'COMMITTED') onChanged()
    } catch (err) {
      if (!abort.signal.aborted) {
        const ambiguous = err.ambiguous === true
        if (ambiguous && operation?.operationId) setNeedsStatus(true)
        if (ambiguous && action === 'prepare') setPrepareUncertain(true)
        setError(err.message + (ambiguous ? operation?.operationId
          ? ' ตรวจสอบสถานะก่อนทำรายการเขียนซ้ำ'
          : ' อย่าเตรียมซ้ำโดยไม่ตรวจสอบ อาจมีการเตรียมที่ยังไม่เสร็จค้างอยู่จนกว่าจะหมดอายุ' : ''))
      }
    } finally {
      if (!abort.signal.aborted) setBusy(false)
      inFlight.current = false
    }
  }
  if (!open) return <button type="button" className="btn text-[11px]" onClick={() => setOpen(true)}>กู้คืนไฟล์ต้นฉบับ</button>
  return <section aria-label="กู้คืนไฟล์ต้นฉบับ" className="mt-3 rounded border border-[var(--border)] p-3 text-xs">
    <p className="font-semibold">กู้คืนไฟล์ต้นฉบับ</p>
    <p>กู้คืนข้อมูลต้นฉบับของไฟล์นี้ให้ตรงทุกไบต์ การดูตัวอย่างไม่เปลี่ยนเนื้อหาของไฟล์ การกู้คืนจะยังใช้ไม่ได้จนกว่าการถ่ายโอนข้อมูลสำรองจะผ่านการรับรอง</p>
    {error && <p role="alert" className="my-2 text-[var(--danger)]">{error}</p>}
    {!operation && <>
      <button className="btn" type="button" disabled={busy || prepareUncertain} onClick={() => run('prepare')}>เตรียมการกู้คืน</button>
      <label className="block">รหัสการดำเนินการครั้งก่อน<input className="input" value={knownId} onChange={e => setKnownId(e.target.value)} /></label>
      <button className="btn" type="button" disabled={busy || !knownId.trim()} onClick={() => run('status')}>โหลดการดำเนินการ</button>
    </>}
    {operation && <>
      <p>รหัสการดำเนินการ: <span data-testid="recovery-operation-id">{operation.operationId}</span></p>
      <p role="status">สถานะ: {STATE_TH[operation.state] || operation.state}</p>
      {operation.descriptor && <p>ไฟล์รุ่นที่ {operation.descriptor.fileVersion} · {operation.descriptor.byteLength} ไบต์ · SHA-256 {operation.descriptor.sha256} · {operation.descriptor.purpose}</p>}
      {operation.state === 'PREPARED' && <>
        <label className="block">ไฟล์ต้นฉบับที่ตรงกัน<input type="file" onChange={e => setOriginal(e.target.files?.[0] || null)} /></label>
        <button className="btn" type="button" disabled={busy || needsStatus || !original} onClick={() => run('preview')}>ดูตัวอย่างไฟล์ต้นฉบับ</button>
      </>}
      {operation.state === 'PREVIEWED' && !binding && operation.descriptor && original && <button className="btn" type="button" disabled={busy || needsStatus} onClick={() => run('preview')}>กู้คืนการผูกตัวอย่าง</button>}
      {operation.state === 'PREVIEWED' && binding && <button className="btn" type="button" disabled={busy || needsStatus} onClick={() => run('stage')}>เตรียมไฟล์ต้นฉบับที่ตรวจสอบแล้ว</button>}
      {operation.state === 'STAGED' && binding && <button className="btn btn-primary" type="button" disabled={busy || needsStatus} onClick={() => run('confirm')}>ยืนยันการกู้คืนไฟล์นี้</button>}
      {['STAGING', 'UNKNOWN'].includes(operation.state) && <p>รายการเขียนภายนอกอาจยังค้างอยู่ ให้ตรวจสอบการดำเนินการนี้ และอย่าอัปโหลดหรือส่ง PUT ซ้ำ</p>}
      {operation.state === 'COMMITTED' && <p>{operation.targetCurrent && operation.availability === 'VERIFIED'
        ? 'บันทึกข้อมูลของไฟล์แล้ว และตรวจสอบไบต์ต้นฉบับตรงกันตอนยืนยัน'
        : operation.targetCurrent ? 'บันทึกข้อมูลของไฟล์แล้ว การอ่านสถานะนี้ยังไม่ได้ตรวจสอบว่าไบต์ปัจจุบันพร้อมใช้งาน'
          : 'เป็นการบันทึกในอดีตเท่านั้น ไม่ใช่ไฟล์รุ่นปัจจุบันแล้ว'}</p>}
      {operation.availability === 'RECOVERY_REQUIRED' && <p role="alert">ไม่พบเนื้อหาที่บันทึกไว้ ต้องกู้คืนเพิ่มเติม</p>}
      {operation.custody?.unresolved && <p>ยังระบุผู้ครอบครองข้อมูลไม่ได้ ไบต์ที่เก็บไว้: {operation.custody.spoolBytes} การล้างข้อมูล: {operation.custody.cleanup}</p>}
      {!binding && ['PREVIEWED', 'STAGED'].includes(operation.state) && <p>หน้านี้ไม่ได้เก็บการผูกยืนยันไว้แล้ว ก่อนเตรียมไฟล์ ไฟล์ต้นฉบับเดิมสามารถกู้คืนการผูกใหม่ได้ มิฉะนั้นให้ตรวจสอบหรือยกเลิก การตรวจสถานะไม่ต่ออายุสิทธิ์</p>}
      <button className="btn" type="button" disabled={busy} onClick={() => run('status')}>ตรวจสอบสถานะการดำเนินการ</button>
      <button className="btn" type="button" disabled={busy} onClick={() => run('inspect')}>ตรวจสอบรายการเขียนที่มีอยู่</button>
      {!['COMMITTED', 'ABANDONED'].includes(operation.state) && <button className="btn" type="button" disabled={busy || needsStatus} onClick={() => run('abandon')}>ยกเลิกโดยไม่แนบไฟล์</button>}
    </>}
    <button className="btn" type="button" disabled={busy} onClick={() => setOpen(false)}>ปิด</button>
  </section>
}
