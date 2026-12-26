'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, RefreshCw, ShoppingCart, Trash2 } from 'lucide-react'
import { Card, DataTable, EmptyState, Field, ModuleTabs, PageHeader, SectionTitle } from '@/components/ui'
import { COMMERCE_TABS } from '@/lib/module-tabs'
import { useScope } from '@/context/ScopeContext'
import PaymentQR from './PaymentQR'
import PosPhone from './phone/PosPhone'
import UnsureSale from './UnsureSale'
import PosTablet from './tablet/PosTablet'
import { useIsPhone, useIsTablet } from '@/lib/use-is-phone'
import { useBackLayers } from '@/lib/use-back-layers'
import { mayHaveSaved } from '@/lib/commerce-new-order'
import { usePosLock } from '@/modules/identity/ui/PosLock'
import { POS_ARMED_EVENT, readStoredCart, writeStoredCart } from '@/lib/pos-lock-client'
import { changeSatang, checkoutBlocked, checkoutPayload, lineTotal, totalOf, validUnitPrice } from '@/lib/pos-checkout'

// @req FR-183 — the POS console selects configured Branch/WarehouseLocation
// records, lets the cashier enter each unit price, and submits one atomic
// checkout. Cash is verified at checkout (ADR-126); other methods remain PENDING
// until the existing Commerce verifier acts.
// No terminal registry, price catalogue, fabricated recipient, or tax claim is
// created by this surface.
// @req FR-299 — below 768px the same state and checkout present as four steps
//   (phone/PosPhone.jsx); the desktop tree is the one that was here. Back closes
//   one step first.
// @req FR-300 — 768px to 1279px presents the same state and checkout as product
//   tiles beside a fixed cart panel (tablet/PosTablet.jsx).
// @req FR-301 — the cart is mirrored per Business so it survives a lock or a
//   reload; a sale names the person on screen and is never resent by itself.
// @spec ADR-065; BR-001; BR-002; SEC-001; ADR-125 D7, D8; ADR-127
// @tested tests/integration/fr183-pos.test.js, tests/e2e/fr186-billing-pos.spec.js,
//   tests/e2e/fr299-mobile-pos.spec.js, tests/e2e/fr300-tablet-pos.spec.js

const fieldClass = 'w-full rounded-lg border border-[var(--border)] bg-white p-2 text-sm'
const PAYMENT_LABEL = { TRANSFER: 'โอนเงิน', CASH: 'เงินสด', QR: 'QR', CARD: 'บัตร', OTHER: 'อื่น ๆ' }
const SALE_REFUSAL = {
  SESSION_LOCKED: 'จอล็อกอยู่ — บิลยังไม่ได้บันทึก ปลดล็อกแล้วกดบันทึกอีกครั้ง',
  POS_ACTOR_MISMATCH: 'ผู้ใช้เครื่องเปลี่ยนแล้ว — บิลยังไม่ได้บันทึก ตรวจชื่อแล้วกดบันทึกอีกครั้ง',
  INVENTORY_LOCATION_INSUFFICIENT_STOCK: 'คลังที่เลือกและของที่ไม่ระบุจุดรวมกันมีไม่พอ ตรวจยอดหรือโอนของเข้าคลังนี้ก่อน',
}
const money = (value) => new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0)
async function api(url, method = 'GET', body) {
  const response = await fetch(url, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(result.issues?.join(' · ') || result.error || 'Request failed'), { status: response.status })
  return result
}

function Input({ label, ...props }) {
  return <Field label={label}><input className={fieldClass} aria-label={label} {...props} /></Field>
}

function Select({ label, options, ...props }) {
  return <Field label={label}><select className={fieldClass} aria-label={label} {...props}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></Field>
}

export default function PosWorkspace({ businessId: businessIdProp }) {
  const scope = useScope()
  const business = scope.shell.activeBusiness
  const businessId = businessIdProp ?? business?.id
  const activeBusinessRef = useRef(businessId)
  const requestGeneration = useRef(0)
  const [catalogue, setCatalogue] = useState(null)
  const [branchId, setBranchId] = useState('')
  const [warehouseLocationId, setWarehouseLocationId] = useState('')
  const [terminalLabel, setTerminalLabel] = useState('')
  const [lines, setLines] = useState([])
  const [paymentMethod, setPaymentMethod] = useState('CASH')
  const [receivedAmount, setReceivedAmount] = useState('')
  const [bankReference, setBankReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  // Why the last sale was refused; a failed load is `loadError`, never this.
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  // A second tap can land before the button repaints as disabled.
  const sending = useRef(false)
  // Phone presentation only: which step is open, and what needs checking first.
  const isPhone = useIsPhone()
  const isTablet = useIsTablet()
  const [step, setStep] = useState('products')
  const [contextOpen, setContextOpen] = useState(false)
  // A checkout whose answer never arrived may have been saved: it takes no
  // idempotency key, so ask before sending it again.
  const [unsure, setUnsure] = useState(false)
  const [loadError, setLoadError] = useState(null)
  // Only to re-render after a Back press that was ignored, so its layer returns.
  const [, setHeldBack] = useState(0)
  // @req FR-301 — the person the counter shows, and whose cart was restored.
  const counter = usePosLock()
  const cashierName = counter?.user?.displayName ?? ''
  const [restoredFor, setRestoredFor] = useState(null)
  const cartBy = useRef('')

  useEffect(() => {
    if (!businessId) return
    const cart = readStoredCart(businessId)
    setLines(cart?.lines ?? [])
    setPaymentMethod(cart?.paymentMethod ?? 'CASH')
    setReceivedAmount(cart?.receivedAmount ?? '')
    setBankReference(cart?.bankReference ?? '')
    setNote(cart?.note ?? '')
    setTerminalLabel(cart?.terminalLabel ?? '')
    if (cart?.branchId) setBranchId(cart.branchId)
    if (cart?.warehouseLocationId) setWarehouseLocationId(cart.warehouseLocationId)
    // A sale still on its way when the page went away may have been saved.
    setUnsure(Boolean(cart?.unsure || cart?.sending))
    cartBy.current = cart?.by ?? ''
    setRestoredFor(businessId)
  }, [businessId])

  const snapshot = () => ({ lines, paymentMethod, receivedAmount, bankReference, note, terminalLabel, branchId, warehouseLocationId, unsure, by: cartBy.current })
  useEffect(() => {
    // Never write before this Business's cart has been read back.
    if (!businessId || restoredFor !== businessId) return
    writeStoredCart(businessId, { ...snapshot(), sending: sending.current })
  }, [businessId, restoredFor, lines, paymentMethod, receivedAmount, bankReference, note, terminalLabel, branchId, warehouseLocationId, unsure, busy])

  useEffect(() => {
    activeBusinessRef.current = businessId
    requestGeneration.current += 1
    return () => { requestGeneration.current += 1 }
  }, [businessId])

  const refresh = useCallback(async () => {
    if (!businessId) { setCatalogue(null); return }
    const generation = ++requestGeneration.current
    const data = await api(`/api/commerce/pos/catalogue?businessId=${encodeURIComponent(businessId)}`)
    if (generation !== requestGeneration.current || activeBusinessRef.current !== businessId) return
    setCatalogue(data)
    setLoadError(null)
    // @req FR-301 — the server may have just armed this counter.
    window.dispatchEvent(new Event(POS_ARMED_EVENT))
    setBranchId((current) => current || data.branches?.[0]?.id || '')
    setWarehouseLocationId((current) => current || data.warehouseLocations?.[0]?.id || '')
  }, [businessId])

  const loadFailed = useCallback((err) => {
    if (activeBusinessRef.current !== businessId) return
    setLoadError(err)
  }, [businessId])
  useEffect(() => { refresh().catch(loadFailed) }, [refresh, loadFailed])

  const total = useMemo(() => totalOf(lines), [lines])
  const change = paymentMethod === 'CASH' ? Math.max(0, changeSatang(lines, receivedAmount)) / 100 : 0
  // While a sale is saving the cart is what was sent: success empties it, so
  // anything added meanwhile would be lost without being charged.
  // The cart is named for whoever last changed it (FR-301).
  const claimCart = () => { if (cashierName) cartBy.current = cashierName }
  const editLines = (next) => { if (!sending.current) { claimCart(); setLines(next) } }
  const setLine = (index, name, value) => editLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, [name]: value } : line))

  function addProduct(item) {
    if (sending.current) return
    nextSale(); claimCart()
    setLines((current) => {
      const existing = current.findIndex((line) => line.productId === item.productId)
      if (existing >= 0) return current.map((line, index) => index === existing ? { ...line, qty: String(Number(line.qty || 0) + 1) } : line)
      return [...current, { productId: item.productId, description: '', qty: '1', unitPrice: '', discount: '' }]
    })
  }

  async function checkout() {
    if (!businessId || busy || unsure || sending.current || lines.length === 0) return
    const generation = ++requestGeneration.current
    const requestedBusinessId = businessId
    const stillCurrent = () => generation === requestGeneration.current && activeBusinessRef.current === requestedBusinessId
    let unanswered = false
    // Released once: a next sale may start while this one's stock reload runs.
    let holding = true
    const release = () => { if (holding) { holding = false; sending.current = false } }
    sending.current = true
    setBusy(true); setError(''); setLoadError(null); setResult(null)
    try {
      if (lines.some((line) => !validUnitPrice(line.unitPrice))) throw new Error('กรุณาระบุราคาต่อหน่วยให้ครบทุกรายการ')
      if (total <= 0) throw new Error('กรุณาระบุราคาต่อหน่วยที่มากกว่าศูนย์')
      const payload = {
        ...checkoutPayload({ businessId, branchId, warehouseLocationId, terminalLabel, lines, paymentMethod, receivedAmount, bankReference, note }),
        ...(counter?.user ? { actingPersonId: counter.user.personId } : {}),
      }
      writeStoredCart(businessId, { ...snapshot(), sending: true })
      unanswered = true
      const response = await api('/api/commerce/pos/checkout', 'POST', payload)
      // An answer that cannot be read is no answer: the sale may exist.
      if (!response.paymentStatus) throw new Error('Request failed')
      unanswered = false
      if (!stillCurrent()) return
      setResult(response); setLines([]); setReceivedAmount(''); setBankReference(''); setNote(''); setStep('products'); setUnsure(false)
      setBusy(false)
      // The sale stands; a stock reload that fails now is a load failure.
      release()
      // @req FR-301 — locked after the sale: show the change before covering it,
      // and ask nothing more of a locked Session.
      if (response.lockedAfterSale) counter?.holdForResult()
      else await refresh().catch(loadFailed)
    } catch (err) {
      if (!stillCurrent()) return
      if (unanswered && mayHaveSaved(err)) setUnsure(true)
      setError(SALE_REFUSAL[err.message] ?? err.message)
      if (err.status === 409) window.dispatchEvent(new Event(POS_ARMED_EVENT))
    } finally {
      release()
      if (stillCurrent()) setBusy(false)
    }
  }

  // A reload supersedes the request in flight, so it waits for a saving sale.
  const reload = () => {
    if (sending.current) return
    setError(''); setLoadError(null); refresh().catch(loadFailed)
  }
  const goTo = (next) => {
    if (sending.current) { setHeldBack((count) => count + 1); return }
    setError(''); setStep(next)
  }
  const nextSale = () => { setError(''); setResult(null); counter?.releaseHold() }
  useBackLayers(!isPhone ? [] : result ? [nextSale] : [
    ...(step !== 'products' ? [() => goTo('products')] : []),
    ...(step === 'pay' ? [() => goTo('cart')] : []),
    ...(contextOpen ? [() => setContextOpen(false)] : []),
  ])
  const removeLine = (index) => {
    if (sending.current) return
    claimCart()
    setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))
    if (lines.length === 1) goTo('products')
  }
  const resendAllowed = () => { setError(''); setUnsure(false) }
  // The cashier found the sale in the order list: this cart is done.
  const saleWasSaved = () => {
    setLines([]); setReceivedAmount(''); setBankReference(''); setNote('')
    setUnsure(false); setStep('products'); reload()
  }

  // The keypad can leave a trailing point, which a number input shows as empty.
  useEffect(() => {
    if (!isTablet) setReceivedAmount((value) => value.replace(/\.$/, ''))
  }, [isTablet])

  const items = catalogue?.items || []
  if (isPhone || isTablet) {
    const Presentation = isPhone ? PosPhone : PosTablet
    return <Presentation
      business={business}
      catalogue={catalogue}
      loadError={loadError}
      onReload={reload}
      step={step}
      onStep={goTo}
      contextOpen={contextOpen}
      setContextOpen={setContextOpen}
      result={result}
      onNext={nextSale}
      sale={{
        branchId, setBranchId, warehouseLocationId, setWarehouseLocationId, terminalLabel, setTerminalLabel,
        lines, setLine, removeLine, addProduct, paymentMethod, setPaymentMethod, receivedAmount, setReceivedAmount,
        bankReference, setBankReference, note, setNote, busy, error, unsure, checkout,
        onSaleSaved: saleWasSaved, onSureNotSaved: resendAllowed,
      }}
    />
  }
  return <div>
    <ModuleTabs tabs={COMMERCE_TABS} />
    <PageHeader eyebrow="Commerce · Point of sale" title="POS checkout" subtitle={`ราคาต่อหน่วยระบุโดยแคชเชียร์ · เงินสดยืนยันทันที ช่องทางอื่นรอตรวจสอบ${business ? ` · ${business.name}` : ''}`} actions={<button type="button" className="btn" onClick={reload} disabled={busy}><RefreshCw size={15} /> โหลดสต๊อก</button>} />
    {!business && <Card><p className="text-sm text-muted">เลือก Business ก่อนเพื่อเปิด POS</p></Card>}
    {(error || loadError) && <p role="alert" className="mb-3 text-sm text-red-700">{error || loadError.message}</p>}
    {unsure && <Card className="mb-4"><UnsureSale onSaved={saleWasSaved} onNotSaved={resendAllowed} /></Card>}
    {result && <Card className="mb-4" role="status"><SectionTitle caption={result.paymentStatus === 'VERIFIED' ? 'รับเงินสดแล้ว นับเป็นยอดขายทันที' : 'การรับชำระจะตรวจสอบต่อในรายการ Commerce'}>บันทึกการขายแล้ว</SectionTitle><div className="grid gap-1 text-sm md:grid-cols-3"><p>ออเดอร์ <strong className="font-mono">{result.orderCode}</strong></p><p>การชำระ <strong>{result.paymentCode} · {result.paymentStatus === 'VERIFIED' ? 'ยืนยันแล้ว' : 'รอตรวจสอบ'}</strong></p><p>รวม <strong>{money(result.totalAmount)} บาท</strong>{result.paymentMethod === 'CASH' ? ` · เงินทอน ${money(result.changeAmount)} บาท` : ''}</p></div>{result.promptPay?.payload && <PaymentQR payload={result.promptPay.payload} amount={(result.promptPay.amountSatang ?? 0) / 100} />}{result.lockedAfterSale && <button type="button" className="btn btn-primary mt-3" onClick={nextSale}>ขายบิลต่อไป</button>}</Card>}

    {business && <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
      <div className="grid gap-4">
        <Card>
          <SectionTitle caption="เลือกเฉพาะ Branch และ WarehouseLocation ที่ active ของ Business นี้">Checkout context</SectionTitle>
          <div className="grid gap-3 md:grid-cols-3"><Select label="สาขา" value={branchId} onChange={(e) => setBranchId(e.target.value)} options={[['', '— เลือกสาขา —'], ...(catalogue?.branches || []).map((branch) => [branch.id, `${branch.code} · ${branch.name}`])]} /><Select label="WarehouseLocation" value={warehouseLocationId} onChange={(e) => setWarehouseLocationId(e.target.value)} options={[['', '— เลือกคลัง —'], ...(catalogue?.warehouseLocations || []).map((location) => [location.id, `${location.code} · ${location.name}`])]} /><Input label="ป้าย terminal (ถ้ามี)" value={terminalLabel} onChange={(e) => setTerminalLabel(e.target.value)} placeholder="ระบุเพื่ออ้างอิงเท่านั้น" /></div>
        </Card>
        <Card>
          <SectionTitle caption="ไม่มีราคาใน catalogue — กรอก manual unitPrice ก่อน Checkout">สินค้า</SectionTitle>
          {items.length === 0 ? <EmptyState title="ยังไม่มีสินค้า active" hint="เพิ่ม Product ใน Inventory ก่อนใช้ POS" /> : <DataTable columns={[{ key: 'code', label: 'SKU' }, { key: 'name', label: 'สินค้า' }, { key: 'stock', label: 'คงเหลือ', render: (item) => item.stockPolicy === 'TRACKED' ? item.onHand : 'ไม่ติดตาม' }, { key: 'action', label: '', render: (item) => <button type="button" className="btn px-2 py-1 text-xs" onClick={() => addProduct(item)} disabled={busy || item.stockPolicy === 'TRACKED' && item.onHand <= 0}><Plus size={14} /> เพิ่ม</button> }]} rows={items} rowKey={(item) => item.productId} />}
        </Card>
      </div>
      <Card>
          <SectionTitle caption="การขาย การชำระ และการตัดสต๊อกจะบันทึกร่วมกันในครั้งเดียว">ตะกร้า <span className="font-normal text-muted">({lines.length} รายการ)</span></SectionTitle>
        <fieldset disabled={busy} className="contents">
        {lines.length === 0 ? <EmptyState title="ตะกร้าว่าง" hint="เลือกสินค้าแล้วกรอกราคาเอง" /> : <div className="grid gap-3">{lines.map((line, index) => <div key={`${line.productId || 'manual'}-${index}`} className="rounded-lg border border-[var(--border)] p-3"><div className="mb-2 flex items-center justify-between text-xs font-semibold"><span>{items.find((item) => item.productId === line.productId)?.code || 'รายการกำหนดเอง'}</span><button type="button" className="text-red-700" aria-label={`ลบรายการ ${index + 1}`} onClick={() => removeLine(index)}><Trash2 size={14} /></button></div><div className="grid gap-2 md:grid-cols-2"><Input label={`รายละเอียด ${index + 1}`} value={line.description} onChange={(e) => setLine(index, 'description', e.target.value)} placeholder={items.find((item) => item.productId === line.productId)?.name || 'ไม่ต้องกรอกเมื่อเลือกสินค้า'} /><Input label={`จำนวน ${index + 1}`} type="number" min="1" step="1" value={line.qty} onChange={(e) => setLine(index, 'qty', e.target.value)} /><Input label={`ราคา/หน่วย ${index + 1}`} type="number" min="0" step="0.01" value={line.unitPrice} onChange={(e) => setLine(index, 'unitPrice', e.target.value)} required /><Input label={`ส่วนลด ${index + 1}`} type="number" min="0" step="0.01" value={line.discount} onChange={(e) => setLine(index, 'discount', e.target.value)} /></div><p className="mt-2 text-right text-xs font-semibold">รวมรายการ {money(lineTotal(line))} บาท</p></div>)}</div>}
        <div className="mt-4 border-t border-[var(--border)] pt-3"><p className="flex justify-between text-base font-bold">ยอดรวม <span>{money(total)} บาท</span></p><div className="mt-3 grid gap-3"><Select label="ช่องทางชำระ" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} options={Object.entries(PAYMENT_LABEL).map(([value, label]) => [value, label])} />{paymentMethod === 'CASH' && <Input label="รับเงินสด" type="number" min="0" step="0.01" value={receivedAmount} onChange={(e) => setReceivedAmount(e.target.value)} placeholder={`อย่างน้อย ${money(total)}`} />}{paymentMethod !== 'CASH' && <p className="rounded-lg bg-[var(--brand-surface)] p-2 text-xs text-muted">ระบบจะบันทึกยอดชำระเท่ากับยอดออเดอร์และรอตรวจสอบตามขั้นตอนการเงิน{paymentMethod === 'QR' ? ' · ผู้รับ QR ต้องตั้งค่าและยืนยันใน Billing' : ''}</p>}<Input label="อ้างอิงธนาคาร (ถ้ามี)" value={bankReference} onChange={(e) => setBankReference(e.target.value)} /><Input label="หมายเหตุ (ถ้ามี)" value={note} onChange={(e) => setNote(e.target.value)} /></div><p className="mt-2 text-right text-xs text-muted">เงินทอนโดยประมาณ {money(change)} บาท</p><button type="button" className="btn btn-primary mt-3 w-full justify-center" onClick={checkout} disabled={unsure || checkoutBlocked({ busy, lines, branchId, warehouseLocationId, paymentMethod, receivedAmount })}><ShoppingCart size={15} /> {busy ? 'กำลังบันทึก…' : 'Checkout · บันทึกการขาย'}</button></div>
        </fieldset>
      </Card>
    </div>}
  </div>
}
