'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Card, DataTable, Kpi, ModuleTabs, PageHeader, SectionTitle } from '@/components/ui'
import { COMMERCE_TABS } from '@/lib/module-tabs'
import { selfVerificationRefusalMessage } from '@/lib/self-verification-ui'
import { commerceRefusalMessage } from '@/lib/commerce-refusal-ui'
import { useScope } from '@/context/ScopeContext'
import { PAYMENT_KINDS, PAYMENT_METHODS, SALES_ORDER_ACTIONS, SALES_ORDER_ORIGINS } from '@/lib/validation/enums'
import { KIND_LABEL, METHOD_LABEL, ORIGIN_LABEL, PAY_STATE_LABEL, PAY_STATUS_LABEL, STATUS_LABEL, baht, failureDetail, isOpenOrder as isOpen } from '@/lib/commerce-orders-view'
import { useIsPhone } from '@/lib/use-is-phone'
import { useBackLayers } from '@/lib/use-back-layers'
import OrderList from '@/modules/commerce/components/phone/OrderList'
import OrderDetail, { PaymentSheet } from '@/modules/commerce/components/phone/OrderDetail'
import NewOrder from '@/modules/commerce/components/phone/NewOrder'
import { emptyLine, mayHaveSaved, newDraftKey, orderPayload } from '@/lib/commerce-new-order'
import { Feedback, LoadFailure } from '@/components/phone/PhoneNotices'

// @req FR-166 — the orders console: create a sales order (lines that may name
//   an inventory SKU, a conversation, a customer), confirm it, complete it
//   (optionally issuing stock through the Inventory ledger), cancel it; every
//   money figure comes from the server's read, never from the page.
// @req FR-163 — record a payment or refund on an order (PENDING) and verify or
//   reject it; the order's paid / balance / payment state follow.
// @req FR-196 — self-verification stays refused unless this payment explicitly opts in.
// @req FR-299 — below 768px the same state and writes present as cards, a
//   full-screen order, a payment sheet and a two-step new order that can go
//   straight on to receiving money (ADR-125 open item 3); the desktop tree is
//   the one that was here before.
//   Back closes the top overlay first.
// @spec ADR-125 D4, D5, D6
// @spec ADR-065; SEC-001 — every request names the selected Business as a
//   selector the server validates against the trusted viewer.
// @tested tests/e2e/fr166-commerce-orders.spec.js, tests/unit/commerce-routes.test.js, tests/e2e/fr299-mobile-orders.spec.js, tests/e2e/fr299-mobile-new-order.spec.js

async function api(url, method = 'GET', body) {
  const response = await fetch(url, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(selfVerificationRefusalMessage(result.error) || commerceRefusalMessage(result.error) || result.issues?.join(' · ') || result.error || 'Request failed'), { status: response.status })
  return result
}

const fieldClass = 'w-full rounded-lg border border-[var(--border)] bg-white p-2 text-sm'
// Row buttons, derived from the action registry: which actions an order offers depends only on its status.
const ORDER_ACTION_UI = {
  CONFIRM: { label: 'ยืนยัน', when: (s) => s === 'DRAFT' },
  COMPLETE: { label: 'เสร็จสิ้น', primary: true, when: (s) => s === 'CONFIRMED' },
  CANCEL: { label: 'ยกเลิก', when: isOpen },
}
const FILTERS = [['open', 'ที่เปิดอยู่', ''], ['all', 'ทั้งหมด', '&includeClosed=true']]

function Input({ label, ...props }) {
  return <label className="grid gap-1 text-xs font-semibold">{label}<input className={fieldClass} aria-label={label} {...props} /></label>
}
function Select({ label, options, ...props }) {
  return <label className="grid gap-1 text-xs font-semibold">{label}<select className={fieldClass} aria-label={label} {...props}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
}

export default function CommerceOrdersPage() {
  const scope = useScope()
  const business = scope.shell.activeBusiness
  const businessId = business?.id
  const [filter, setFilter] = useState('open')
  const [data, setData] = useState(null)
  const [products, setProducts] = useState([])
  const [conversations, setConversations] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [openId, setOpenId] = useState(null)
  const [issueStock, setIssueStock] = useState(false)
  const [form, setForm] = useState({ origin: 'WALK_IN', conversationId: '', discount: '', notes: '' })
  const [lines, setLines] = useState([emptyLine()])
  const [pay, setPay] = useState({ kind: 'PAYMENT', method: 'TRANSFER', amount: '', bankReference: '', note: '' })
  const [paymentSelfAttestations, setPaymentSelfAttestations] = useState({})
  const bind = (state, set) => (name) => ({ name, value: state[name] ?? '', onChange: (e) => set((f) => ({ ...f, [name]: e.target.value })) })
  const bindForm = bind(form, setForm)
  const bindPay = bind(pay, setPay)
  // Phone presentation only: which overlay is open, and what a failure was about.
  const isPhone = useIsPhone()
  const [composing, setComposing] = useState(false)
  const [step, setStep] = useState(1)
  const [picking, setPicking] = useState(false)
  // A create whose answer never arrived may have been saved: ask before sending it again.
  const [unsure, setUnsure] = useState(false)
  const creating = useRef(false)
  const draftKey = useRef(null)
  const [sheet, setSheet] = useState(null) // 'pay' | 'close' | 'more'
  const [errorStatus, setErrorStatus] = useState(null)
  const [errorTitle, setErrorTitle] = useState('')
  const [payFor, setPayFor] = useState(null)

  const refresh = useCallback(async () => {
    if (!businessId) { setData(null); return }
    const q = `businessId=${encodeURIComponent(businessId)}`
    const extra = FILTERS.find(([key]) => key === filter)?.[2] ?? ''
    const [orders, skus, inbox] = await Promise.all([
      api(`/api/commerce/orders?${q}${extra}`),
      api(`/api/inventory/products?${q}`).catch(() => []),
      api(`/api/crm/conversations?${q}`).catch(() => ({ conversations: [] })),
    ])
    setData(orders); setProducts(Array.isArray(skus) ? skus : []); setConversations(inbox.conversations ?? [])
  }, [businessId, filter])

  const loadFailed = useCallback((err) => {
    setError(err.message); setErrorStatus(err.status ?? null); setErrorTitle('โหลดข้อมูลล่าสุดไม่สำเร็จ')
  }, [])
  useEffect(() => { refresh().catch(loadFailed) }, [refresh, loadFailed])

  useEffect(() => {
    setOpenId(null)
    setPaymentSelfAttestations({})
    setComposing(false)
    setSheet(null)
    setUnsure(false)
  }, [businessId])

  useEffect(() => { setPaymentSelfAttestations({}) }, [openId])

  // Answers whether the write itself succeeded, so a phone overlay closes only then.
  async function run(fn, failureTitle = 'บันทึกไม่สำเร็จ') {
    if (!businessId || busy) return false
    let written = false
    setBusy(true); setError(''); setMessage('')
    try { setMessage(await fn()); written = true; await refresh() }
    catch (err) {
      setError(err.message); setErrorStatus(err.status ?? null)
      setErrorTitle(written ? 'โหลดข้อมูลล่าสุดไม่สำเร็จ' : failureTitle)
    } finally { setBusy(false) }
    return written
  }

  const setLine = (i, name, value) => setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, [name]: value } : l)))
  const selectOrder = (orderId) => {
    const nextId = openId === orderId ? null : orderId
    setOpenId(nextId)
    setPaymentSelfAttestations({})
  }
  const setPaymentSelfAttested = (payment, checked) => setPaymentSelfAttestations((current) => {
    const next = { ...current }
    if (checked) next[payment.id] = { businessId, orderId: openId }
    else delete next[payment.id]
    return next
  })
  const isPaymentSelfAttested = (payment) => {
    const attestation = paymentSelfAttestations[payment.id]
    return attestation?.businessId === businessId && attestation?.orderId === openId
  }
  const postOrder = async () => {
    draftKey.current ??= newDraftKey()
    let order
    try {
      order = await api('/api/commerce/orders', 'POST', { ...orderPayload(businessId, form, lines), idempotencyKey: draftKey.current })
    } catch (err) {
      if (err.message !== 'SALES_ORDER_ALREADY_CREATED') throw err
      // An earlier send of this draft did save, with other content. Say so once;
      // pressing create again is then a deliberate second order.
      draftKey.current = null
      refresh().catch(() => {})
      throw Object.assign(new Error('ร่างนี้ถูกบันทึกเป็นออเดอร์ไปแล้วก่อนแก้ไข ตรวจรายการออเดอร์ก่อน ถ้าต้องการอีกใบให้กดสร้างอีกครั้ง'), { status: err.status })
    }
    draftKey.current = null
    setLines([emptyLine()]); setForm((f) => ({ ...f, discount: '', notes: '' }))
    return order
  }
  const createdMessage = (order) => `สร้างออเดอร์ ${order.code} ยอดรวม ${baht(order.total)} บาท`
  const create = () => run(async () => createdMessage(await postOrder()), 'สร้างออเดอร์ไม่สำเร็จ')

  const act = (order, action) => run(async () => {
    const result = await api(`/api/commerce/orders/${order.id}`, 'PATCH', { action, version: order.version, ...(action === 'COMPLETE' ? { issueStock } : {}) })
    return `${result.code}: ${STATUS_LABEL[result.status]}`
  }, 'เปลี่ยนสถานะออเดอร์ไม่สำเร็จ')

  const record = (order) => run(async () => {
    const result = await api(`/api/commerce/orders/${order.id}/payments`, 'POST', {
      kind: pay.kind, method: pay.method, amount: Number(pay.amount), ...(pay.bankReference ? { bankReference: pay.bankReference } : {}), ...(pay.note ? { note: pay.note } : {}),
    })
    setPay((p) => ({ ...p, amount: '', bankReference: '', note: '' }))
    return `บันทึก ${result.code} (${KIND_LABEL[result.kind]} ${baht(result.amount)} บาท) รอตรวจสอบ`
  }, 'บันทึกการชำระไม่สำเร็จ')

  const verify = (payment, action) => run(async () => {
    const selfVerifyAttested = action === 'VERIFY' && isPaymentSelfAttested(payment)
    const result = await api(`/api/commerce/payments/${payment.id}`, 'PATCH', {
      action, version: payment.version,
      ...(selfVerifyAttested ? { selfVerifyAttested: true } : {}),
    })
    setPaymentSelfAttestations((current) => {
      const next = { ...current }
      delete next[payment.id]
      return next
    })
    return `${result.payment.code}: ${PAY_STATUS_LABEL[result.payment.status]} · ออเดอร์ ${result.order.code} ${PAY_STATE_LABEL[result.order.paymentState]}`
  }, 'ตรวจการชำระไม่สำเร็จ')

  const columns = [
    { key: 'code', label: 'รหัส', render: (o) => <button type="button" className="font-mono text-xs underline" onClick={() => selectOrder(o.id)}>{o.code}</button> },
    { key: 'customer', label: 'ลูกค้า', render: (o) => o.customer?.displayName || '—' },
    { key: 'origin', label: 'ที่มา', render: (o) => ORIGIN_LABEL[o.origin] || o.origin },
    { key: 'total', label: 'ยอดรวม', render: (o) => baht(o.total) },
    { key: 'paid', label: 'ชำระแล้ว', render: (o) => baht(o.net) },
    { key: 'paymentState', label: 'การชำระ', render: (o) => <span style={{ color: o.paymentState === 'PAID' ? 'var(--success)' : o.paymentState === 'UNPAID' ? 'var(--danger)' : 'inherit' }}>{PAY_STATE_LABEL[o.paymentState]}{o.pending ? ` (รอ ${baht(o.pending)})` : ''}</span> },
    { key: 'status', label: 'สถานะ', render: (o) => STATUS_LABEL[o.status] || o.status },
    { key: 'actions', label: '', render: (o) => <div className="flex flex-wrap gap-1">
      {SALES_ORDER_ACTIONS.filter((a) => ORDER_ACTION_UI[a]?.when(o.status)).map((a) => (
        <button key={a} type="button" className={`btn px-2 py-1 text-xs ${ORDER_ACTION_UI[a].primary ? 'btn-primary' : ''}`} disabled={busy} onClick={() => act(o, a)}>{ORDER_ACTION_UI[a].label}</button>
      ))}
    </div> },
  ]

  const open = data?.orders.find((o) => o.id === openId)

  const canCreate = lines.some((l) => (l.productId || l.description) && l.unitPrice !== '')
  // The phone overlays, bottom to top. The on-screen close controls and Back share these.
  const clearFeedback = () => { setError(''); setMessage('') }
  const closeCompose = () => { clearFeedback(); setPicking(false); setComposing(false) }
  const closeOrder = () => { clearFeedback(); setSheet(null); setOpenId(null) }
  const closeSheet = () => setSheet(null)
  useBackLayers(!isPhone ? [] : [
    ...(composing ? [closeCompose] : []),
    ...(composing && step === 2 ? [() => setStep(1)] : []),
    ...(composing && picking ? [() => setPicking(false)] : []),
    ...(open ? [closeOrder] : []),
    ...(open && sheet ? [closeSheet] : []),
  ])

  const orderFields = (
    <fieldset disabled={busy} className="grid gap-3 md:grid-cols-3">
      <Select label="ที่มา" options={SALES_ORDER_ORIGINS.map((o) => [o, ORIGIN_LABEL[o]])} {...bindForm('origin')} />
      <div className="md:col-span-2"><Select label="บทสนทนา" options={[['', '— ไม่ผูกบทสนทนา —'], ...conversations.map((c) => [c.id, `${c.customer?.displayName ?? c.id} · ${c.channel}`])]} {...bindForm('conversationId')} /></div>
      {lines.map((line, i) => <div key={i} className="grid gap-2 md:col-span-3 md:grid-cols-5">
        <label className="grid gap-1 text-xs font-semibold">สินค้า (SKU)<select className={fieldClass} aria-label={`สินค้า ${i + 1}`} value={line.productId} onChange={(e) => setLine(i, 'productId', e.target.value)}><option value="">— ระบุเอง —</option>{products.map((p) => <option key={p.id} value={p.id}>{p.code}{p.name ? ` · ${p.name}` : ''}</option>)}</select></label>
        <label className="grid gap-1 text-xs font-semibold">รายการ<input className={fieldClass} aria-label={`รายการ ${i + 1}`} value={line.description} onChange={(e) => setLine(i, 'description', e.target.value)} /></label>
        <label className="grid gap-1 text-xs font-semibold">จำนวน<input className={fieldClass} aria-label={`จำนวน ${i + 1}`} type="number" min="1" value={line.qty} onChange={(e) => setLine(i, 'qty', e.target.value)} /></label>
        <label className="grid gap-1 text-xs font-semibold">ราคา/หน่วย<input className={fieldClass} aria-label={`ราคา ${i + 1}`} type="number" min="0" step="0.01" value={line.unitPrice} onChange={(e) => setLine(i, 'unitPrice', e.target.value)} /></label>
        <label className="grid gap-1 text-xs font-semibold">ส่วนลด<input className={fieldClass} aria-label={`ส่วนลด ${i + 1}`} type="number" min="0" step="0.01" value={line.discount} onChange={(e) => setLine(i, 'discount', e.target.value)} /></label>
      </div>)}
      <div className="md:col-span-3"><button type="button" className="btn" onClick={() => setLines((ls) => [...ls, emptyLine()])}>+ เพิ่มรายการ</button></div>
      <Input label="ส่วนลดทั้งออเดอร์" type="number" min="0" step="0.01" {...bindForm('discount')} />
      <div className="md:col-span-2"><Input label="หมายเหตุ" {...bindForm('notes')} /></div>
    </fieldset>
  )

  if (isPhone) {
    const reload = () => { setError(''); setErrorStatus(null); refresh().catch(loadFailed) }
    const notices = <Feedback error={data ? error : ''} errorTitle={errorTitle} message={message} onReload={reload} detail={failureDetail} />
    const openSheet = (name) => { if (name) clearFeedback(); setSheet(name) }
    const fillPayment = (order) => {
      // Typed values survive closing the sheet, but never move to another order.
      const full = order.balanceDue > 0 ? String(order.balanceDue) : ''
      setPay((p) => (payFor === order.id && p.amount
        ? p
        : { ...p, kind: 'PAYMENT', bankReference: payFor === order.id ? p.bankReference : '', note: '', amount: full }))
      setPayFor(order.id)
    }
    const openPayment = (order) => { fillPayment(order); openSheet('pay') }
    // ADR-125 open item 3: creating never confirms. The order is saved first;
    // closing or failing the payment step afterwards leaves it, as a draft.
    const createOnPhone = async (payNow) => {
      // A second tap can land before the buttons repaint as disabled.
      if (creating.current) return
      creating.current = true
      let created = null
      let maybeSaved = false
      await run(async () => {
        try { created = await postOrder() } catch (err) { maybeSaved = mayHaveSaved(err); throw err }
        // Shown at once, so a failed reload cannot hide the order that now exists.
        setData((current) => (current?.businessId === created.businessId
          ? { ...current, orders: [created, ...current.orders.filter((o) => o.id !== created.id)] }
          : current))
        return createdMessage(created)
      }, 'สร้างออเดอร์ไม่สำเร็จ')
      creating.current = false
      if (!created) {
        if (maybeSaved) { setUnsure(true); refresh().catch(() => {}) }
        return
      }
      setComposing(false)
      if (!payNow) return
      setSheet(null)
      setOpenId(created.id)
      // A zero total has nothing to receive: the order opens without the sheet.
      if (created.balanceDue > 0) { fillPayment(created); setSheet('pay') }
    }
    const openOrder = (order) => { clearFeedback(); setSheet(null); setOpenId(order.id) }
    const actAndClose = async (order, action) => {
      if (!(await act(order, action))) return
      setSheet(null)
      // A finished order leaves the screen, so a later filter change cannot reopen it.
      if (action === 'COMPLETE' || action === 'CANCEL') setOpenId(null)
    }
    const onStep = (order, key) => {
      if (key === 'CONFIRM') { act(order, 'CONFIRM'); return }
      openOrder(order)
      if (key === 'PAY') openPayment(order)
      if (key === 'COMPLETE') setSheet('close')
    }
    return <div>
      <OrderList
        data={data}
        hasBusiness={Boolean(business)}
        includeClosed={filter === 'all'}
        busy={busy}
        notices={open || composing ? null : <>{error && !data && <LoadFailure status={errorStatus} deniedTitle="คุณยังไม่มีสิทธิ์ดูคำสั่งซื้อของธุรกิจนี้" failedTitle="โหลดออเดอร์ไม่สำเร็จ" onRetry={reload} />}{notices}</>}
        onToggleClosed={() => setFilter((value) => (value === 'all' ? 'open' : 'all'))}
        onReload={reload}
        onOpen={openOrder}
        onStep={onStep}
        onNew={() => { clearFeedback(); setStep(1); setPicking(false); setComposing(true) }}
      />
      {open && <OrderDetail
        order={open}
        busy={busy}
        notices={sheet === 'pay' ? null : notices}
        sheet={sheet}
        setSheet={openSheet}
        issueStock={issueStock}
        setIssueStock={setIssueStock}
        onClose={closeOrder}
        onAct={actAndClose}
        onPay={openPayment}
        isAttested={isPaymentSelfAttested}
        onAttest={setPaymentSelfAttested}
        onVerify={verify}
      />}
      {open && sheet === 'pay' && <PaymentSheet
        order={open}
        pay={pay}
        setPay={setPay}
        busy={busy}
        notices={notices}
        onRecord={async (order) => { if (await record(order)) setSheet(null) }}
        onClose={closeSheet}
      />}
      {composing && <NewOrder
        step={step}
        onStep={(next) => { clearFeedback(); setStep(next) }}
        form={form}
        setForm={setForm}
        lines={lines}
        setLines={setLines}
        products={products}
        conversations={conversations}
        busy={busy}
        notices={notices}
        picking={picking}
        setPicking={setPicking}
        unsure={unsure}
        onSureNotSaved={() => { clearFeedback(); setUnsure(false) }}
        onClose={closeCompose}
        onCreate={createOnPhone}
      />}
    </div>
  }

  return <div>
    <ModuleTabs tabs={COMMERCE_TABS} />
    <PageHeader
      eyebrow="การขาย · ออเดอร์"
      title="ออเดอร์ (Orders)"
      subtitle={`สร้างออเดอร์ รับชำระ ตรวจสลิป — ยอดชำระและยอดคงค้างคำนวณจากการชำระที่ตรวจสอบแล้ว${business ? ` · ${business.name}` : ''}`}
      actions={<button type="button" className="btn" onClick={() => refresh().catch((err) => setError(err.message))} disabled={busy}><RefreshCw size={15} /> โหลดใหม่</button>}
    />

    {!business && <Card><p className="text-sm text-muted">เลือก Business ก่อนเพื่อดูออเดอร์</p></Card>}
    {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
    {message && <p role="status" className="mb-3 text-sm" style={{ color: 'var(--success)' }}>{message}</p>}

    {data && <div className="mb-4 grid gap-3 md:grid-cols-3">
      <Kpi label="ออเดอร์ที่เปิดอยู่" value={data.summary.open} />
      <Kpi label="ยังชำระไม่ครบ" value={data.summary.unpaid} tone={data.summary.unpaid ? 'warn' : 'good'} />
      <Kpi label="การชำระรอตรวจ" value={data.summary.pendingPayments} tone={data.summary.pendingPayments ? 'warn' : undefined} />
    </div>}

    {business && <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="ตัวกรอง">
      {FILTERS.map(([key, label]) => <button key={key} type="button" className={`btn px-3 py-1 text-xs ${filter === key ? 'btn-primary' : ''}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
      <label className="ml-auto flex items-center gap-2 text-xs"><input type="checkbox" checked={issueStock} onChange={(e) => setIssueStock(e.target.checked)} />ตัดสต๊อกเมื่อเสร็จสิ้น (ต้องมีสิทธิ์คลังสินค้า)</label>
    </div>}

    {data && <div className="mb-4">
      <SectionTitle caption="คลิกรหัสเพื่อดูรายการและการชำระของออเดอร์">รายการออเดอร์</SectionTitle>
      <DataTable columns={columns} rows={data.orders} rowKey={(o) => o.id} />
    </div>}

    {open && <Card className="mb-4">
      <SectionTitle caption={`${open.code} · ${STATUS_LABEL[open.status]} · ยอดรวม ${baht(open.total)} · ชำระแล้ว ${baht(open.net)} · คงค้าง ${baht(open.balanceDue)}`}>รายละเอียดออเดอร์</SectionTitle>
      <DataTable columns={[{ key: 'description', label: 'รายการ' }, { key: 'qty', label: 'จำนวน' }, { key: 'unitPrice', label: 'ราคา/หน่วย', render: (l) => baht(l.unitPrice) }, { key: 'discount', label: 'ส่วนลด', render: (l) => baht(l.discount) }, { key: 'lineTotal', label: 'รวม', render: (l) => baht(l.lineTotal) }]} rows={open.lines} rowKey={(l) => l.id} />
      <h3 className="mt-4 text-sm font-bold">การชำระเงิน</h3>
      <DataTable columns={[
        { key: 'code', label: 'รหัส', render: (p) => <span className="font-mono text-xs">{p.code}</span> },
        { key: 'kind', label: 'ประเภท', render: (p) => KIND_LABEL[p.kind] },
        { key: 'method', label: 'ช่องทาง', render: (p) => METHOD_LABEL[p.method] || p.method },
        { key: 'amount', label: 'จำนวนเงิน', render: (p) => baht(p.amount) },
        { key: 'bankReference', label: 'อ้างอิงธนาคาร', render: (p) => p.bankReference || '—' },
        { key: 'status', label: 'สถานะ', render: (p) => PAY_STATUS_LABEL[p.status] },
        { key: 'actions', label: '', render: (p) => p.status === 'PENDING' ? <div className="grid gap-2">
          <label className="flex items-start gap-2 text-xs font-normal">
            <input
              type="checkbox"
              aria-label={`ยืนยันตรวจการชำระ ${p.code} ด้วยตนเอง`}
              checked={isPaymentSelfAttested(p)}
              onChange={(e) => setPaymentSelfAttested(p, e.target.checked)}
            />
            <span>ฉันเป็นผู้บันทึก {p.code} และยืนยันตรวจรายการนี้ด้วยตนเอง การเลือกนี้ใช้กับรายการนี้ครั้งเดียวและบันทึกไว้ในประวัติ</span>
          </label>
          <div className="flex gap-1">
            <button type="button" className="btn btn-primary px-2 py-1 text-xs" disabled={busy} onClick={() => verify(p, 'VERIFY')}>ตรวจแล้ว</button>
            <button type="button" className="btn px-2 py-1 text-xs" disabled={busy} onClick={() => verify(p, 'REJECT')}>ปฏิเสธ</button>
          </div>
        </div> : null },
      ]} rows={open.payments} rowKey={(p) => p.id} empty={<p className="text-sm text-muted">ยังไม่มีการชำระ</p>} />
      {open.status !== 'CANCELLED' && <fieldset disabled={busy} className="mt-4 grid gap-3 md:grid-cols-5">
        <Select label="ประเภทการชำระ" options={PAYMENT_KINDS.map((k) => [k, KIND_LABEL[k]])} {...bindPay('kind')} />
        <Select label="ช่องทาง" options={PAYMENT_METHODS.map((m) => [m, METHOD_LABEL[m]])} {...bindPay('method')} />
        <Input label="จำนวนเงิน" type="number" min="0" step="0.01" {...bindPay('amount')} />
        <Input label="อ้างอิงธนาคาร" placeholder="เลขอ้างอิงสลิป" {...bindPay('bankReference')} />
        <div className="flex items-end"><button type="button" className="btn btn-primary" onClick={() => record(open)} disabled={busy || !pay.amount}>บันทึกการชำระ</button></div>
      </fieldset>}
    </Card>}

    {business && <Card>
      <SectionTitle caption="ORD-YYYYMMDD-NNN ออกให้อัตโนมัติ · ผูกบทสนทนาแล้วที่มาเป็น 'แชท' และลูกค้าตามมา · ราคาต่อหน่วยระบุเองเสมอ">ออเดอร์ใหม่</SectionTitle>
      {orderFields}
      <div className="mt-3"><button type="button" className="btn btn-primary" onClick={create} disabled={busy || !canCreate}>สร้างออเดอร์</button></div>
    </Card>}
  </div>
}
