'use client'

// @req FR-299 — a write that takes no idempotency key (a supplier, a purchase
//   order, a goods receipt) and got no answer may have been saved, so it is held
//   back until the user says they checked.
// @req FR-164, FR-165 — one block per write target, shared by the pages and
//   presentations that can send it.
// @spec ADR-125 D7 — kept in sessionStorage, so it survives a rotation, a move
//   between tabs and a reload. It is marked before the request leaves, so a
//   reload while saving is held back too.
// @tested tests/unit/unsure-write.test.js, tests/e2e/fr299-mobile-procurement.spec.js

import { useSyncExternalStore } from 'react'
import { mayHaveSaved } from '@/lib/commerce-new-order'

const PREFIX = 'zuri:unsure:'

export function createUnsureWrites(storage) {
  const memory = new Set() // when storage is unavailable or full
  const sending = new Set()
  const listeners = new Set()
  const emit = () => listeners.forEach((listener) => listener())
  const stored = (key) => {
    try { if (storage()?.getItem(PREFIX + key)) return true } catch {}
    return memory.has(key)
  }
  const mark = (key) => {
    memory.add(key)
    try { storage()?.setItem(PREFIX + key, '1') } catch {}
  }
  const clear = (key) => {
    memory.delete(key)
    try { storage()?.removeItem(PREFIX + key) } catch {}
    emit()
  }
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    /** True once a write got no answer; false while it is still on its way. */
    isUnsure: (key) => !sending.has(key) && stored(key),
    clear,
    /** Runs `request`; only an answer (success or a 4xx refusal) lifts the mark. */
    async send(key, request) {
      if (sending.has(key) || stored(key)) throw Object.assign(new Error('UNSURE_WRITE_PENDING'), { unsure: true })
      sending.add(key); mark(key); emit()
      try {
        const result = await request()
        clear(key)
        return result
      } catch (error) {
        if (mayHaveSaved(error)) error.unsure = true
        else clear(key)
        throw error
      } finally {
        sending.delete(key)
        emit()
      }
    },
  }
}

export const unsureWrites = createUnsureWrites(() => (typeof window === 'undefined' ? null : window.sessionStorage))

export const supplierWriteKey = (businessId) => `supplier:${businessId}`
export const orderWriteKey = (businessId) => `purchase-order:${businessId}`
export const receiptWriteKey = (businessId, orderId) => `goods-receipt:${businessId}:${orderId}`

export function useUnsureWrite(key) {
  return useSyncExternalStore(unsureWrites.subscribe, () => Boolean(key) && unsureWrites.isUnsure(key), () => false)
}
