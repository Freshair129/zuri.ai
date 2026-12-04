'use client'

// @req FR-159, FR-160 — shows a Thai label for a Marketing status while the
// stored enum value stays untouched.
// @spec SDD-086 — presentation only.
// @tested tests/unit/marketing-strategy-ui.test.js

import React from 'react'
import { StatusPill } from '@/components/ui'
import { marketingStatusLabelTh } from './marketing-labels-th'

export function PhasePill({ status }) {
  return <StatusPill status={status} label={marketingStatusLabelTh(status)} />
}

export default PhasePill
