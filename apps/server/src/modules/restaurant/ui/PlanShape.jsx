'use client'

// @req FR-313 — the top-down symbol of each element type, drawn in centimetres
//   around the element's centre.
// @spec ADR-131; docs/architecture/floor-plan-editor/pos.html (approved design)
// @tested tests/e2e/fr311-restaurant-floor.spec.js

const INK = '#39434f'
const MUTED = '#7b8794'

/** Chair positions around a table, in the table's own coordinates. */
function chairs(element) {
  const seats = element.style?.seats ?? 4
  const { w, h } = element
  if (element.style?.round) {
    return Array.from({ length: seats }, (_, i) => {
      const angle = (i / seats) * Math.PI * 2 - Math.PI / 2
      return [Math.cos(angle) * (w / 2 + 16), Math.sin(angle) * (h / 2 + 16), (angle * 180) / Math.PI + 90]
    })
  }
  const ends = seats >= 6 && seats % 2 === 0 && seats <= Math.floor(w / 52) * 2 + 2 && w / h > 1.6 ? 1 : 0
  const rest = seats - ends * 2
  const row = (count, y, angle) => Array.from({ length: count }, (_, i) => [-w / 2 + (w / count) * (i + 0.5), y, angle])
  return [
    ...row(Math.ceil(rest / 2), -h / 2 - 16, 0),
    ...row(rest - Math.ceil(rest / 2), h / 2 + 16, 180),
    ...(ends ? [[-w / 2 - 16, 0, 270], [w / 2 + 16, 0, 90]] : []),
  ]
}

export default function PlanShape({ element, fill }) {
  const { w, h } = element
  const x = -w / 2
  const y = -h / 2
  const box = (props) => <rect x={x} y={y} width={w} height={h} {...props} />
  switch (element.type) {
    case 'WALL': return box({ fill: INK })
    case 'PILLAR': return <>{box({ fill: INK })}<path d={`M${x} ${y}L${-x} ${-y}M${x} ${-y}L${-x} ${y}`} stroke="#fff" strokeWidth="3" /></>
    case 'WINDOW': return <>{box({ fill: '#d6eaf5', stroke: INK, strokeWidth: 3 })}<line x1={x} x2={-x} y1="0" y2="0" stroke={MUTED} strokeWidth="2" /></>
    case 'DOOR': {
      const leaf = (hinge, direction, length) => <g key={hinge}>
        <path d={`M${hinge} 0V${-length}A${length} ${length} 0 0 ${direction > 0 ? 1 : 0} ${hinge + direction * length} 0`} fill="none" stroke="#8793a0" strokeWidth="2.5" strokeDasharray="7 5" />
        <line x1={hinge} y1="0" x2={hinge} y2={-length} stroke={INK} strokeWidth="6" />
      </g>
      return <>{box({ fill: '#fff' })}{w >= 140 ? [leaf(x, 1, w / 2), leaf(-x, -1, w / 2)] : leaf(x, 1, w)}
        <rect x={x} y={y} width="6" height={h} fill={INK} /><rect x={-x - 6} y={y} width="6" height={h} fill={INK} /></>
    }
    case 'STAIRS': {
      const steps = Math.max(4, Math.round(h / 28))
      return <>{box({ fill: '#f1f4f7', stroke: MUTED, strokeWidth: 3 })}
        {Array.from({ length: steps - 1 }, (_, i) => <line key={i} x1={x} x2={-x} y1={y + (h / steps) * (i + 1)} y2={y + (h / steps) * (i + 1)} stroke={MUTED} strokeWidth="2" />)}
        <path d={`M0 ${-y - 14}V${y + 18}m-12 14l12 -14l12 14`} fill="none" stroke="#566171" strokeWidth="4" /></>
    }
    case 'AISLE': return box({ fill: '#e9edf1' })
    case 'TABLE': return <>
      {chairs(element).map(([a, b, r], i) => <rect key={i} x="-18" y="-15" width="36" height="28" rx="8" fill="#fff" stroke={MUTED} strokeWidth="2.5" transform={`translate(${a} ${b}) rotate(${r})`} />)}
      {element.style?.round
        ? <circle r={w / 2} fill={fill ?? '#f3e2c6'} stroke={INK} strokeWidth="3" />
        : box({ rx: 9, fill: fill ?? '#f3e2c6', stroke: INK, strokeWidth: 3 })}
    </>
    case 'BAR': return <>{box({ rx: 6, fill: '#e4e0d8', stroke: MUTED, strokeWidth: 3 })}<rect x={x + 8} y={y + 8} width={Math.max(0, w - 16)} height={Math.max(0, h - 16)} rx="4" fill="#f7f5f1" stroke="#9aa5b1" strokeWidth="2" /></>
    case 'KITCHEN': {
      const burners = Math.max(1, Math.floor(w / 50))
      return <>{box({ rx: 4, fill: '#e4e0d8', stroke: MUTED, strokeWidth: 3 })}{Array.from({ length: burners }, (_, i) => <circle key={i} cx={x + (w / burners) * (i + 0.5)} r={Math.min(15, h / 3.4)} fill="#f7f5f1" stroke="#9aa5b1" strokeWidth="2" />)}</>
    }
    case 'TOILET': return <>{box({ rx: 4, fill: '#e4e0d8', stroke: MUTED, strokeWidth: 3 })}<ellipse cy="8" rx="22" ry="29" fill="#fff" stroke="#9aa5b1" strokeWidth="2" /><rect x="-26" y={y + 12} width="52" height="20" rx="4" fill="#fff" stroke="#9aa5b1" strokeWidth="2" /></>
    case 'PLANT': return <>{Array.from({ length: 7 }, (_, i) => <ellipse key={i} rx={w * 0.15} ry={w * 0.3} cy={-w * 0.24} transform={`rotate(${i * 51.4})`} fill="#a9cdb5" stroke="#5c8a6d" strokeWidth="1.5" />)}</>
    case 'ZONE': return box({ rx: 10, fill: fill ?? 'transparent', fillOpacity: 0.16, stroke: MUTED, strokeWidth: 3, strokeDasharray: '16 10' })
    case 'ROOM': return box({ rx: 4, fill: fill ?? '#dfe6ee', fillOpacity: 0.35, stroke: '#566171', strokeWidth: 4 })
    default: return null
  }
}
