// @req FR-044, FR-104 — a per-page tab title. The page itself is a client
// component and cannot export `metadata`, so this server layout carries it; it
// renders its children untouched and adds no chrome.
// @spec ADR-015
// @tested tests/unit/entry-page-titles.test.js

export const metadata = { title: 'ตั้งรหัสผ่านใหม่ — Zuri' }

export default function Layout({ children }) {
  return children
}
