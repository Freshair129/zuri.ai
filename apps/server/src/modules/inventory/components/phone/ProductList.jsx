'use client'

// @req FR-299 — below 768px the product list is cards with the on-hand figure
//   large, a search, two filter chips and one floating receipt action.
// @req FR-154, FR-155, FR-203 — the same rows and on-hand as the desktop table;
//   a barcode or partner code is resolved by the same route; an uncounted SKU
//   shows "—", never a zero.
// @spec ADR-125 D4, D5 — presentation only.
// @tested tests/unit/inventory-phone.test.js, tests/e2e/fr299-mobile-inventory.spec.js

import { useState } from 'react'
import Link from 'next/link'
import { MoreHorizontal, Package, Plus, RefreshCw, Search } from 'lucide-react'
import PhoneTabs from '@/components/phone/PhoneTabs'
import { INVENTORY_TABS } from '@/lib/module-tabs'
import { unitLabelTh } from '@/lib/presentation/labels-th'
import { filterProducts } from '@/modules/inventory/ui/stock-phone-view'

const PATH = '/inventory'
const ROW_TABS = ['dashboard', 'locations', 'stocktakes']
const MODE_TEXT = { NONE: 'นับจำนวนรวม', LOT: 'ตาม Lot', SERIAL: 'ตาม Serial' }
const UNCOUNTED_TEXT = { UNTRACKED: 'ไม่นับสต๊อก', SERVICE: 'บริการ' }
const pill = 'inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11.5px] font-bold'
const icon = 'grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl'

function ProductCard({ product }) {
  const counted = product.onHand !== null
  return (
    <li data-testid="product-card">
      <Link href={`/inventory/products/${product.productId}`} className="block rounded-2xl border border-[var(--border)] bg-white p-3">
        <div className="flex items-start gap-2">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-bold">{product.name || product.code}</span>
            <span className="block truncate text-[12px] text-muted">{product.code} · {UNCOUNTED_TEXT[product.stockPolicy] || MODE_TEXT[product.trackingMode] || product.trackingMode}</span>
          </span>
          <span className="shrink-0 text-right">
            <span className={`text-[18px] font-extrabold tabular-nums ${product.belowSafetyStock ? 'text-[var(--status-danger)]' : ''} ${counted ? '' : 'text-muted'}`}>{counted ? product.onHand : '—'}</span>
            {counted
              ? <span className="text-[12px] text-muted"> {unitLabelTh(product.unit)}</span>
              : <span className="block text-[12px] text-muted">ไม่นับสต๊อก</span>}
          </span>
        </div>
        {(product.belowSafetyStock || product.status === 'PHASE_OUT') && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {product.belowSafetyStock && <span className={`${pill} bg-[var(--status-danger-bg)] text-[var(--status-danger)]`}>ต่ำกว่าขั้นต่ำ ({product.safetyStock})</span>}
            {product.status === 'PHASE_OUT' && <span className={`${pill} bg-[var(--warning-bg)] text-[var(--text)]`}>เลิกขาย</span>}
          </div>
        )}
      </Link>
    </li>
  )
}

export default function ProductList({ summary, hasBusiness, busy, notices, canReceive, lookup, lookupResult, onLookupChange, onLookup, onReload, onMore, onReceive, onCreate }) {
  const [chip, setChip] = useState('all')
  const products = summary?.products ?? []
  const empty = Boolean(summary) && products.length === 0
  const rows = filterProducts(products, { query: lookup, chip })
  const chips = summary ? [
    ['all', `ทั้งหมด ${summary.counts.products}`],
    ['low', `ต่ำกว่าขั้นต่ำ ${summary.counts.belowSafetyStock}`],
  ] : []

  return (
    <div className={summary && !empty ? 'pb-20' : ''}>
      <div className="flex items-center gap-1">
        <h1 className="min-w-0 flex-1 text-[20px] font-extrabold">สินค้าคงคลัง</h1>
        {hasBusiness && (
          <>
            <button type="button" className={icon} aria-label="โหลดใหม่" disabled={busy} onClick={onReload}><RefreshCw size={18} aria-hidden /></button>
            <button type="button" className={icon} aria-label="จ่ายออก ปรับยอด หรือสร้างรายการ" onClick={onMore}><MoreHorizontal size={22} aria-hidden /></button>
          </>
        )}
      </div>
      <PhoneTabs path={PATH} tabs={INVENTORY_TABS} visible={ROW_TABS} />
      {notices}
      {!hasBusiness && <p className="rounded-2xl border border-[var(--border)] bg-white p-4 text-[14px] text-muted">เลือกธุรกิจก่อนเพื่อดูคลังสินค้า</p>}
      {empty && (
        <div className="px-4 pt-10 text-center">
          <span className="mx-auto grid h-[72px] w-[72px] place-items-center rounded-3xl bg-[var(--brand-surface)] text-[var(--brand-dark)]"><Package size={34} aria-hidden /></span>
          <p className="mt-4 text-[18px] font-extrabold">ยังไม่มีสินค้า</p>
          <p className="mt-1.5 text-[14px] text-muted">สร้างหมวดหมู่ สินค้าหลัก และ SKU เพื่อเริ่มนับสต๊อกและรับของเข้า</p>
          <button type="button" className="btn btn-primary mt-4 inline-flex h-[48px] items-center gap-2" onClick={onCreate}><Plus size={18} aria-hidden /> สร้างสินค้าแรก</button>
        </div>
      )}
      {summary && !empty && (
        <>
          <form role="search" className="flex gap-2" onSubmit={(event) => { event.preventDefault(); onLookup() }}>
            <input type="search" enterKeyHint="search" aria-label="ค้นหาสินค้า" placeholder="ชื่อ รหัส หรือบาร์โค้ด" value={lookup} onChange={(event) => onLookupChange(event.target.value)} className="h-[48px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-white px-3 text-[16px]" />
            <button type="submit" className="btn grid h-[48px] w-[48px] shrink-0 place-items-center !p-0" aria-label="ค้นหาด้วยรหัสหรือบาร์โค้ด" disabled={busy || !lookup.trim()}><Search size={20} aria-hidden /></button>
          </form>
          <div role="group" aria-label="ตัวกรอง" className="mt-1 flex gap-2">
            {chips.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={chip === key} onClick={() => setChip(key)} className="flex h-[44px] items-center">
                <span className={`flex h-[36px] items-center rounded-full border px-3 text-[13px] font-bold ${chip === key ? 'border-[var(--brand)] bg-[var(--brand-surface)] text-[var(--text)]' : 'border-[var(--border)] bg-white text-muted'}`}>{label}</span>
              </button>
            ))}
          </div>
          {lookupResult && <p role="status" className="mt-1 text-[13px] text-muted">{lookupResult}</p>}
          <ul aria-label="รายการสินค้า" className="mt-1.5 grid gap-2.5">
            {rows.map((product) => <ProductCard key={product.productId} product={product} />)}
          </ul>
          {rows.length === 0 && <p className="mt-6 text-center text-[14px] text-muted">{lookup.trim() ? 'ไม่พบชื่อหรือรหัสนี้ กดปุ่มค้นหาเพื่อตรวจบาร์โค้ดและรหัสคู่ค้า' : 'ไม่มีสินค้าในตัวกรองนี้'}</p>}
          {canReceive && (
            <button type="button" onClick={onReceive} className="btn btn-primary fixed bottom-[calc(78px+env(safe-area-inset-bottom))] right-3.5 z-30 flex h-[52px] items-center gap-2 !rounded-full px-5 font-extrabold shadow-lg">
              <Plus size={20} aria-hidden /> รับเข้า
            </button>
          )}
        </>
      )}
    </div>
  )
}
