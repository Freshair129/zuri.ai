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
    expect(writes.isUnsure('k')).toBe(false)
  })

  it('keeps the mark after no answer or a 5xx, and refuses to send again', async () => {
    for (const status of [undefined, 502]) {
      const storage = fakeStorage()
      const writes = createUnsureWrites(() => storage)
      await expect(writes.send('k', fails(status))).rejects.toMatchObject({ unsure: true })
      expect(writes.isUnsure('k')).toBe(true)
      const again = vi.fn()
      await expect(writes.send('k', again)).rejects.toMatchObject({ unsure: true })
      expect(again).not.toHaveBeenCalled()
      // A reload is a new instance over the same storage.
      expect(createUnsureWrites(() => storage).isUnsure('k')).toBe(true)
      writes.clear('k')
      expect(writes.isUnsure('k')).toBe(false)
    }
  })

  it('is not unsure while still sending, and a second send does not go out', async () => {
    const storage = fakeStorage()
    const writes = createUnsureWrites(() => storage)
    let release
    const first = writes.send('k', () => new Promise((resolve) => { release = resolve }))
    expect(writes.isUnsure('k')).toBe(false)
    await expect(writes.send('k', async () => 2)).rejects.toMatchObject({ unsure: true })
    release(1)
    await first
  })

  it('still holds the write when storage is unavailable', async () => {
    const writes = createUnsureWrites(() => { throw new Error('denied') })
    await expect(writes.send('k', fails())).rejects.toBeTruthy()
    expect(writes.isUnsure('k')).toBe(true)
  })
})
