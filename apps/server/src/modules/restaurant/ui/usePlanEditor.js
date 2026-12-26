'use client'

// @req FR-313, FR-314 — the editor's working copy: undo and redo, autosave of the
//   draft with its version guard, and publish. Nothing here touches the published plan.
// @spec ADR-131 (edits change only a draft; concurrent edits are detected)
// @tested tests/e2e/fr311-restaurant-floor.spec.js

import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '@/modules/project-manager/components/useApi'

const SAVE_DELAY_MS = 700

export function usePlanEditor({ businessId, branchId }) {
  const [state, setState] = useState(null) // { doc, past, future, number }
  const [meta, setMeta] = useState({ versions: [], check: { errors: [], warnings: [] }, publishedVersionId: null })
  const [saving, setSaving] = useState('idle') // idle | dirty | saving | error
  const [error, setError] = useState(null)
  const version = useRef(0)
  const latest = useRef(null)
  const dirty = useRef(false)
  const chain = useRef(Promise.resolve())
  const gestureStart = useRef(null)
  const base = `/api/restaurant/floor-plan`
  const query = `?businessId=${encodeURIComponent(businessId)}&branchId=${encodeURIComponent(branchId)}`
  const where = { businessId, branchId }

  const load = useCallback(async () => {
    const plan = await api(`${base}${query}`)
    setMeta({ versions: plan.versions, check: plan.check ?? { errors: [], warnings: [] }, publishedVersionId: plan.plan?.publishedVersionId ?? null })
    return plan
  }, [query])

  const adopt = (draft) => {
    version.current = draft.version
    latest.current = draft.doc
    dirty.current = false
    setState({ doc: draft.doc, past: [], future: [], number: draft.number })
    setSaving('idle')
  }

  /** Open the existing draft, or start one from the published plan. */
  const open = useCallback(async () => {
    setError(null)
    const plan = await load()
    if (plan.draft) { adopt(plan.draft); return }
    adopt(await api(`${base}/draft`, { method: 'POST', body: where }))
  }, [load])

  const save = useCallback(() => {
    chain.current = chain.current.then(async () => {
      if (!dirty.current) return
      dirty.current = false
      setSaving('saving')
      const saved = await api(`${base}/draft`, { method: 'PUT', body: { ...where, version: version.current, doc: latest.current } })
      version.current = saved.version
      await load()
      setSaving(dirty.current ? 'dirty' : 'idle')
    }).catch((failure) => {
      setError(failure.message)
      setSaving('error')
    })
    return chain.current
  }, [load])

  useEffect(() => {
    if (saving !== 'dirty') return undefined
    const timer = setTimeout(save, SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [saving, state, save])

  const commit = (doc) => {
    latest.current = doc
    dirty.current = true
    setSaving('dirty')
  }

  /** One undoable change. */
  const change = (recipe) => {
    const doc = recipe(latest.current)
    if (doc === latest.current) return
    const before = latest.current
    commit(doc)
    setState((s) => ({ ...s, doc, past: [...s.past.slice(-79), before], future: [] }))
  }

  // A drag changes the document many times and is undone in one step.
  const beginGesture = () => { gestureStart.current = latest.current }
  const drag = (recipe) => {
    const doc = recipe(latest.current)
    latest.current = doc
    setState((s) => ({ ...s, doc }))
  }
  const endGesture = () => {
    const before = gestureStart.current
    gestureStart.current = null
    if (!before || before === latest.current) return
    commit(latest.current)
    setState((s) => ({ ...s, past: [...s.past.slice(-79), before], future: [] }))
  }

  const step = (from, to) => () => {
    if (!state?.[from].length) return
    const doc = state[from].at(-1)
    commit(doc)
    setState({ ...state, doc, [from]: state[from].slice(0, -1), [to]: [...state[to], state.doc] })
  }

  const discard = async () => {
    await chain.current
    await api(`${base}/draft`, { method: 'DELETE', body: { ...where, version: version.current } })
    dirty.current = false
    setState(null)
  }

  const publish = async () => {
    await save()
    const result = await api(`${base}/publish`, { method: 'POST', body: { ...where, version: version.current } })
    setState(null)
    return result
  }

  const restore = async (fromVersionId) => {
    await discard()
    adopt(await api(`${base}/draft`, { method: 'POST', body: { ...where, fromVersionId } }))
    await load()
  }

  return {
    ...meta, doc: state?.doc ?? null, number: state?.number, saving, error, setError,
    canUndo: Boolean(state?.past.length), canRedo: Boolean(state?.future.length),
    open, close: async () => { await save(); setState(null) },
    change, beginGesture, drag, endGesture, undo: step('past', 'future'), redo: step('future', 'past'),
    discard, publish, restore,
    reload: async () => { setError(null); const plan = await load(); if (plan.draft) adopt(plan.draft) },
  }
}
