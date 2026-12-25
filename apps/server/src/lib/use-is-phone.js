'use client'

// @req FR-299 — one switch between the desktop tree and the phone tree, so a
//   surface never renders both and the desktop markup stays as it was.
// @req FR-300 — the tablet range of the point of sale, 768px to 1279px.
// @spec ADR-125 — the boundaries are 768px and 1280px, Tailwind's `md` and `xl`.
// @tested tests/e2e/fr299-mobile-orders.spec.js, tests/e2e/fr300-tablet-pos.spec.js

import { useSyncExternalStore } from 'react'

function mediaStore(query) {
  const subscribe = (onChange) => {
    const media = window.matchMedia(query)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }
  return [subscribe, () => window.matchMedia(query).matches]
}

const PHONE = mediaStore('(max-width: 767px)')
const TABLET = mediaStore('(min-width: 768px) and (max-width: 1279.98px)')

export function useIsPhone() {
  return useSyncExternalStore(...PHONE, () => false)
}

export function useIsTablet() {
  return useSyncExternalStore(...TABLET, () => false)
}
