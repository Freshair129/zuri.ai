'use client'

// @req FR-307 — the place-first view of stock: locations on the left (a list on
//   a phone), what the selected one holds, a move and a count from there.
// @req FR-174 — the existing location, stock and located-stock reads; nothing is
//   stored or totalled by a second path.
// @spec ADR-129 D2, D3; ADR-125 D4, D6; BR-026
// @tested tests/unit/warehouse-console.test.js, tests/e2e/fr307-warehouse-console.spec.js

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ChevronLeft, RefreshCw } from 'lucide-react'
import { Card, PageHeader } from '@/components/ui'
import { useBackLayers } from '@/lib/use-back-layers'
import { useIsPhone } from '@/lib/use-is-phone'
import { buildWarehouseView, matchPlaces } from '@/modules/inventory/ui/warehouse-view'
import MoveSheet from './MoveSheet'

const UNLOCATED = 'UNLOCATED'
const number = (value) => value.toLocaleString('th-TH')

async function read(url) {
  const response = await fetch(url)
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(result.error || 'Request failed'), { status: response.status })
  return result
}

function PlaceButton({ selected, warn, title, meta, onHand, skuCount, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left ${warn ? 'border-amber-300 bg-amber-50' : 'border-[var(--border)] bg-white'} ${selected ? 'md:border-[var(--brand)] md:ring-1 md:ring-[var(--brand)]' : ''}`}
    >
      <span className="min-w-0">
        <span className="block break-words text-sm font-bold">{title}</span>
        <span className="block text-xs text-muted">{meta}</span>
      </span>
      <span className="shrink-0 text-right text-lg font-bold">{number(onHand)}<span className="block text-[11px] font-normal text-muted">{skuCount} SKU</span></span>
    </button>
  )
}

export default function WarehouseConsole({ businessId }) {
  const isPhone = useIsPhone()
  const [view, setView] = useState(null)
  const [locations, setLocations] = useState([])
  const [failure, setFailure] = useState(null)
  const [message, setMessage] = useState('')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [move, setMove] = useState(null) // { productId } while the move sheet is open
  const latest = useRef(0)
  const moving = useRef(false) // a transfer is in flight
  const [, setRefusedBack] = useState(0)

  const refresh = useCallback(async () => {
    const token = ++latest.current
    const q = `businessId=${encodeURIComponent(businessId)}`
    try {
      const [rows, stock, located] = await Promise.all([
        read(`/api/inventory/locations?${q}&includeArchived=true`),
        read(`/api/inventory/stock?${q}`),
        read(`/api/inventory/location-stock?${q}`),
      ])
      if (token !== latest.current) return
      setLocations(rows)
      setView(buildWarehouseView({ locations: rows, products: stock.products, located: located.products }))
      setFailure(null)
    } catch (error) {
      if (token !== latest.current) return
      setView(null)
      setFailure(error)
    }
  }, [businessId])

  useEffect(() => { refresh() }, [refresh])

  const places = view?.places ?? []
  // A desktop always has a place open; a phone starts on the list.
  const openId = selectedId || (isPhone ? '' : places[0]?.id ?? '')
  const place = openId === UNLOCATED
    ? view && { id: UNLOCATED, code: '', name: 'ยังไม่ระบุจุด', ...view.unlocated }
    : places.find((row) => row.id === openId) ?? null
  const targets = locations.filter((row) => row.status !== 'ARCHIVED' && row.id !== openId)
  const movable = Boolean(place) && place.id !== UNLOCATED && place.status !== 'ARCHIVED'
    && targets.length > 0 && place.items.some((item) => item.onHand > 0)

  const open = (id) => { setMessage(''); setMove(null); setSelectedId(id) }
  // While a transfer is in flight Back closes nothing. The render it forces lets
  // the hook put the history entry back, so the next Back is absorbed too.
  const back = (close) => () => (moving.current ? setRefusedBack((n) => n + 1) : close())
  useBackLayers([
    ...(isPhone && selectedId ? [back(() => setSelectedId(''))] : []),
    ...(isPhone && move ? [back(() => { setMove(null); refresh() })] : []),
  ])

  const header = (
    <PageHeader
      title="คลังสินค้า"
      subtitle={view ? `${places.length} จุด · ${number(view.locatedOnHand)} ชิ้นระบุจุดแล้ว` : 'ดูว่าของอยู่จุดไหน ย้าย และตรวจนับ'}
      actions={<button type="button" className="btn inline-flex items-center gap-2" onClick={refresh}><RefreshCw size={15} /> โหลดใหม่</button>}
    />
  )

  if (failure) {
    return <div className="space-y-4">{header}<Card className="p-4">
      <p role="alert" className="text-sm text-red-700">{failure.status === 404 || failure.status === 403
        ? 'ต้องมีสิทธิ์ "สินค้าคงคลัง" ของ Business นี้ด้วย จึงจะดูข้อมูลในคลังได้ ให้เจ้าของร้านเพิ่มสิทธิ์'
        : 'อ่านข้อมูลคลังไม่สำเร็จ กดโหลดใหม่เพื่อลองอีกครั้ง'}</p>
    </Card></div>
  }
  if (!view) return <div className="space-y-4">{header}<Card className="p-4 text-sm text-muted">กำลังโหลด…</Card></div>

  const shown = matchPlaces(places, query)
  return (
    <div className="space-y-4">
      {header}
      {message && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{message}</p>}
      {!places.length && <Card className="p-4 text-sm">ยังไม่มีจุดจัดเก็บ <Link className="underline" href="/inventory/locations">สร้างจุดจัดเก็บ</Link></Card>}
      <div className="grid gap-4 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)] md:items-start">
        <div className={`space-y-2 ${place ? 'hidden md:block' : ''}`}>
          <input aria-label="ค้นหาจุดหรือสินค้า" placeholder="ค้นหาจุด หรือสินค้า" className="h-12 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-[16px]" value={query} onChange={(event) => setQuery(event.target.value)} />
          {shown.map((row) => (
            <PlaceButton key={row.id} selected={row.id === openId} title={row.name} onHand={row.onHand} skuCount={row.skuCount}
              meta={`${row.code}${row.isVirtual ? ' · เสมือน' : ''}${row.status === 'ARCHIVED' ? ' · เลิกใช้แล้ว' : ''}`} onClick={() => open(row.id)} />
          ))}
          {query && !shown.length && <p className="text-sm text-muted">ไม่พบจุดหรือสินค้าที่ค้นหา</p>}
          {view.unlocated.skuCount > 0 && (
            <PlaceButton warn selected={openId === UNLOCATED} title="ยังไม่ระบุจุด" meta="ของที่บันทึกโดยไม่เลือกจุด" onHand={view.unlocated.onHand} skuCount={view.unlocated.skuCount} onClick={() => open(UNLOCATED)} />
          )}
          <Link href="/inventory/locations" className="block py-2 text-sm underline">จัดการรายชื่อจุดจัดเก็บ</Link>
        </div>
        {place && (
          <Card className="p-4">
            <section aria-label={`ของในจุด ${place.name}`}>
              <button type="button" onClick={() => open('')} className="mb-1 flex min-h-[44px] items-center gap-1 text-sm text-[var(--brand)] md:hidden"><ChevronLeft size={18} aria-hidden /> คลังสินค้า</button>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="break-words text-lg font-bold">{place.name}</h2>
                  <p className="text-xs text-muted">{place.code ? `${place.code} · ` : ''}{number(place.onHand)} ชิ้น · {place.skuCount} SKU</p>
                </div>
                {place.id !== UNLOCATED && (
                  <div className="flex w-full gap-2 md:w-auto">
                    <button type="button" className="btn btn-primary h-12 flex-1 md:flex-none md:px-6" disabled={!movable} onClick={() => { setMessage(''); setMove({ productId: '' }) }}>ย้ายของ</button>
                    {place.status !== 'ARCHIVED' && <Link className="btn flex h-12 flex-1 items-center justify-center md:flex-none md:px-6" href={`/inventory/stocktakes?locationId=${encodeURIComponent(place.id)}`}>ตรวจนับจุดนี้</Link>}
                  </div>
                )}
              </div>
              {place.id === UNLOCATED && <p className="mt-2 text-sm text-muted">ของกลุ่มนี้ไม่ได้ระบุว่าอยู่จุดไหน จึงย้ายจากตรงนี้ไม่ได้ ใช้การตรวจนับเพื่อปรับให้ตรงจุด</p>}
              {!place.items.length && <p className="mt-3 text-sm text-muted">ไม่มีของในจุดนี้</p>}
              <ul className="mt-3 divide-y divide-[var(--border)]">
                {place.items.map((item) => (
                  <li key={item.productId} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <Link href={`/inventory/products/${item.productId}`} className="block break-words text-sm font-bold">{item.name ?? item.code}</Link>
                      <p className="text-xs text-muted">{item.code}</p>
                    </div>
                    <p className="text-right text-base font-bold">{number(item.onHand)}<span className="block text-[11px] font-normal text-muted">{item.unit}</span></p>
                    {movable && item.onHand > 0 && <button type="button" className="btn hidden md:block" aria-label={`ย้าย ${item.code}`} onClick={() => { setMessage(''); setMove({ productId: item.productId }) }}>ย้าย</button>}
                  </li>
                ))}
              </ul>
            </section>
          </Card>
        )}
      </div>
      {move && movable && (
        <MoveSheet businessId={businessId} place={place} targets={targets} initialProductId={move.productId} placement={isPhone ? 'bottom' : 'center'} lock={moving}
          onClose={() => { setMove(null); refresh() }}
          onMoved={(text) => { setMove(null); setMessage(text); refresh() }} />
      )}
    </div>
  )
}
