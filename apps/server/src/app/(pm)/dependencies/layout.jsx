// @req FR-044 — one distinct, Thai page title per top-level route (the root
// layout's title was the only one, so every tab read the same).
// @spec NFR-008 — metadata only; the page below is a client component.
// @tested tests/unit/route-titles.test.js

export const metadata = { title: 'ความเชื่อมโยงของงาน — Zuri' }

export default function RouteLayout({ children }) {
  return children
}
