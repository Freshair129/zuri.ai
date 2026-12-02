import './globals.css'
import { ScopeProvider } from '@/context/ScopeContext'
import { resolvePublicBaseUrl } from '@/lib/public-base-url'

// @req FR-044 — keep entry and business-routing surfaces outside the BusinessShell.
// @spec ADR-015, SDD-022 — AppShell is mounted only by the protected PM layout.
// @tested tests/unit/entry-routing-boundary.test.js
// @req FR-142 — the public origin comes from PUBLIC_BASE_URL (ADR-058), never a
//   platform hostname; NEXT_PUBLIC_APP_URL stays as the build-time alias.

export const metadata = {
  metadataBase: new URL(resolvePublicBaseUrl()),
  title: 'Zuri — เห็นภาพรวมธุรกิจ ขับเคลื่อนอย่างชัดเจน',
  description: 'Zuri ระบบปฏิบัติการธุรกิจที่ใช้ AI ช่วยงาน ให้คุณเห็นภาพรวมทั้งธุรกิจและควบคุมการทำงานได้อย่างชัดเจน',
  icons: {
    icon: [{ url: '/zuri-signal.svg', type: 'image/svg+xml' }],
  },
  openGraph: {
    title: 'Zuri — เห็นภาพรวมธุรกิจ ขับเคลื่อนอย่างชัดเจน',
    description: 'ระบบปฏิบัติการธุรกิจเดียวสำหรับงาน ทีม และการตัดสินใจ',
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Zuri operational signal map' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Zuri — เห็นภาพรวมธุรกิจ ขับเคลื่อนอย่างชัดเจน',
    description: 'ระบบปฏิบัติการธุรกิจเดียวสำหรับงาน ทีม และการตัดสินใจ',
    images: ['/og.png'],
  },
}

export default function RootLayout({ children }) {
  return (
    <html lang="th">
      <body>
        <ScopeProvider>{children}</ScopeProvider>
      </body>
    </html>
  )
}
