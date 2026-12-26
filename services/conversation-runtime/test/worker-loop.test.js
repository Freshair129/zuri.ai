import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkerLoop } from '../src/worker-loop.js'

const nativeSetTimeout = globalThis.setTimeout

async function withBoundedWorkerSleep(runTest) {
  globalThis.setTimeout = (callback, delay, ...args) => nativeSetTimeout(callback, Math.min(delay, 600), ...args)
  try {
    await runTest()
  } finally {
    globalThis.setTimeout = nativeSetTimeout
  }
}

async function assertRunResolvesPromptly(running) {
  const result = await Promise.race([
    running.then(() => 'resolved'),
    new Promise(resolve => nativeSetTimeout(() => resolve('timeout'), 500))
  ])
  assert.equal(result, 'resolved', 'run() should resolve within 500 ms')
}

test('worker loop backs off on idle and stops after the current tick', async () => {
  let calls = 0
  const loop = createWorkerLoop({ runtime: { runOne: async () => { calls += 1; return { status: 'IDLE' } } }, idleStartMs: 1, idleMaxMs: 2 })
  const controller = new AbortController()
  const running = loop.run({ signal: controller.signal })
  await new Promise(resolve => setTimeout(resolve, 5))
  await loop.stop()
  controller.abort()
  await running
  assert.ok(calls >= 1)
})

test('stop resolves run promptly during an idle wait', { timeout: 2_000 }, async () => {
  await withBoundedWorkerSleep(async () => {
    let enteredWait
    const waiting = new Promise(resolve => { enteredWait = resolve })
    const loop = createWorkerLoop({
      runtime: { runOne: async () => ({ status: 'IDLE' }) },
      logger: () => enteredWait(),
      idleStartMs: 60_000,
      idleMaxMs: 60_000
    })
    const running = loop.run()
    try {
      await waiting
      await loop.stop()
      await assertRunResolvesPromptly(running)
    } finally {
      await loop.stop()
      await running
    }
  })
})

test('stop resolves run promptly during the wait after runOne throws', { timeout: 2_000 }, async () => {
  await withBoundedWorkerSleep(async () => {
    let enteredWait
    const waiting = new Promise(resolve => { enteredWait = resolve })
    const loop = createWorkerLoop({
      runtime: { runOne: async () => { throw new Error('temporary failure') } },
      logger: () => enteredWait(),
      idleStartMs: 60_000,
      idleMaxMs: 60_000
    })
    const running = loop.run()
    try {
      await waiting
      await loop.stop()
      await assertRunResolvesPromptly(running)
    } finally {
      await loop.stop()
      await running
    }
  })
})

test('aborting the signal resolves run promptly during an idle wait', { timeout: 2_000 }, async () => {
  await withBoundedWorkerSleep(async () => {
    let enteredWait
    const waiting = new Promise(resolve => { enteredWait = resolve })
    const loop = createWorkerLoop({
      runtime: { runOne: async () => ({ status: 'IDLE' }) },
      logger: () => enteredWait(),
      idleStartMs: 60_000,
      idleMaxMs: 60_000
    })
    const controller = new AbortController()
    const running = loop.run({ signal: controller.signal })
    try {
      await waiting
      controller.abort()
      await assertRunResolvesPromptly(running)
    } finally {
      await loop.stop()
      await running
    }
  })
})
