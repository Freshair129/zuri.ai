'use client'

// @req FR-301 — enter a new 4 to 6 digit PIN. The value is sent once and never
// read back.
// @spec SDD-115, ADR-127
// @tested tests/e2e/fr301-pos-screen-lock.spec.js

import { useState } from 'react'

const field = 'w-full min-h-[44px] rounded-lg border border-[var(--border)] bg-white px-2 text-sm'
const REFUSALS = {
  PIN_INVALID_FORMAT: 'PIN ต้องเป็นตัวเลข 4 ถึง 6 หลัก',
  PIN_TOO_SIMPLE: 'PIN ง่ายเกินไป เช่น เลขซ้ำหรือเลขเรียง',
  CURRENT_PASSWORD_REQUIRED: 'กรุณาใส่รหัสผ่านปัจจุบัน',
  CURRENT_PASSWORD_INVALID: 'รหัสผ่านปัจจุบันไม่ถูกต้อง',
  PIN_UNAVAILABLE: 'ระบบ PIN ยังไม่พร้อมใช้งาน',
  PIN_TARGET_IS_OWNER: 'ตั้ง PIN ของเจ้าของคนอื่นไม่ได้',
  PIN_SETTER_NOT_OWNER: 'ตั้ง PIN ให้พนักงานได้เฉพาะเจ้าของร้านนี้',
}

export default function PinForm({ businessId, personId, self, name, onSaved, onCancel }) {
  const [pin, setPin] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(event) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/auth/pos-lock/pins', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessId, personId, pin, ...(self ? { currentPassword } : {}) }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) return setError(REFUSALS[data.error] ?? 'บันทึก PIN ไม่สำเร็จ')
      setPin(''); setCurrentPassword('')
      onSaved()
    } catch {
      setError('เชื่อมต่อไม่ได้ ลองอีกครั้ง')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={save} className="mt-2 grid gap-2 rounded-lg bg-[var(--bg)] p-3">
      <label className="text-xs font-semibold">PIN ใหม่ของ {name}
        <input className={field} type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
      </label>
      {self && (
        <label className="text-xs font-semibold">รหัสผ่านปัจจุบัน
          <input className={field} type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
        </label>
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-primary min-h-[44px]" disabled={busy || pin.length < 4}>บันทึก PIN</button>
        <button type="button" className="btn min-h-[44px]" onClick={onCancel}>ยกเลิก</button>
      </div>
    </form>
  )
}
