'use client'

// @req FR-299 — one switch between the desktop tree and the phone tree, so a
//   surface never renders both and the desktop markup stays as it was.
// @spec ADR-125 — the boundary is 768px, the same as Tailwind's `md`.
// @tested tests/e2e/fr299-mobile-orders.spec.js

import { useSyncExternalStore } from 'react'

const QUERY = '(max-width: 767px)'

function subscribe(onChange) {
  const media = window.matchMedia(QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

export function useIsPhone() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false)
}
