'use client'

// @req FR-299, FR-300 — a button that appears where another one was just tapped
//   must not take the second tap of a double tap: the save button of the payment
//   step sits on "รับเงิน", and a non-cash sale needs nothing else to be sent.
// @spec ADR-125 D7, D8
// @tested tests/e2e/fr299-mobile-pos.spec.js, tests/e2e/fr300-tablet-pos.spec.js

import { useEffect, useState } from 'react'

export const SETTLE_MS = 500

/** True once `shown` has stayed true for a moment; false on the render it appears. */
export function useSettled(shown) {
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!shown) return undefined
    const timer = setTimeout(() => setSettled(true), SETTLE_MS)
    return () => { clearTimeout(timer); setSettled(false) }
  }, [shown])
  return shown && settled
}
