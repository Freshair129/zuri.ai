// @req FR-299 — the shared classes of the phone Procurement views: 16px inputs
//   48px high, 48px primary buttons.
// @spec ADR-125 D5
// @tested tests/e2e/fr299-mobile-procurement.spec.js

export const card = 'rounded-2xl border border-[var(--border)] bg-white p-3'
export const input = 'h-[48px] w-full min-w-0 rounded-xl border border-[var(--border)] bg-white px-3 text-[16px]'
export const primary = 'btn btn-primary flex h-[48px] w-full items-center justify-center gap-2 text-[16px]'
export const badge = 'inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[12px] font-bold'
export const fab = 'btn btn-primary fixed bottom-[calc(80px+env(safe-area-inset-bottom))] right-3.5 z-30 flex h-[52px] items-center gap-1.5 rounded-full px-5 shadow-lg'
export const link = 'flex min-h-[44px] items-center text-left text-[13px] font-bold'
