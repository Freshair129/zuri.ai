'use client'

// @req FR-299 — a write that takes no idempotency key (a supplier, a purchase
//   order, a goods receipt) and got no answer may have been saved, so it is held
//   back until the user says they checked.
// @req FR-164, FR-165 — one block per write target (the key names the Business),
//   shared by the pages, presentations and tabs that can send it.
// @spec ADR-125 D7 — kept in localStorage, so the tab opened to check it is held
//   back too, as is a rotation, a move between pages and a reload. It is marked
//   before the request leaves; a tab that goes away while sending leaves it unsure.
// @tested tests/unit/unsure-write.test.js, tests/e2e/fr299-mobile-procurement.spec.js

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { mayHaveSaved } from '@/lib/commerce-new-order'

const PREFIX = 'zuri:unsure:'
// A tab killed without a word cannot rewrite its mark; no request lasts this long.
export const SENDING_STALE_MS = 2 * 60 * 1000

export function createUnsureWrites(storage, now = () => Date.now()) {
  const memory = new Map() // only what storage refused to keep
  const sending = new Set()
  const lost = new Set() // sends of this tab that got no answer
  const listeners = new Set()
  const saved = new Map()
  const emit = () => listeners.forEach((listener) => listener())
  const read = (key) => {
    try { return storage()?.getItem(PREFIX + key) ?? memory.get(key) ?? null } catch { return memory.get(key) ?? null }
  }
  const write = (key, value) => {
    try {
      const store = storage()
      if (store) { store.setItem(PREFIX + key, value); memory.delete(key); return }
    } catch {}
    memory.set(key, value)
  }
  const remove = (key) => {
    memory.delete(key)
    try { storage()?.removeItem(PREFIX + key) } catch {}
  }
  /** 'idle' | 'sending' (here or in another tab) | 'unsure' */
  const status = (key) => {
    if (sending.has(key)) return 'sending'
    const value = read(key)
    if (!value) return 'idle'
    const since = value.startsWith('sending:') ? Number(value.slice('sending:'.length)) : NaN
    return now() - since < SENDING_STALE_MS ? 'sending' : 'unsure'
  }
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    status,
    refresh: emit,
    /** The user's answer. `saved` tells the tab that lost the answer to drop its form. */
    clear(key, { saved: wasSaved = false } = {}) {
      if (wasSaved) write(key, 'saved')
      lost.delete(key)
      remove(key)
      emit()
    },
    /** `listener` runs when another tab's user says this tab's lost write was saved. */
    onSaved(key, listener) {
      if (!saved.has(key)) saved.set(key, new Set())
      saved.get(key).add(listener)
      return () => saved.get(key)?.delete(listener)
    },
    /** Another tab changed storage. */
    external(event) {
      if (!event.key?.startsWith(PREFIX)) return
      const key = event.key.slice(PREFIX.length)
      if (event.newValue === 'saved' && lost.delete(key)) saved.get(key)?.forEach((listener) => listener())
      emit()
    },
    /** This tab is going away with requests still out. */
    abandon() { sending.forEach((key) => write(key, 'unsure')) },
    /** Runs `request`; only an answer (success or a 4xx refusal) lifts the mark. */
    async send(key, request) {
      if (status(key) !== 'idle') throw Object.assign(new Error('UNSURE_WRITE_PENDING'), { unsure: true })
      sending.add(key); write(key, `sending:${now()}`); emit()
      try {
        const result = await request()
        remove(key)
        return result
      } catch (error) {
        if (mayHaveSaved(error)) { error.unsure = true; lost.add(key); write(key, 'unsure') }
        else remove(key)
        throw error
      } finally {
        sending.delete(key)
        emit()
      }
    },
  }
}

export const unsureWrites = createUnsureWrites(() => (typeof window === 'undefined' ? null : window.localStorage))
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => unsureWrites.external(event))
  window.addEventListener('pagehide', () => unsureWrites.abandon())
}

export const supplierWriteKey = (businessId) => `supplier:${businessId}`
export const orderWriteKey = (businessId) => `purchase-order:${businessId}`
export const receiptWriteKey = (businessId, orderId) => `goods-receipt:${businessId}:${orderId}`

/**
 * The status of one write. `own` says whether this page is the sender;
 * `onSettled` runs when someone else's send finishes, `onSavedElsewhere` when
 * another tab's user says this tab's lost write was saved.
 */
export function useUnsureWrite(key, { own, onSettled, onSavedElsewhere } = {}) {
  const status = useSyncExternalStore(unsureWrites.subscribe, () => (key ? unsureWrites.status(key) : 'idle'), () => 'idle')
  const calls = useRef({})
  calls.current = { own, onSettled, onSavedElsewhere }
  const foreign = useRef('')

  useEffect(() => {
    if (status === 'sending') {
      if (!calls.current.own?.()) foreign.current = key
      const timer = setTimeout(unsureWrites.refresh, SENDING_STALE_MS)
      return () => clearTimeout(timer)
    }
    if (status === 'idle' && foreign.current && foreign.current === key) calls.current.onSettled?.()
    foreign.current = ''
    return undefined
  }, [status, key])

  useEffect(() => (key ? unsureWrites.onSaved(key, () => calls.current.onSavedElsewhere?.()) : undefined), [key])

  return status
}

/** The statuses of a list of writes, re-rendered when any of them changes. */
export function useUnsureStatuses(keys) {
  const joined = useSyncExternalStore(unsureWrites.subscribe, () => keys.map(unsureWrites.status).join(), () => '')
  return joined.split(',')
}
