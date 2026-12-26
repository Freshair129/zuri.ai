'use client'

// @req FR-313, FR-314 — the edit side panel: every change without dragging, the
//   confirmed parent, layers, floors, publish checks and earlier versions.
// @spec ADR-131 (a parent suggested from the drawing applies only when a person confirms it)
// @tested tests/e2e/fr311-restaurant-floor.spec.js

import { BOOKABLE_ELEMENT_TYPES, ELEMENT_TYPES, parentKinds, suggestParent } from '../domain/floor-plan'
import {
  addFloor, duplicateElement, patchElement, patchFloor, patchLayer, removeElement, removeFloor,
} from './editor-ops'

const row = 'mt-2 grid grid-cols-[92px_1fr] items-center gap-2 text-sm'
const field = 'input min-h-[48px] w-full'
const button = 'btn min-h-[48px] justify-center'

function Stepper({ id, label, value, step, min, max, onChange }) {
  const set = (next) => Number.isFinite(next) && onChange(Math.max(min, Math.min(max, Math.round(next))))
  return (
    <div className={row}>
      <label htmlFor={id}>{label}</label>
      <div className="grid grid-cols-[48px_1fr_48px] gap-1">
        <button type="button" className={button} aria-label={`ลด${label}`} onClick={() => set(value - step)}>−</button>
        <input id={id} key={value} className={`${field} text-center`} inputMode="numeric" defaultValue={value}
          onBlur={(event) => event.target.value !== String(value) && set(Number(event.target.value))}
          onKeyDown={(event) => event.key === 'Enter' && set(Number(event.target.value))} />
        <button type="button" className={button} aria-label={`เพิ่ม${label}`} onClick={() => set(value + step)}>+</button>
      </div>
    </div>
  )
}

function ElementForm({ editor, element, floor, onSelect }) {
  const doc = editor.doc
  const patch = (values) => editor.change((d) => patchElement(d, element.key, values))
  const style = (values) => patch({ style: { ...element.style, ...values } })
  const bookable = BOOKABLE_ELEMENT_TYPES.includes(element.type)
  const parents = doc.elements.filter((area) => area.floorKey === element.floorKey && area.key !== element.key
    && parentKinds(element.type).includes(area.type))
  const suggestion = suggestParent(doc, element)
  const onWall = ELEMENT_TYPES[element.type].onWall
  return (
    <>
      <h2 className="text-lg font-bold">{ELEMENT_TYPES[element.type].th} {element.label}</h2>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" className={button} disabled={onWall} onClick={() => patch({ rotation: (element.rotation + 90) % 360 })}>หมุน 90°</button>
        <button type="button" className={button} onClick={() => editor.change((d) => duplicateElement(d, element.key))}>ทำสำเนา</button>
      </div>
      <div className={row}>
        <label htmlFor="el-name">ชื่อ</label>
        <input id="el-name" key={element.key + element.label} className={field} maxLength={60} defaultValue={element.label ?? ''}
          onBlur={(event) => event.target.value.trim() !== element.label && patch({ label: event.target.value.trim() })}
          onKeyDown={(event) => event.key === 'Enter' && event.target.blur()} />
      </div>
      {element.type === 'TABLE' && <>
        <Stepper id="el-seats" label="ที่นั่ง" value={element.style?.seats ?? 4} step={1} min={1} max={100} onChange={(seats) => style({ seats })} />
        <Stepper id="el-extra" label="เสริมได้" value={element.style?.maxExtraSeats ?? 0} step={1} min={0} max={100} onChange={(maxExtraSeats) => style({ maxExtraSeats })} />
      </>}
      <Stepper id="el-w" label="กว้าง ซม." value={element.w} step={10} min={ELEMENT_TYPES[element.type].min[0]} max={10000} onChange={(w) => patch(element.style?.round ? { w, h: w } : { w })} />
      {!onWall && !element.style?.round && <Stepper id="el-h" label="ลึก ซม." value={element.h} step={element.type === 'WALL' ? 5 : 10} min={ELEMENT_TYPES[element.type].min[1]} max={10000} onChange={(h) => patch({ h })} />}
      <Stepper id="el-x" label="ซ้าย–ขวา" value={element.x} step={10} min={0} max={floor.widthCm} onChange={(x) => patch({ x })} />
      <Stepper id="el-y" label="บน–ล่าง" value={element.y} step={10} min={0} max={floor.heightCm} onChange={(y) => patch({ y })} />
      {!onWall && <Stepper id="el-rot" label="มุม °" value={element.rotation} step={15} min={-15} max={374} onChange={(rotation) => patch({ rotation: (rotation + 360) % 360 })} />}
      {bookable && element.type !== 'ZONE' && <>
        <div className={row}>
          <label htmlFor="el-parent">อยู่ใน</label>
          <select id="el-parent" className={field} value={element.style?.parentKey === undefined ? '__keep' : element.style.parentKey ?? ''}
            onChange={(event) => style({ parentKey: event.target.value === '__keep' ? undefined : event.target.value || null })}>
            <option value="__keep">{element.resourceId ? 'ตามที่บันทึกไว้' : 'ยังไม่ได้ยืนยัน'}</option>
            <option value="">ไม่อยู่ในโซนหรือห้อง</option>
            {parents.map((area) => <option key={area.key} value={area.key}>{area.label}</option>)}
          </select>
        </div>
        {suggestion && element.style?.parentKey !== suggestion.key && (
          <button type="button" className={`${button} mt-2 w-full`} onClick={() => style({ parentKey: suggestion.key })}>ตามผัง: ยืนยันว่าอยู่ใน {suggestion.label}</button>
        )}
      </>}
      <button type="button" className={`${button} mt-3 w-full text-red-700`} onClick={() => { editor.change((d) => removeElement(d, element.key)); onSelect(null) }}>ลบ</button>
    </>
  )
}

export default function EditorPanel({ editor, floorKey, selected, onSelect, onFloor, confirm }) {
  const { doc, check } = editor
  const element = doc.elements.find((item) => item.key === selected)
  const floor = doc.floors.find((item) => item.key === floorKey) ?? doc.floors[0]
  if (element) return <ElementForm key={element.key} editor={editor} element={element} floor={floor} onSelect={onSelect} />
  const issues = [...check.errors.map((item) => ({ ...item, error: true })), ...check.warnings]
  const published = editor.versions.filter((version) => version.status === 'ARCHIVED')
  const current = editor.versions.find((version) => version.status === 'PUBLISHED')
  return (
    <>
      <h2 className="text-lg font-bold">ฉบับร่าง {editor.number}</h2>
      <p className="text-sm text-muted">{current ? `หน้าร้านยังใช้ฉบับที่ ${current.number} จนกว่าจะเผยแพร่` : 'ยังไม่เคยเผยแพร่ หน้าร้านจะเห็นผังเมื่อเผยแพร่'}</p>
      <h3 className="mb-1 mt-4 text-sm font-bold">ตรวจผัง</h3>
      {issues.length ? <ul className="space-y-1">{issues.slice(0, 8).map((item, i) => (
        <li key={`${item.code}:${item.key}:${i}`}>
          <button type="button" className="btn min-h-[48px] w-full justify-start whitespace-normal text-left" disabled={!doc.elements.some((e) => e.key === item.key)}
            onClick={() => { const target = doc.elements.find((e) => e.key === item.key); onFloor(target.floorKey); onSelect(target.key) }}>
            <b className={item.error ? 'text-red-700' : 'text-amber-800'}>{item.error ? 'ต้องแก้' : 'เตือน'}</b> {item.message}
          </button>
        </li>
      ))}</ul> : <p className="text-sm">ไม่พบปัญหา</p>}
      <h3 className="mb-1 mt-4 text-sm font-bold">เลเยอร์</h3>
      {doc.layers.map((layer) => (
        <div key={layer.key} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1 border-b border-[var(--border)] py-1 text-sm">
          <span>{layer.name}</span>
          <button type="button" className={button} aria-pressed={layer.visible} aria-label={`แสดง ${layer.name}`} onClick={() => editor.change((d) => patchLayer(d, layer.key, { visible: !layer.visible }))}>{layer.visible ? 'แสดง' : 'ซ่อน'}</button>
          <button type="button" className={button} aria-pressed={layer.locked} aria-label={`ล็อก ${layer.name}`} onClick={() => editor.change((d) => patchLayer(d, layer.key, { locked: !layer.locked }))}>{layer.locked ? 'ล็อกอยู่' : 'ล็อก'}</button>
        </div>
      ))}
      <h3 className="mb-1 mt-4 text-sm font-bold">ชั้นนี้</h3>
      <div className={row}>
        <label htmlFor="floor-name">ชื่อ</label>
        <input id="floor-name" key={floor.key + floor.name} className={field} maxLength={60} defaultValue={floor.name}
          onBlur={(event) => event.target.value.trim() && event.target.value.trim() !== floor.name && editor.change((d) => patchFloor(d, floor.key, { name: event.target.value.trim() }))}
          onKeyDown={(event) => event.key === 'Enter' && event.target.blur()} />
      </div>
      <Stepper id="floor-w" label="กว้าง ซม." value={floor.widthCm} step={100} min={200} max={20000} onChange={(widthCm) => editor.change((d) => patchFloor(d, floor.key, { widthCm }))} />
      <Stepper id="floor-h" label="ลึก ซม." value={floor.heightCm} step={100} min={200} max={20000} onChange={(heightCm) => editor.change((d) => patchFloor(d, floor.key, { heightCm }))} />
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" className={button} disabled={doc.floors.length >= 10} onClick={() => editor.change((d) => addFloor(d))}>เพิ่มชั้น</button>
        <button type="button" className={`${button} text-red-700`} disabled={doc.floors.length < 2}
          onClick={() => confirm({ title: `ลบ${floor.name}`, body: 'ของทุกชิ้นบนชั้นนี้จะถูกลบจากฉบับร่าง ย้อนกลับได้', ok: 'ลบชั้น', run: () => editor.change((d) => removeFloor(d, floor.key)) })}>ลบชั้น</button>
      </div>
      {published.length > 0 && <>
        <h3 className="mb-1 mt-4 text-sm font-bold">ฉบับก่อนหน้า</h3>
        {published.slice(0, 3).map((version) => (
          <button key={version.id} type="button" className={`${button} mb-1 w-full`}
            onClick={() => confirm({ title: `นำฉบับที่ ${version.number} มาแก้`, body: 'ฉบับร่างปัจจุบันจะถูกแทนที่ หน้าร้านยังไม่เปลี่ยนจนกว่าจะเผยแพร่', ok: 'นำมาแก้', run: () => editor.restore(version.id) })}>
            นำฉบับที่ {version.number} มาแก้
          </button>
        ))}
      </>}
    </>
  )
}
