'use client'

// @req FR-311, FR-313 — the SVG floor plan: pan, pinch and wheel zoom, tap to
//   select, keyboard focus on every table, and in edit mode drag, resize and
//   arrow-key moves. Nothing moves in the live view.
// @spec ADR-131; NFR accessibility (state in words and symbol, not colour alone)
// @tested tests/e2e/fr311-restaurant-floor.spec.js

import { useCallback, useEffect, useRef, useState } from 'react'
import { clamp, ELEMENT_TYPES, snapToWall, AREA_ELEMENT_TYPES } from '../domain/floor-plan'
import { TABLE_STATES } from '../domain/floor-state'
import PlanShape from './PlanShape'

// Paint order, lowest first: areas and floors under walls, tables on top.
const PAINT = { ZONE: 0, ROOM: 1, AISLE: 2, WALL: 3, PILLAR: 4, STAIRS: 5, WINDOW: 6, DOOR: 7, TABLE: 9 }
const paint = (type) => PAINT[type] ?? 8
const DRAG_FIRST_SELECT = ['WALL', 'AISLE', ...AREA_ELEMENT_TYPES]
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

export default function PlanCanvas({
  doc, floorKey, editing, selected, picking = [], states = {}, staff = {}, showStaff, sublabel, filter, placing,
  onSelect, onPlace, onChange, onDragStart, onDragEnd, onCommand, onFloorStep,
}) {
  const stage = useRef(null)
  const svg = useRef(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState({ k: 0.5, x: 0, y: 0 })
  const pointers = useRef(new Map())
  const gesture = useRef(null)
  const floor = doc.floors.find((row) => row.key === floorKey) ?? doc.floors[0]
  const layers = new Map(doc.layers.map((row) => [row.key, row]))
  const elements = doc.elements
    .filter((row) => row.floorKey === floor.key && layers.get(row.layerKey)?.visible !== false)
    .sort((a, b) => paint(a.type) - paint(b.type) || b.w * b.h - a.w * a.h)

  const fit = useCallback(() => {
    if (!size.w || !size.h) return
    const k = Math.min((size.w - 24) / floor.widthCm, (size.h - 24) / floor.heightCm)
    setView({ k, x: (size.w - floor.widthCm * k) / 2, y: (size.h - floor.heightCm * k) / 2 })
  }, [size.w, size.h, floor.widthCm, floor.heightCm])

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ w: Math.round(entry.contentRect.width), h: Math.round(entry.contentRect.height) }))
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => { fit() }, [fit, floor.key])

  const zoomAt = useCallback((factor, x, y) => setView((current) => {
    const k = clamp(current.k * factor, 0.1, 3)
    const ratio = k / current.k
    return { k, x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio }
  }), [])
  const zoom = (factor) => zoomAt(factor, size.w / 2, size.h / 2)

  const local = (event) => {
    const box = svg.current.getBoundingClientRect()
    return [event.clientX - box.left, event.clientY - box.top]
  }
  const world = ([x, y]) => [(x - view.x) / view.k, (y - view.y) / view.k]

  useEffect(() => {
    const node = svg.current
    const wheel = (event) => {
      event.preventDefault()
      const box = node.getBoundingClientRect()
      zoomAt(Math.exp(-event.deltaY * 0.0014), event.clientX - box.left, event.clientY - box.top)
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [zoomAt])

  const elementAt = (event) => {
    const key = event.target.closest?.('[data-key]')?.getAttribute('data-key')
    return key ? doc.elements.find((row) => row.key === key) : null
  }
  const lockedElement = (element) => layers.get(element.layerKey)?.locked

  const down = (event) => {
    const point = local(event)
    pointers.current.set(event.pointerId, point)
    svg.current.setPointerCapture?.(event.pointerId)
    if (pointers.current.size === 2) {
      if (gesture.current?.live) onDragEnd()
      const [a, b] = [...pointers.current.values()]
      gesture.current = { kind: 'pinch', distance: Math.hypot(a[0] - b[0], a[1] - b[1]), middle: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }
      return
    }
    const element = elementAt(event)
    const handle = editing && event.target.getAttribute?.('data-handle')
    let kind = 'pan'
    if (handle) kind = 'resize'
    else if (editing && !placing && element && !lockedElement(element) && (!DRAG_FIRST_SELECT.includes(element.type) || element.key === selected)) kind = 'move'
    gesture.current = { kind, point, at: world(point), view, element: handle ? doc.elements.find((row) => row.key === selected) : element }
  }

  const move = (event) => {
    if (!pointers.current.has(event.pointerId)) return
    const point = local(event)
    pointers.current.set(event.pointerId, point)
    const current = gesture.current
    if (!current) return
    if (current.kind === 'pinch') {
      if (pointers.current.size < 2) return
      const [a, b] = [...pointers.current.values()]
      const distance = Math.hypot(a[0] - b[0], a[1] - b[1])
      const middle = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      setView((v) => ({ ...v, x: v.x + middle[0] - current.middle[0], y: v.y + middle[1] - current.middle[1] }))
      zoomAt(distance / (current.distance || 1), ...middle)
      gesture.current = { ...current, distance, middle }
      return
    }
    const dx = point[0] - current.point[0]
    const dy = point[1] - current.point[1]
    if (!current.moved && Math.hypot(dx, dy) < (event.pointerType === 'mouse' ? 4 : 9)) return
    current.moved = true
    if (current.kind === 'pan') { setView({ ...current.view, x: current.view.x + dx, y: current.view.y + dy }); return }
    const [wx, wy] = world(point)
    const element = current.element
    if (!current.live) { current.live = true; onSelect(element); onDragStart() }
    if (current.kind === 'resize') {
      const radians = (element.rotation * Math.PI) / 180
      const lx = (wx - element.x) * Math.cos(radians) + (wy - element.y) * Math.sin(radians)
      const ly = -(wx - element.x) * Math.sin(radians) + (wy - element.y) * Math.cos(radians)
      const [minW, minH] = ELEMENT_TYPES[element.type].min
      const w = Math.max(minW, Math.round((Math.abs(lx) * 2) / 10) * 10)
      const h = ELEMENT_TYPES[element.type].onWall ? element.h : Math.max(minH, Math.round((Math.abs(ly) * 2) / 10) * 10)
      onChange(element.key, element.style?.round ? { w, h: w } : { w, h })
      return
    }
    let next = {
      x: clamp(Math.round((element.x + wx - current.at[0]) / 10) * 10, 0, floor.widthCm),
      y: clamp(Math.round((element.y + wy - current.at[1]) / 10) * 10, 0, floor.heightCm),
    }
    if (ELEMENT_TYPES[element.type].onWall) next = snapToWall(doc, { ...element, ...next }, floor.key) ?? next
    onChange(element.key, next)
  }

  const up = (event) => {
    if (!pointers.current.delete(event.pointerId)) return
    const current = gesture.current
    if (current?.kind === 'pinch') { if (!pointers.current.size) gesture.current = null; return }
    gesture.current = null
    if (!current) return
    if (current.live) { onDragEnd(); return }
    if (current.moved || event.type === 'pointercancel') return
    if (placing) { const [x, y] = world(local(event)); onPlace({ x, y }) }
    else onSelect(current.element ?? null)
  }

  const tables = elements.filter((row) => row.type === 'TABLE')
  const focusKey = tables.some((row) => row.key === selected) ? selected : tables[0]?.key

  const focusOn = (element) => {
    if (!element) return
    onSelect(element)
    svg.current.querySelector(`[data-key="${CSS.escape(element.key)}"]`)?.focus({ preventScroll: true })
  }

  const keyDown = (event) => {
    const { key } = event
    const focused = event.target.getAttribute?.('data-key')
    const element = doc.elements.find((row) => row.key === (focused ?? selected))
    const arrow = ARROWS[key]
    let handled = true
    if (event.ctrlKey || event.metaKey) handled = Boolean(editing && onCommand(key.toLowerCase()))
    else if (arrow && editing) {
      if (element && !lockedElement(element)) {
        const step = event.shiftKey ? 50 : event.altKey ? 1 : 10
        onCommand('nudge', { x: arrow[0] * step, y: arrow[1] * step, key: element.key })
      } else setView((v) => ({ ...v, x: v.x - arrow[0] * 60, y: v.y - arrow[1] * 60 }))
    } else if (arrow) {
      // Live view: arrows walk to the nearest table in that direction.
      const score = (row) => Math.abs((row.x - element.x) * arrow[0] + (row.y - element.y) * arrow[1])
        + 2.5 * Math.abs((row.x - element.x) * arrow[1] + (row.y - element.y) * arrow[0])
      focusOn(element
        ? tables.filter((row) => (row.x - element.x) * arrow[0] + (row.y - element.y) * arrow[1] > 5).sort((a, b) => score(a) - score(b))[0]
        : tables[0])
    } else if (key === ',' || key === '.') {
      const list = elements.filter((row) => editing || row.type === 'TABLE' || AREA_ELEMENT_TYPES.includes(row.type))
      const at = list.findIndex((row) => row.key === element?.key)
      focusOn(list[at < 0 ? 0 : (at + (key === ',' ? -1 : 1) + list.length) % list.length])
    } else if (key === 'Enter' || key === ' ') {
      if (placing) onPlace({ x: (size.w / 2 - view.x) / view.k, y: (size.h / 2 - view.y) / view.k })
      else if (element) onSelect(element, { activate: true })
    } else if (key === '+' || key === '=') zoom(1.25)
    else if (key === '-') zoom(0.8)
    else if (key === '0') fit()
    else if (key === 'PageUp' || key === 'PageDown') onFloorStep(key === 'PageUp' ? 1 : -1)
    else if (editing && (key === 'Delete' || key === 'Backspace')) onCommand('delete')
    else if (editing && key.toLowerCase() === 'r') onCommand('rotate')
    else if (key === 'Escape') onSelect(null)
    else handled = false
    if (handled) event.preventDefault()
  }

  const font = clamp(14 / view.k, 20, 34)
  const current = doc.elements.find((row) => row.key === selected)

  const label = (element) => {
    const state = states[element.resourceId]
    const words = !editing && state ? TABLE_STATES[state.state].th : ''
    const seats = element.type === 'TABLE' ? `${element.style?.seats ?? 4} ที่` : ''
    return [ELEMENT_TYPES[element.type].th, element.label, seats, words].filter(Boolean).join(' ')
  }

  return (
    <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden bg-[#eef1f4]">
      <svg
        ref={svg} tabIndex={0} role="group" aria-label="ผังร้าน"
        className="absolute inset-0 h-full w-full touch-none select-none"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keyDown}
        onContextMenu={(event) => event.preventDefault()}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          <rect x="-6" y="-6" width={floor.widthCm + 12} height={floor.heightCm + 12} fill="#fff" stroke="#b7c1cb" strokeWidth="2" />
          {editing && Array.from({ length: Math.floor((floor.widthCm - 1) / 100) }, (_, i) => <line key={`v${i}`} x1={(i + 1) * 100} x2={(i + 1) * 100} y1="0" y2={floor.heightCm} stroke="#e3e8ed" strokeWidth="1.5" />)}
          {editing && Array.from({ length: Math.floor((floor.heightCm - 1) / 100) }, (_, i) => <line key={`h${i}`} y1={(i + 1) * 100} y2={(i + 1) * 100} x1="0" x2={floor.widthCm} stroke="#e3e8ed" strokeWidth="1.5" />)}
          {elements.map((element) => {
            const isTable = element.type === 'TABLE'
            const isArea = AREA_ELEMENT_TYPES.includes(element.type)
            const active = editing || isTable || isArea
            const state = !editing ? states[element.resourceId] : null
            const meta = state ? TABLE_STATES[state.state] : null
            const picked = picking.includes(element.resourceId)
            const on = element.key === selected || picked
            const hit = Math.max(element.w + (isTable ? 30 : 0), 46 / view.k)
            const tall = Math.max(element.h + (isTable ? 60 : 0), 46 / view.k)
            const fill = meta && (isTable || ['BUSY', 'RESERVED'].includes(state.state)) ? meta.color : undefined
            return (
              <g
                key={element.key} transform={`translate(${element.x} ${element.y}) rotate(${element.rotation})`}
                opacity={filter && isTable && state && state.state !== filter ? 0.22 : 1}
                {...(active ? { 'data-key': element.key, role: 'button', 'aria-label': label(element), 'aria-pressed': on, tabIndex: element.key === focusKey ? 0 : -1 } : { 'aria-hidden': true })}
                className="outline-none [&:focus-visible>.halo]:block"
              >
                {(isTable || (editing && !isArea)) && <rect x={-hit / 2} y={-tall / 2} width={hit} height={tall} fill="transparent" />}
                <PlanShape element={element} fill={fill} />
                {isTable && (
                  <g transform={`rotate(${-element.rotation})`} fill={meta ? meta.ink : '#3b2a00'} textAnchor="middle" fontWeight="700" style={{ pointerEvents: 'none' }}>
                    <text y="-3" fontSize={font}>{meta && state.state !== 'FREE' ? `${meta.icon} ` : ''}{element.label}</text>
                    <text y={font * 0.85} fontSize={font * 0.8}>{sublabel?.(element, state) ?? `${element.style?.seats ?? 4} ที่`}</text>
                  </g>
                )}
                {element.type === 'BAR' && element.label && <text textAnchor="middle" dy=".35em" fontSize={font} fill="#46515e" transform={`rotate(${-element.rotation})`}>{element.label}</text>}
                <rect className={`halo ${on ? 'block' : 'hidden'}`} x={-element.w / 2 - (isTable ? 34 : 8)} y={-element.h / 2 - (isTable ? 34 : 8)} width={element.w + (isTable ? 68 : 16)} height={element.h + (isTable ? 68 : 16)} rx="10" fill="none" stroke="#1d4ed8" strokeWidth={3 / view.k} strokeDasharray={picked ? `${8 / view.k} ${5 / view.k}` : undefined} />
              </g>
            )
          })}
          {elements.filter((row) => AREA_ELEMENT_TYPES.includes(row.type)).map((element) => {
            const state = !editing ? states[element.resourceId] : null
            return <text key={element.key} x={element.x - element.w / 2 + 14} y={element.y - element.h / 2 + (element.type === 'ROOM' ? 30 + font * 2 : 10 + font)} fontSize={font} fontWeight="700" fill="#46515e" style={{ pointerEvents: 'none' }}>
              {element.label}{state && state.state !== 'FREE' ? ` · ${TABLE_STATES[state.state].icon} ${TABLE_STATES[state.state].th}` : ''}
            </text>
          })}
          {!editing && showStaff && elements.map((element) => {
            const duty = staff[element.resourceId]
            // A pin sits where the assignment was made, not on every table below it.
            if (!duty || duty.fromResourceId !== element.resourceId) return null
            const area = AREA_ELEMENT_TYPES.includes(element.type)
            const height = 24 / view.k
            return duty.names.map((name, i) => {
              const width = (name.length * 9 + 18) / view.k
              const x = area ? element.x + element.w / 2 - width / 2 - 10 : element.x + element.w / 2 + width / 2 - 8
              const y = (area ? element.y - element.h / 2 + height : element.y - element.h / 2 - height / 2) + i * height * 1.15
              return <g key={`${element.key}:${name}`} transform={`translate(${x} ${y})`} style={{ pointerEvents: 'none' }} data-testid="staff-pin">
                <rect x={-width / 2} y={-height / 2} width={width} height={height} rx={height / 2} fill="#1f2937" />
                <text textAnchor="middle" dy=".34em" fontSize={14 / view.k} fontWeight="700" fill="#fff">{name}</text>
              </g>
            })
          })}
          {editing && current && current.floorKey === floor.key && !lockedElement(current) && (() => {
            const radians = (current.rotation * Math.PI) / 180
            const a = current.w / 2 + 8 / view.k
            const b = current.h / 2 + 8 / view.k
            return <circle data-handle="resize" cx={current.x + a * Math.cos(radians) - b * Math.sin(radians)} cy={current.y + a * Math.sin(radians) + b * Math.cos(radians)} r={14 / view.k} fill="#fff" stroke="#1d4ed8" strokeWidth={3 / view.k} />
          })()}
        </g>
      </svg>
      <div className="absolute bottom-2 right-2 flex gap-1">
        <button type="button" className="btn min-h-[48px] min-w-[48px]" aria-label="ซูมเข้า" onClick={() => zoom(1.3)}>+</button>
        <button type="button" className="btn min-h-[48px] min-w-[48px]" aria-label="ซูมออก" onClick={() => zoom(1 / 1.3)}>−</button>
        <button type="button" className="btn min-h-[48px]" onClick={fit}>พอดีจอ</button>
      </div>
    </div>
  )
}
