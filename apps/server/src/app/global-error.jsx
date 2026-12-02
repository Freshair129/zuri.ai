'use client'

// @req FR-044 — last-resort boundary when the root layout itself fails. It
//   replaces the layout, so it brings its own <html>/<body>, uses inline styles
//   (globals.css may not have loaded) and plain anchors (the router may be dead).
// @spec ADR-015, SDD-022
// @tested tests/unit/error-pages.test.js
export default function GlobalError({ error, reset }) {
  const digest = typeof error?.digest === 'string' ? error.digest : ''
  const button = { padding: '10px 18px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontSize: 14, textDecoration: 'none', cursor: 'pointer' }
  return (
    <html lang="th">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#f8fafc', color: '#0f172a' }}>
        <main style={{ maxWidth: 440, margin: '0 auto', padding: '15vh 24px' }}>
          <h1 style={{ fontSize: 24, margin: '0 0 8px' }}>ขออภัย ระบบขัดข้องชั่วคราว</h1>
          <p style={{ fontSize: 14, lineHeight: 1.7, color: '#475569' }}>
            เกิดข้อผิดพลาดที่ไม่คาดคิด กรุณาลองใหม่อีกครั้ง หากยังพบปัญหาให้ติดต่อผู้ดูแลระบบ
          </p>
          {digest ? <p style={{ fontSize: 12, color: '#64748b' }}>รหัสอ้างอิง: {digest}</p> : null}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 24 }}>
            <button type="button" onClick={() => reset()} style={{ ...button, background: '#0f172a', color: '#fff', borderColor: '#0f172a' }}>ลองใหม่อีกครั้ง</button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the router may be unusable here */}
            <a href="/" style={button}>กลับหน้าหลัก</a>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/login" style={button}>เข้าสู่ระบบ</a>
          </div>
        </main>
      </body>
    </html>
  )
}
