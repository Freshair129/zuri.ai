'use client'

// @req FR-299 — on a phone the browser / Android Back button closes the top
//   overlay instead of leaving the page, one layer per press.
// @spec ADR-125 D6 — history state only; the URL never changes.
// @tested tests/unit/back-layers.test.js, tests/e2e/fr299-mobile-orders.spec.js
//
// The caller lists the open layers bottom to top, each as the function that
// closes it. The hook keeps one history entry per layer: opening pushes one,
// closing on screen steps back over it (so no stale entry is left), and Back
// calls the closers above the level it landed on.
//
// Each pushed state is a copy of the current one, so the App Router's own keys
// (`__NA` and its tree) travel with it: Next passes such a push straight to the
// browser and restores the same tree when the entry is popped.

import { useEffect, useRef } from 'react'

export const LAYER_KEY = 'zuriLayer'

const levelOf = (state) => state?.[LAYER_KEY] || 0

/** The bookkeeping, without React, so it can be tested against a fake history. */
export function createBackLayers(history) {
  let layers = []
  let pushed = 0
  let stepping = false // our own history.go() has not landed yet

  const reconcile = () => {
    if (stepping) return
    while (pushed < layers.length) {
      pushed += 1
      history.pushState({ ...history.state, [LAYER_KEY]: pushed }, '')
    }
    if (pushed > layers.length) {
      stepping = true
      history.go(layers.length - pushed)
    }
  }

  return {
    update(next) {
      layers = next
      reconcile()
    },
    pop(state) {
      const level = levelOf(state)
      if (stepping) {
        stepping = false
        pushed = level
        reconcile()
        return
      }
      if (level > pushed) {
        // Forward onto a layer that is already closed: step back off it.
        stepping = true
        history.go(pushed - level)
        return
      }
      const closing = layers.slice(level).reverse()
      pushed = level
      layers = layers.slice(0, level)
      closing.forEach((close) => close())
    },
    /** A reload or a return to the page can land on an entry whose layer is gone. */
    rewind() {
      const level = levelOf(history.state)
      if (pushed === 0 && level > 0 && !stepping) {
        stepping = true
        history.go(-level)
      }
    },
  }
}

export function useBackLayers(layers) {
  const ref = useRef(null)

  useEffect(() => {
    ref.current ??= createBackLayers(window.history)
    const controller = ref.current
    const onPop = (event) => controller.pop(event.state)
    window.addEventListener('popstate', onPop)
    controller.rewind()
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  // Every render: the closers are fresh closures, and reconcile is a no-op
  // when the depth has not changed.
  useEffect(() => { ref.current.update(layers) })
}
