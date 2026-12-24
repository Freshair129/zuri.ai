'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, RefreshCw, ShoppingCart, Trash2 } from 'lucide-react'
import { Card, DataTable, EmptyState, Field, ModuleTabs, PageHeader, SectionTitle } from '@/components/ui'
import { COMMERCE_TABS } from '@/lib/module-tabs'
import { useScope } from '@/context/ScopeContext'
import PaymentQR from './PaymentQR'
import PosPhone from './phone/PosPhone'
import { useIsPhone } from '@/lib/use-is-phone'
import { useBackLayers } from '@/lib/use-back-layers'
import { mayHaveSaved } from '@/lib/commerce-new-order'
import { checkoutBlocked, checkoutPayload, lineTotal, totalOf, validUnitPrice } from '@/lib/pos-checkout'

// @req FR-183 — the POS console selects configured Branch/WarehouseLocation
// records, lets the cashier enter each unit price, and submits one atomic
// checkout. Cash is verified at checkout (ADR-126); other methods remain PENDING
// until the existing Commerce verifier acts.
// No terminal registry, price catalogue, fabricated recipient, or tax claim is
// created by this surface.
// @req FR-299 — below 768px the same state and checkout present as four steps
//   (phone/PosPhone.jsx); the desktop tree is the one that was here. Back closes
//   one step first.
// @spec ADR-065; BR-001; BR-002; SEC-001; ADR-125 D7
// @tested tests/integration/fr183-pos.test.js, tests/e2e/fr186-billing-pos.spec.js,
//   tests/e2e/fr299-mobile-pos.spec.js

const fieldClass = 'w-full rounded-lg border border-[var(--border)] bg-white p-2 text-sm'
const PAYMENT_LABEL = { TRANSFER: 'โอนเงิน', CASH: 'เงินสด', QR: 'QR', CARD: 'บัตร', OTHER: 'อื่น ๆ' }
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
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  // A second tap can land before the button repaints as disabled.
  const sending = useRef(false)
  // Phone presentation only: which step is open, and what needs checking first.
  const isPhone = useIsPhone()
  const [step, setStep] = useState('products')
  const [contextOpen, setContextOpen] = useState(false)
  // A checkout whose answer never arrived may have been saved: it takes no
  // idempotency key, so ask before sending it again.
  const [unsure, setUnsure] = useState(false)
  const [loadError, setLoadError] = useState(null)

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
    setBranchId((current) => current || data.branches?.[0]?.id || '')
    setWarehouseLocationId((current) => current || data.warehouseLocations?.[0]?.id || '')
  }, [businessId])

  const loadFailed = useCallback((err) => {
    if (activeBusinessRef.current !== businessId) return
    setError(err.message); setLoadError(err)
  }, [businessId])
  useEffect(() => { refresh().catch(loadFailed) }, [refresh, loadFailed])

  const total = useMemo(() => totalOf(lines), [lines])
  const change = paymentMethod === 'CASH' ? Math.max(0, (Number(receivedAmount) || 0) - total) : 0
  const setLine = (index, name, value) => setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, [name]: value } : line))

  function addProduct(item) {
    setResult(null); setError('')
    setLines((current) => {
      const existing = current.findIndex((line) => line.productId === item.productId)
      if (existing >= 0) return current.map((line, index) => index === existing ? { ...line, qty: String(Number(line.qty || 0) + 1) } : line)
      return [...current, { productId: item.productId, description: '', qty: '1', unitPrice: '', discount: '' }]
    })
  }

  async function checkout() {
    if (!businessId || busy || sending.current || lines.length === 0) return
    const generation = ++requestGeneration.current
    const requestedBusinessId = businessId
    const stillCurrent = () => generation === requestGeneration.current && activeBusinessRef.current === requestedBusinessId
    let unanswered = false
    sending.current = true
    setBusy(true); setError(''); setResult(null)
    try {
      if (lines.some((line) => !validUnitPrice(line.unitPrice))) throw new Error('กรุณาระบุราคาต่อหน่วยให้ครบทุกรายการ')
      if (total <= 0) throw new Error('กรุณาระบุราคาต่อหน่วยที่มากกว่าศูนย์')
      const payload = checkoutPayload({ businessId, branchId, warehouseLocationId, terminalLabel, lines, paymentMethod, receivedAmount, bankReference, note })
      unanswered = true
      const response = await api('/api/commerce/pos/checkout', 'POST', payload)
      // An answer that cannot be read is no answer: the sale may exist.
      if (!response.paymentStatus) throw new Error('Request failed')
      unanswered = false
      if (!stillCurrent()) return
      setResult(response); setLines([]); setReceivedAmount(''); setBankReference(''); setNote(''); setStep('products'); setUnsure(false)
      setBusy(false)
      await refresh().catch((err) => { if (activeBusinessRef.current === requestedBusinessId) setError(err.message) })
    } catch (err) {
      if (!stillCurrent()) return
      if (unanswered && mayHaveSaved(err)) setUnsure(true)
      setError(err.message)
    } finally {
      sending.current = false
      if (stillCurrent()) setBusy(false)
    }
  }

  const reload = () => { setError(''); setLoadError(null); refresh().catch(loadFailed) }
  const goTo = (next) => { setError(''); setStep(next) }
  const nextSale = () => { setError(''); setResult(null) }
  useBackLayers(!isPhone ? [] : result ? [nextSale] : [
    ...(step !== 'products' ? [() => goTo('products')] : []),
    ...(step === 'pay' ? [() => goTo('cart')] : []),
    ...(contextOpen ? [() => setContextOpen(false)] : []),
  ])
  const removeLine = (index) => {
    setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))
    if (lines.length === 1) goTo('products')
  }

  const items = catalogue?.items || []
  if (isPhone) {
    return <PosPhone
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
        onSureNotSaved: () => { setError(''); setUnsure(false) },
      }}
    />
  }
  return <div>
    <ModuleTabs tabs={COMMERCE_TABS} />
    <PageHeader eyebrow="Commerce · Point of sale" title="POS checkout" subtitle={`ราคาต่อหน่วยระบุโดยแคชเชียร์ · เงินสดยืนยันทันที ช่องทางอื่นรอตรวจสอบ${business ? ` · ${business.name}` : ''}`} actions={<button type="button" className="btn" onClick={() => refresh().catch(loadFailed)} disabled={busy}><RefreshCw size={15} /> โหลดสต๊อก</button>} />
    {!business && <Card><p className="text-sm text-muted">เลือก Business ก่อนเพื่อเปิด POS</p></Card>}
    {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
    {result && <Card className="mb-4" role="status"><SectionTitle caption={result.paymentStatus === 'VERIFIED' ? 'รับเงินสดแล้ว นับเป็นยอดขายทันที' : 'การรับชำระจะตรวจสอบต่อในรายการ Commerce'}>บันทึกการขายแล้ว</SectionTitle><div className="grid gap-1 text-sm md:grid-cols-3"><p>ออเดอร์ <strong className="font-mono">{result.orderCode}</strong></p><p>การชำระ <strong>{result.paymentCode} · {result.paymentStatus === 'VERIFIED' ? 'ยืนยันแล้ว' : 'รอตรวจสอบ'}</strong></p><p>รวม <strong>{money(result.totalAmount)} บาท</strong>{result.paymentMethod === 'CASH' ? ` · เงินทอน ${money(result.changeAmount)} บาท` : ''}</p></div>{result.promptPay?.payload && <PaymentQR payload={result.promptPay.payload} amount={(result.promptPay.amountSatang ?? 0) / 100} />}</Card>}

    {business && <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
      <div className="grid gap-4">
        <Card>
          <SectionTitle caption="เลือกเฉพาะ Branch และ WarehouseLocation ที่ active ของ Business นี้">Checkout context</SectionTitle>
          <div className="grid gap-3 md:grid-cols-3"><Select label="สาขา" value={branchId} onChange={(e) => setBranchId(e.target.value)} options={[['', '— เลือกสาขา —'], ...(catalogue?.branches || []).map((branch) => [branch.id, `${branch.code} · ${branch.name}`])]} /><Select label="WarehouseLocation" value={warehouseLocationId} onChange={(e) => setWarehouseLocationId(e.target.value)} options={[['', '— เลือกคลัง —'], ...(catalogue?.warehouseLocations || []).map((location) => [location.id, `${location.code} · ${location.name}`])]} /><Input label="ป้าย terminal (ถ้ามี)" value={terminalLabel} onChange={(e) => setTerminalLabel(e.target.value)} placeholder="ระบุเพื่ออ้างอิงเท่านั้น" /></div>
        </Card>
        <Card>
          <SectionTitle caption="ไม่มีราคาใน catalogue — กรอก manual unitPrice ก่อน Checkout">สินค้า</SectionTitle>
          {items.length === 0 ? <EmptyState title="ยังไม่มีสินค้า active" hint="เพิ่ม Product ใน Inventory ก่อนใช้ POS" /> : <DataTable columns={[{ key: 'code', label: 'SKU' }, { key: 'name', label: 'สินค้า' }, { key: 'stock', label: 'คงเหลือ', render: (item) => item.stockPolicy === 'TRACKED' ? item.onHand : 'ไม่ติดตาม' }, { key: 'action', label: '', render: (item) => <button type="button" className="btn px-2 py-1 text-xs" onClick={() => addProduct(item)} disabled={item.stockPolicy === 'TRACKED' && item.onHand <= 0}><Plus size={14} /> เพิ่ม</button> }]} rows={items} rowKey={(item) => item.productId} />}
        </Card>
      </div>
      <Card>
          <SectionTitle caption="การขาย การชำระ และการตัดสต๊อกจะบันทึกร่วมกันในครั้งเดียว">ตะกร้า <span className="font-normal text-muted">({lines.length} รายการ)</span></SectionTitle>
        {lines.length === 0 ? <EmptyState title="ตะกร้าว่าง" hint="เลือกสินค้าแล้วกรอกราคาเอง" /> : <div className="grid gap-3">{lines.map((line, index) => <div key={`${line.productId || 'manual'}-${index}`} className="rounded-lg border border-[var(--border)] p-3"><div className="mb-2 flex items-center justify-between text-xs font-semibold"><span>{items.find((item) => item.productId === line.productId)?.code || 'รายการกำหนดเอง'}</span><button type="button" className="text-red-700" aria-label={`ลบรายการ ${index + 1}`} onClick={() => setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}><Trash2 size={14} /></button></div><div className="grid gap-2 md:grid-cols-2"><Input label={`รายละเอียด ${index + 1}`} value={line.description} onChange={(e) => setLine(index, 'description', e.target.value)} placeholder={items.find((item) => item.productId === line.productId)?.name || 'ไม่ต้องกรอกเมื่อเลือกสินค้า'} /><Input label={`จำนวน ${index + 1}`} type="number" min="1" step="1" value={line.qty} onChange={(e) => setLine(index, 'qty', e.target.value)} /><Input label={`ราคา/หน่วย ${index + 1}`} type="number" min="0" step="0.01" value={line.unitPrice} onChange={(e) => setLine(index, 'unitPrice', e.target.value)} required /><Input label={`ส่วนลด ${index + 1}`} type="number" min="0" step="0.01" value={line.discount} onChange={(e) => setLine(index, 'discount', e.target.value)} /></div><p className="mt-2 text-right text-xs font-semibold">รวมรายการ {money(lineTotal(line))} บาท</p></div>)}</div>}
        <div className="mt-4 border-t border-[var(--border)] pt-3"><p className="flex justify-between text-base font-bold">ยอดรวม <span>{money(total)} บาท</span></p><div className="mt-3 grid gap-3"><Select label="ช่องทางชำระ" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} options={Object.entries(PAYMENT_LABEL).map(([value, label]) => [value, label])} />{paymentMethod === 'CASH' && <Input label="รับเงินสด" type="number" min="0" step="0.01" value={receivedAmount} onChange={(e) => setReceivedAmount(e.target.value)} placeholder={`อย่างน้อย ${money(total)}`} />}{paymentMethod !== 'CASH' && <p className="rounded-lg bg-[var(--brand-surface)] p-2 text-xs text-muted">ระบบจะบันทึกยอดชำระเท่ากับยอดออเดอร์และรอตรวจสอบตามขั้นตอนการเงิน{paymentMethod === 'QR' ? ' · ผู้รับ QR ต้องตั้งค่าและยืนยันใน Billing' : ''}</p>}<Input label="อ้างอิงธนาคาร (ถ้ามี)" value={bankReference} onChange={(e) => setBankReference(e.target.value)} /><Input label="หมายเหตุ (ถ้ามี)" value={note} onChange={(e) => setNote(e.target.value)} /></div><p className="mt-2 text-right text-xs text-muted">เงินทอนโดยประมาณ {money(change)} บาท</p><button type="button" className="btn btn-primary mt-3 w-full justify-center" onClick={checkout} disabled={checkoutBlocked({ busy, lines, branchId, warehouseLocationId, paymentMethod, receivedAmount })}><ShoppingCart size={15} /> {busy ? 'กำลังบันทึก…' : 'Checkout · บันทึกการขาย'}</button></div>
      </Card>
    </div>}
  </div>
}
