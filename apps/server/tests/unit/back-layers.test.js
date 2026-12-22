// @req FR-299 — Back closes one overlay layer at a time and on-screen closing
//   leaves no stale history entry.
// @spec ADR-125 D6
// @tested tests/unit/back-layers.test.js
import { describe, expect, it, vi } from 'vitest'

import { createBackLayers } from '@/lib/use-back-layers'

/** A history whose traversal lands only when `land()` runs, like a browser's. */
function fakeHistory(initial = { __NA: true }) {
  const stack = [initial]
  let index = 0
  let queued = null
  let controller
  return {
    get state() { return stack[index] },
    pushState(state) { stack.splice(index + 1, Infinity, state); index += 1 },
    go(delta) { queued = delta },
    land() { index += queued; queued = null; controller.pop(stack[index]) },
    user(delta) { index += delta; controller.pop(stack[index]) },
    attach(c) { controller = c },
    get index() { return index },
  }
}

function setup(initial) {
  const history = fakeHistory(initial)
  const layers = createBackLayers(history)
  history.attach(layers)
  return { history, layers }
}

describe('back layers', () => {
  it('keeps the router state on every pushed entry', () => {
    const { history, layers } = setup()
    layers.update([vi.fn(), vi.fn()])
    expect(history.index).toBe(2)
    expect(history.state).toEqual({ __NA: true, zuriLayer: 2 })
  })

  it('closes one layer per Back, top first', () => {
    const { history, layers } = setup()
    const detail = vi.fn()
    const sheet = vi.fn()
    layers.update([detail, sheet])
    history.user(-1)
    expect(sheet).toHaveBeenCalledTimes(1)
    expect(detail).not.toHaveBeenCalled()
    layers.update([detail])
    history.user(-1)
    expect(detail).toHaveBeenCalledTimes(1)
    expect(history.index).toBe(0)
  })

  it('steps back over the entries of layers closed on screen, without closing more', () => {
    const { history, layers } = setup()
    const close = vi.fn()
    layers.update([close, close])
    layers.update([])
    history.land()
    expect(history.index).toBe(0)
    expect(close).not.toHaveBeenCalled()
  })

  it('pushes a layer opened before the step back has landed', () => {
    const { history, layers } = setup()
    layers.update([vi.fn()])
    layers.update([])
    layers.update([vi.fn()])
    history.land()
    expect(history.index).toBe(1)
    expect(history.state.zuriLayer).toBe(1)
  })

  it('does not reopen a closed layer on Forward', () => {
    const { history, layers } = setup()
    layers.update([vi.fn()])
    history.user(-1)
    layers.update([])
    history.user(1)
    history.land()
    expect(history.index).toBe(0)
  })

  it('rewinds off a leftover entry after a reload', () => {
    const go = vi.fn()
    createBackLayers({ state: { __NA: true, zuriLayer: 2 }, go }).rewind()
    expect(go).toHaveBeenCalledWith(-2)
  })
})
