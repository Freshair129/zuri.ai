'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'

// @req FR-044 — the entry journey keeps Login outside the BusinessShell.
// @spec ADR-015, SDD-022 — EntryShell owns only the minimal pre-routing surfaces.
// @tested tests/unit/entry-surfaces.test.js
import EntryShell from '@/components/layouts/EntryShell'
// @req FR-046, FR-296 — owner entry creates a server-owned session and explains login limits.
// @spec ADR-017, SDD-024, SEC-008, SEC-026
// @tested tests/unit/fr046-api-ui-contract.test.js, tests/unit/fr046-auth-route.test.js, tests/e2e/fr046-entry-contract.spec.js
import { LOGIN_ERROR_NETWORK, loginErrorMessage } from '@/modules/identity/login-error-copy'
import PasswordField from '@/components/forms/PasswordField'

export default function LoginPage() {
  const router = useRouter()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password, remember }),
      })
      const result = await response.json()
      if (!response.ok) {
        // Only a 401 is a credential failure. A 503 AUTH_UNAVAILABLE means the
        // server cannot mint a session at all, and saying "wrong password" there
        // sends the operator hunting the wrong thing.
        setError(loginErrorMessage(response.status, result))
        return
      }
      router.replace(result.redirect || '/businesses')
      router.refresh()
    } catch {
      setError(LOGIN_ERROR_NETWORK)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <EntryShell backdrop>
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2" aria-label="Zuri">
          <span className="text-lg font-bold tracking-[0.24em]">ZURI</span>
          <span className="h-2 w-2" style={{ background: 'var(--action-primary)' }} aria-hidden="true" />
        </div>
      </div>

      <div className="mt-8">
        <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--action-primary)' }}>
          เข้าสู่ระบบหลังบ้าน
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">เข้าสู่ระบบ Zuri</h1>
        <p className="mt-2 text-sm leading-6 text-muted">ใช้บัญชี Zuri ของคุณเพื่อเข้าถึงพื้นที่ทำงานและการเชื่อมต่อต่าง ๆ</p>
      </div>

      <form action="/api/auth/login" method="post" onSubmit={submit} className="mt-6 space-y-4">
        <label className="block text-xs font-semibold" htmlFor="username">
          อีเมลหรือรหัสบัญชี
          <input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            required
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal outline-none focus:border-[var(--action-primary)]"
          />
        </label>
        <PasswordField
          id="password"
          name="password"
          label="รหัสผ่าน"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* AC-046-15 — this checkbox chooses how long the cookie survives, not
              how long the session is valid for. Unticked is the shorter of the
              two: the cookie dies with the browser. */}
          <label className="flex items-center gap-2 text-xs font-semibold" htmlFor="remember">
            <input
              id="remember"
              name="remember"
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              className="h-4 w-4 accent-[var(--action-primary)]"
            />
            จดจำฉันไว้
          </label>
          {/* Not a self-serve reset: FR-104 states there is deliberately no
              public forgot-password route, because this installation has no mail
              transport. The link goes to the redemption screen, where a code an
              owner handed over out of band is spent. */}
          <Link href="/reset-password" className="text-xs font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--action-primary-active)' }}>
            ลืมรหัสผ่าน?
          </Link>
        </div>

        {error ? <p role="alert" className="text-xs text-[var(--danger)]">{error}</p> : null}

        <button type="submit" disabled={submitting} className="btn btn-primary inline-flex min-h-11 w-full justify-center disabled:cursor-not-allowed disabled:opacity-60">
          {submitting ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ'}
        </button>
      </form>

      {/* FR-104/FR-120 — said where a person gets stuck, not only on the next
          screen: there is no emailed reset link and sign-up addresses are not
          verified, so a forgotten password goes through a person. */}
      <p className="mt-4 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] p-3 text-xs leading-5 text-muted" data-testid="login-reset-note">
        <span className="font-semibold text-[var(--text-primary)]">ลืมรหัสผ่าน?</span>{' '}
        ระบบยังไม่ส่งอีเมลรีเซ็ตรหัสผ่านและไม่ได้ยืนยันอีเมลตอนสมัคร
        ให้ขอรหัสรีเซ็ตจากเจ้าของทีมหรือผู้ดูแลระบบ แล้วกดลิงก์ “ลืมรหัสผ่าน?” ด้านบนเพื่อกรอกรหัสและตั้งรหัสผ่านใหม่
      </p>

      {/* @req FR-120 — the second way out of Login, and the first that leads
          somewhere a person without an account can go. Until FR-120 there was
          no such destination: the only credential writers were the seed and
          FR-107's operator bootstrap. */}
      <p className="mt-5 text-center text-xs text-muted">
        ยังไม่มีบัญชี?{' '}
        <Link href="/signup" className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--action-primary-active)' }}>
          สมัครสมาชิก
        </Link>
      </p>
      <p className="mt-3 text-center text-xs text-muted">Zuri — ระบบปฏิบัติการธุรกิจสำหรับองค์กร</p>
    </EntryShell>
  )
}
