// @req FR-066 — a per-page tab title for every /onboarding/* step. The pages are
// client components and cannot export `metadata`, so this server layout carries
// it; it renders its children untouched and adds no chrome.
// @spec ADR-027
// @tested tests/unit/entry-page-titles.test.js

export const metadata = { title: 'ตั้งค่าโปรไฟล์ — Zuri' }

export default function Layout({ children }) {
  return children
}
