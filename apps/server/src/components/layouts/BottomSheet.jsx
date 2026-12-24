'use client'

// @req FR-299 — the menu sheet and the Business quick-switch sheet.
// @req FR-300 — the tablet POS drawer and its branch / warehouse dialog are the
//   same modal, placed at the left edge or the centre.
// @spec ADR-125 D1, D3, D8 — transient; the bottom sheet only below 768px.
// @tested tests/e2e/fr299-mobile-shell.spec.js, tests/e2e/fr300-tablet-pos.spec.js

import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

const PLACEMENT = {
  bottom: ['items-end md:hidden', 'max-h-[85dvh] w-full rounded-t-[22px] px-4 pb-4 pt-2'],
  left: ['items-stretch', 'h-full w-[320px] px-3 pb-4 pt-2'],
  center: ['items-center justify-center p-4', 'max-h-[85dvh] w-full max-w-[400px] rounded-[22px] px-4 pb-4 pt-2'],
}

export default function BottomSheet({ title, onClose, placement = 'bottom', children }) {
  const [backdrop, panel] = PLACEMENT[placement]
  const panelRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const opener = document.activeElement
    panelRef.current?.focus()
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = panelRef.current?.querySelectorAll('a[href], button:not([disabled])')
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      opener?.focus?.()
    }
  }, [])

  return (
    <div className={`fixed inset-0 z-50 flex bg-[rgba(17,24,39,0.58)] ${backdrop}`} onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={`overflow-y-auto bg-white outline-none ${panel}`}
        onClick={(event) => event.stopPropagation()}
      >
        {placement === 'bottom' && <div className="mx-auto h-1 w-10 rounded-full bg-[#CBD5E1]" aria-hidden />}
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-[var(--text)]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="grid h-[44px] w-[44px] place-items-center rounded-xl text-muted">
            <X size={20} aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
