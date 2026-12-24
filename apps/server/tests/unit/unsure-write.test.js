// @req FR-299 — a write with no answer is held back until the user says they checked.
// @req FR-164, FR-165 — these writes take no idempotency key.
// @spec ADR-125 D7
// @tested tests/unit/unsure-write.test.js
import { describe, expect, it, vi } from 'vitest'
import { createUnsureWrites } from '@/lib/unsure-write'

const fakeStorage = () => {
  const map = new Map()
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) }
}
const fails = (status) => () => Promise.reject(Object.assign(new Error('x'), status ? { status } : {}))

describe('unsure writes', () => {
  it('lifts the mark on success and on a refusal', async () => {
    const writes = createUnsureWrites(() => storage)
    const storage = fakeStorage()
    await expect(writes.send('k', async () => 1)).resolves.toBe(1)
    await expect(writes.send('k', fails(422))).rejects.toMatchObject({ status: 422 })
    expect(writes.status('k')).toBe('idle')
  })

  it('keeps the mark after no answer or a 5xx, and refuses to send again', async () => {
    for (const status of [undefined, 502]) {
      const storage = fakeStorage()
      const writes = createUnsureWrites(() => storage)
      await expect(writes.send('k', fails(status))).rejects.toMatchObject({ unsure: true })
      expect(writes.status('k')).toBe('unsure')
      const again = vi.fn()
      await expect(writes.send('k', again)).rejects.toMatchObject({ unsure: true })
      expect(again).not.toHaveBeenCalled()
      // A reload is a new instance over the same storage.
      expect(createUnsureWrites(() => storage).status('k')).toBe('unsure')
      writes.clear('k')
      expect(writes.status('k')).toBe('idle')
    }
  })

  it('reads as sending, here and in another tab, and a second send does not go out', async () => {
    const storage = fakeStorage()
    const writes = createUnsureWrites(() => storage)
    const otherTab = createUnsureWrites(() => storage)
    let release
    const first = writes.send('k', () => new Promise((resolve) => { release = resolve }))
    expect(writes.status('k')).toBe('sending')
    expect(otherTab.status('k')).toBe('sending')
    expect(otherTab.status('another-business')).toBe('idle')
    await expect(otherTab.send('k', async () => 2)).rejects.toMatchObject({ unsure: true })
    release(1)
    await first
    expect(otherTab.status('k')).toBe('idle')
  })

  it('turns a send its tab abandoned, or one far too old, into unsure', () => {
    const storage = fakeStorage()
    let time = 1000
    const writes = createUnsureWrites(() => storage, () => time)
    const otherTab = createUnsureWrites(() => storage, () => time)
    writes.send('k', () => new Promise(() => {}))
    writes.abandon()
    expect(otherTab.status('k')).toBe('unsure')
    writes.send('j', () => new Promise(() => {}))
    time += 10 * 60 * 1000
    expect(otherTab.status('j')).toBe('unsure')
  })

  it('tells only the tab whose answer was lost that it was saved elsewhere', async () => {
    const events = []
    const inner = fakeStorage()
    const storage = {
      getItem: inner.getItem,
      setItem: (k, v) => { inner.setItem(k, v); events.push({ key: k, newValue: v }) },
      removeItem: (k) => { inner.removeItem(k); events.push({ key: k, newValue: null }) },
    }
    const sender = createUnsureWrites(() => storage)
    const bystander = createUnsureWrites(() => storage)
    const checker = createUnsureWrites(() => storage)
    const cleared = { sender: vi.fn(), bystander: vi.fn() }
    sender.onSaved('k', cleared.sender)
    bystander.onSaved('k', cleared.bystander)
    await expect(sender.send('k', fails())).rejects.toBeTruthy()
    events.length = 0
    checker.clear('k', { saved: true })
    for (const event of events) { sender.external(event); bystander.external(event) }
    expect(cleared.sender).toHaveBeenCalledTimes(1)
    expect(cleared.bystander).not.toHaveBeenCalled()
  })

  it('still holds the write when storage is unavailable', async () => {
    const writes = createUnsureWrites(() => { throw new Error('denied') })
    await expect(writes.send('k', fails())).rejects.toBeTruthy()
    expect(writes.status('k')).toBe('unsure')
  })
})
