// @req NFR-008 — owner-facing pages keep developer identifiers in a collapsed technical panel.
// @spec SDD-010
// @tested tests/unit/technical-details-panel.test.js
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StatusPill, TechnicalDetails } from '@/components/ui'
import KnowledgeDashboard from '@/modules/knowledge/pipeline-map/KnowledgeDashboard'

globalThis.React = React

const map = {
  summary: { chains: 3, chainsByStatus: { PRODUCTION: 1, CODE_TESTS: 1, DECLARED: 1 }, byKind: { SOURCE: 2, ENTRY: 4, RECIPIENT: 5 } },
}

function outsideDetails(html) {
  return html.replace(/<details[\s\S]*?<\/details>/g, '')
}

describe('TechnicalDetails panel', () => {
  it('is a native details element, closed by default, with the Thai title', () => {
    const html = renderToStaticMarkup(createElement(TechnicalDetails, { items: [['ฟีเจอร์', 'FEAT-020']] }))
    expect(html).toContain('<details')
    expect(html).not.toMatch(/<details[^>]*\sopen/)
    expect(html).toContain('รายละเอียดทางเทคนิค')
    expect(html).toContain('FEAT-020')
  })

  it('StatusPill shows a Thai label while the status key still drives the style', () => {
    const html = renderToStaticMarkup(createElement(StatusPill, { status: 'CONFIG_REQUIRED', label: 'ต้องตั้งค่าก่อนใช้' }))
    expect(html).toContain('ต้องตั้งค่าก่อนใช้')
    expect(html).not.toContain('CONFIG REQUIRED')
  })

  it('the Knowledge dashboard shows no developer ids outside the collapsed panel', () => {
    const html = renderToStaticMarkup(createElement(KnowledgeDashboard, { map }))
    const visible = outsideDetails(html)
    for (const term of ['ADR-', 'MSP', 'Genesis', 'GKS', 'Chains']) expect(visible).not.toContain(term)
    expect(html).toContain('ADR-063, ADR-085')
  })
})
