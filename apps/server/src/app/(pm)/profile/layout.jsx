// @req FR-038 — a per-page tab title. The page itself is a client component and
// cannot export `metadata`, so this server layout carries it; it renders its
// children untouched and adds no chrome (the BusinessShell comes from the
// parent (pm) layout).
// @spec SDD-017
// @tested tests/unit/entry-page-titles.test.js

export const metadata = { title: 'โปรไฟล์ของฉัน — Zuri' }

export default function Layout({ children }) {
  return children
}
