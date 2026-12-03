'use client'

// @req FR-046, FR-095 — the authenticated Person can revoke every active session from the profile.
// The confirmation is an in-page two-step, not window.confirm(): embedded app
// views never show native dialogs, so a confirm() there silently returns false
// and the button appears to do nothing.
// @spec ADR-124 D5, SEC-018
// @tested tests/unit/logout-all-card.test.js, tests/integration/session-idle-multi-instance.test.js
import { useState } from 'react'
import { Monitor } from 'lucide-react'
import { Card, SectionTitle } from '@/components/ui'

const LOGOUT_ALL_ERROR = 'ออกจากระบบทุกอุปกรณ์ไม่สำเร็จ กรุณาลองอีกครั้ง'
const LOGOUT_ALL_CONFIRMATION = 'ต้องการออกจากระบบทุกอุปกรณ์หรือไม่? อุปกรณ์ทั้งหมดจะต้องเข้าสู่ระบบอีกครั้ง'

export async function logoutAllClientAction({
  fetchImpl = fetch,
  // Confirmation is the caller's job (the card asks in-page before calling this);
  // an optional hook remains for callers that want a final synchronous veto.
  confirm = () => true,
  navigate = (path) => window.location.assign(path),
  onPending = () => {},
  onError = () => {},
} = {}) {
  if (!confirm(LOGOUT_ALL_CONFIRMATION)) return false

  onError('')
  onPending(true)
  try {
    const csrfResponse = await fetchImpl('/api/auth/csrf', { method: 'GET', cache: 'no-store' })
    if (!csrfResponse?.ok) throw new Error('CSRF_UNAVAILABLE')
    const csrf = await csrfResponse.json()
    if (typeof csrf?.token !== 'string' || !csrf.token) throw new Error('CSRF_TOKEN_MISSING')

    const response = await fetchImpl('/api/auth/logout-all', {
      method: 'POST',
      headers: { 'x-csrf-token': csrf.token },
    })
    if (!response?.ok) throw new Error('LOGOUT_ALL_FAILED')

    navigate('/login')
    return true
  } catch {
    onError(LOGOUT_ALL_ERROR)
    return false
  } finally {
    onPending(false)
  }
}

export function LogoutAllButton({ busy, onClick }) {
  return (
    <button type="button" className="btn mt-3" onClick={onClick} disabled={busy}>
      {busy ? 'กำลังออกจากระบบ…' : 'ออกจากระบบทุกอุปกรณ์'}
    </button>
  )
}

export function LogoutAllConfirmPanel({ busy, onConfirm, onCancel }) {
  return (
    <div role="group" aria-labelledby="logout-all-confirm-text" className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
      <p id="logout-all-confirm-text" className="text-xs leading-5">{LOGOUT_ALL_CONFIRMATION}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={onConfirm} disabled={busy}>
          {busy ? 'กำลังออกจากระบบ…' : 'ยืนยันออกจากระบบทุกอุปกรณ์'}
        </button>
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>ยกเลิก</button>
      </div>
    </div>
  )
}

export default function LogoutAllCard({ active = false }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)

  async function logoutEverywhere() {
    const done = await logoutAllClientAction({
      onPending: setBusy,
      onError: setError,
    })
    // On success the page navigates away; on failure the panel closes so the
    // error above the button is what the person sees and they can retry.
    if (!done) setConfirming(false)
  }

  return (
    <Card>
      <SectionTitle caption="การเข้าสู่ระบบที่ยังใช้งานอยู่บนอุปกรณ์นี้">เซสชันที่ใช้งานอยู่</SectionTitle>
      <div className="flex items-center gap-2 text-xs"><Monitor size={16} aria-hidden /> อุปกรณ์นี้ · {active ? 'กำลังเข้าสู่ระบบอยู่' : 'ไม่ได้เข้าสู่ระบบ'}</div>
      {error ? <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-800" role="alert">{error}</p> : null}
      {confirming
        ? <LogoutAllConfirmPanel busy={busy} onConfirm={logoutEverywhere} onCancel={() => setConfirming(false)} />
        : <LogoutAllButton busy={busy} onClick={() => { setError(''); setConfirming(true) }} />}
    </Card>
  )
}
