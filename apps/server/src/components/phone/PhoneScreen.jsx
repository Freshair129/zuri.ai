'use client'

// @req FR-299 — a full-screen view below 768px with a back control, its own
//   scroll and a sticky action bar. It is component state: no URL is added.
// @spec ADR-125 D5, D6
// @tested tests/unit/commerce-orders-phone.test.js, tests/e2e/fr299-mobile-orders.spec.js,
//   tests/e2e/fr299-mobile-inventory.spec.js

import { useEffect, useRef } from 'react'
import { ChevronLeft, X } from 'lucide-react'

export default function PhoneScreen({ title, subtitle, closeLabel = 'ย้อนกลับ', onClose, action, bar, children }) {
  const panelRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  // An open BottomSheet stops Escape before it reaches the window, so this only
  // closes the screen when nothing is stacked on it.
  useEffect(() => {
    const opener = document.activeElement
    panelRef.current?.focus()
    const onKey = (event) => { if (event.key === 'Escape') onCloseRef.current() }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      opener?.focus?.()
    }
  }, [])

  const Back = closeLabel === 'ปิด' ? X : ChevronLeft
  return (
    <div ref={panelRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="fixed inset-0 z-40 flex h-[100dvh] flex-col bg-[var(--bg-subtle)] outline-none md:hidden">
      <header className="nav-glass flex h-[56px] shrink-0 items-center gap-1 px-1 text-white">
        <button type="button" onClick={onClose} aria-label={closeLabel} className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl">
          <Back size={22} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[16px] font-bold leading-tight">{title}</h2>
          {subtitle && <p className="truncate text-[12px] text-white/70">{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3.5">{children}</div>
      {bar && <div className="flex shrink-0 gap-2 border-t border-[var(--border)] bg-white px-3.5 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2.5">{bar}</div>}
    </div>
  )
}
