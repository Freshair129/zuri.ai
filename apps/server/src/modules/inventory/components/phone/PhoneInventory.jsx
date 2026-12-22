'use client'

// @req FR-299 — the phone tree of the Inventory dashboard: the product cards, a
//   menu sheet for issue, adjustment and the catalogue forms, and the movement
//   screen. Every overlay is component state (no URL) and Back closes one.
// @req FR-154, FR-155 — reads and writes are the page's own; nothing is added.
// @spec ADR-125 D4, D5, D6
// @tested tests/unit/inventory-phone.test.js, tests/e2e/fr299-mobile-inventory.spec.js

import { useEffect, useState } from 'react'
import { ArrowDownFromLine, ChevronRight, FolderPlus, SlidersHorizontal } from 'lucide-react'
import BottomSheet from '@/components/layouts/BottomSheet'
import PhoneScreen from '@/components/phone/PhoneScreen'
import { Feedback, LoadFailure } from '@/components/phone/PhoneNotices'
import { useBackLayers } from '@/lib/use-back-layers'
import { movableProducts, stockFailureDetail } from '@/modules/inventory/ui/stock-phone-view'
import MovementScreen, { emptyDraft } from './MovementScreen'
import ProductList from './ProductList'

const MENU = [
  ['ISSUE', 'จ่ายสินค้าออก', ArrowDownFromLine],
  ['ADJUSTMENT', 'ปรับยอดสต๊อก', SlidersHorizontal],
  ['CREATE', 'สร้างหมวดหมู่ สินค้าหลัก หรือ SKU', FolderPlus],
]

export default function PhoneInventory({ businessId, summary, busy, error, errorStatus, errorTitle, message, createForms, lookup, lookupResult, onLookupChange, onLookup, onReload, onClearFeedback, onRecord }) {
  const [screen, setScreen] = useState(null) // 'movement' | 'create'
  const [menu, setMenu] = useState(false)
  const [picking, setPicking] = useState(false)
  const [draft, setDraft] = useState(emptyDraft)
  const [conversions, setConversions] = useState({ productId: '', list: [] })

  useEffect(() => { setScreen(null); setMenu(false); setPicking(false); setDraft(emptyDraft()) }, [businessId])

  // @req FR-204 — the units the chosen SKU declares, as the desktop form loads them.
  useEffect(() => {
    if (!draft.productId) return undefined
    let live = true
    const done = (list) => { if (live) setConversions({ productId: draft.productId, list }) }
    fetch(`/api/inventory/products/${encodeURIComponent(draft.productId)}/unit-conversions`)
      .then((response) => (response.ok ? response.json() : { conversions: [] }))
      .then((result) => done(result.conversions ?? []))
      .catch(() => done([]))
    return () => { live = false }
  }, [draft.productId])

  const products = summary?.products ?? []
  const movable = movableProducts(products, draft.kind)
  const chosen = movable.some((p) => p.productId === draft.productId)

  const close = () => { onClearFeedback(); setPicking(false); setScreen(null) }
  const closeMenu = () => setMenu(false)
  const closePicker = () => setPicking(false)
  useBackLayers([
    ...(menu ? [closeMenu] : []),
    ...(screen ? [close] : []),
    ...(screen === 'movement' && picking && chosen ? [closePicker] : []),
  ])

  const openMovement = (kind) => {
    onClearFeedback()
    // Typed values survive closing the screen, but never move to another kind.
    setDraft((d) => (d.kind === kind ? d : emptyDraft(kind)))
    setPicking(false)
    setMenu(false)
    setScreen('movement')
  }
  const openCreate = () => { onClearFeedback(); setMenu(false); setScreen('create') }
  const save = async (payload) => {
    const product = movable.find((p) => p.productId === payload.productId)
    if (!(await onRecord(payload, product))) return
    setDraft(emptyDraft(payload.kind))
    setScreen(null)
  }

  const failure = (
    <Feedback error={summary ? error : ''} errorTitle={errorTitle} message={message} onReload={onReload} detail={(text) => stockFailureDetail(text, errorStatus)} />
  )

  return (
    <div>
      <ProductList
        summary={summary}
        hasBusiness={Boolean(businessId)}
        busy={busy}
        canReceive={movableProducts(products, 'RECEIPT').length > 0}
        lookup={lookup}
        lookupResult={lookupResult}
        onLookupChange={onLookupChange}
        onLookup={onLookup}
        notices={screen ? null : <>
          {error && !summary && <LoadFailure status={errorStatus} deniedTitle="คุณยังไม่มีสิทธิ์ดูสินค้าคงคลังของธุรกิจนี้" failedTitle="โหลดสินค้าไม่สำเร็จ" onRetry={onReload} />}
          {failure}
        </>}
        onReload={onReload}
        onMore={() => { onClearFeedback(); setMenu(true) }}
        onReceive={() => openMovement('RECEIPT')}
        onCreate={openCreate}
      />
      {menu && (
        <BottomSheet title="จัดการสต๊อก" onClose={closeMenu}>
          <ul className="grid gap-1">
            {MENU.map(([key, label, Icon]) => (
              <li key={key}>
                <button type="button" onClick={() => (key === 'CREATE' ? openCreate() : openMovement(key))} className="flex min-h-[52px] w-full items-center gap-3 rounded-xl px-1 text-left text-[15px] font-bold">
                  <Icon size={20} aria-hidden className="text-muted" />
                  <span className="min-w-0 flex-1">{label}</span>
                  <ChevronRight size={18} aria-hidden className="text-muted" />
                </button>
              </li>
            ))}
          </ul>
        </BottomSheet>
      )}
      {screen === 'movement' && <MovementScreen
        draft={draft}
        setDraft={setDraft}
        products={movable}
        conversions={conversions.productId === draft.productId ? conversions.list : []}
        busy={busy}
        notices={failure}
        picking={picking}
        onPicking={setPicking}
        onSave={save}
        onClose={close}
      />}
      {screen === 'create' && (
        <PhoneScreen title="สร้างรายการสินค้า" closeLabel="ปิด" onClose={close}>
          <div className="grid gap-3 [&_button]:min-h-[48px] [&_input]:h-[48px] [&_input]:text-[16px] [&_select]:h-[48px] [&_select]:text-[16px]">
            <div className="sticky top-0 z-10 empty:hidden [&>*]:!mb-0">{failure}</div>
            {createForms}
          </div>
        </PhoneScreen>
      )}
    </div>
  )
}
