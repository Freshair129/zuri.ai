// @req FR-066 — a per-page tab title. The page itself is a client component and
// cannot export `metadata`, so this server layout carries it; it renders its
// children untouched and adds no chrome.
// @spec ADR-027
// @tested tests/unit/entry-page-titles.test.js

export const metadata = { title: 'ห้องรอคำเชิญ — Zuri' }

export default function Layout({ children }) {
  return children
}
