'use client'
// @req FR-083 — mandatory, keyboard reachable handoff with cancellation and focus return.
// @spec BR-017, ADR-035, NFR-008
// @tested tests/e2e/pipeline-edge-editing.spec.js
import { useEffect, useRef, useState } from 'react'
import { Field } from '@/components/ui'
import { DEPENDENCY_TYPES } from '@/lib/validation/enums'
import { dependencyTypeLabelTh } from '@/lib/presentation/labels-th'

export default function HandoffContractDialog({ attempt, onCancel, onSubmit }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} aria-label="สัญญาส่งมอบ" style={{ width: 'min(32rem, calc(100% - 2rem))' }} className="modal-surface max-h-[90vh] overflow-y-auto p-5" onCancel={event => { event.preventDefault(); onCancel() }}>
    <h2 className="mb-3 text-sm font-bold">สัญญาส่งมอบ</h2>
    <p className="mb-3 text-xs">{attempt.sourceTitle} → {attempt.targetTitle}</p>
    <form onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      onSubmit({ dependencyType: data.get('relation'), contract: { version: 1,
        deliverable: data.get('deliverable'), acceptance: data.get('acceptance') === 'GATE'
          ? { kind: 'GATE', gateCode: data.get('gateCode') }
          : { kind: 'MANUAL', satisfied: data.get('satisfied') === 'on' } } })
    }}>
      <Field label="ความสัมพันธ์"><select aria-label="ความสัมพันธ์" name="relation" className="input" autoFocus defaultValue={attempt.dependencyType || 'BLOCKS'}>{DEPENDENCY_TYPES.map(type => <option key={type} value={type}>{dependencyTypeLabelTh(type)}</option>)}</select></Field>
      <Field label="สิ่งที่ส่งมอบ"><textarea aria-label="สิ่งที่ส่งมอบ" name="deliverable" className="input" required maxLength={2000} defaultValue={attempt.contract?.deliverable || ''} /></Field>
      <AcceptanceFields contract={attempt.contract} />
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn" onClick={onCancel}>ยกเลิก</button>
        <button type="submit" className="btn btn-primary">สร้างการส่งมอบ</button>
      </div>
    </form>
  </dialog>
}
function AcceptanceFields({ contract }) {
  const [kind, setKind] = useState(contract?.acceptance.kind || 'MANUAL')
  return <>
    <Field label="การยอมรับงาน"><select aria-label="การยอมรับงาน" className="input" name="acceptance" value={kind} onChange={e => setKind(e.target.value)}><option value="MANUAL">ตัดสินใจยอมรับด้วยตนเอง</option><option value="GATE">ใช้ด่านตรวจที่มีอยู่</option></select></Field>
    {kind === 'MANUAL' ? <label className="mb-3 flex gap-2 text-xs"><input name="satisfied" type="checkbox" defaultChecked={contract?.acceptance.satisfied === true} />ยอมรับงานแล้ว</label> : <Field label="รหัสด่านตรวจที่ใช้ยอมรับงาน" hint="ต้องเป็นด่านตรวจที่กำกับงานก่อนหน้าในโปรเจกต์หรือกลุ่มงานของมัน"><input aria-label="รหัสด่านตรวจที่ใช้ยอมรับงาน" name="gateCode" className="input" defaultValue={contract?.acceptance.gateCode || ''} required /></Field>}
  </>
}
