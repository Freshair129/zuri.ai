'use client'

// @req FR-066 — Profile setup (ตั้งค่าโปรไฟล์): the first user-facing step
// after a local identity/session exists, before any Business or Project
// creation prompt (AC-066.1). Completing it routes onward by the server's
// nextStep answer — Waiting Room, Workspace Home, or Business Routing.
// @req FR-122 — and what it asks for: given name, family name and telephone
// number, all required. Display name is optional in the form because the
// server composes it from the two names when it is left blank — asking for it
// as a third required field would be asking the same person for their own name
// twice. The required marks here are a courtesy; the enforcement is the
// service's, which is the half a disabled button cannot be trusted for.
// @req FR-122 — phone stays REQUIRED. Decision (2026-12-03, demo hardening):
// `completeProfile` throws PHONE_REQUIRED, its unit and integration tests and
// the e2e flows assert it, and FR-122 states it; making it optional would be a
// requirement change, not a presentation fix. What changed is the form: the
// number is now checked as a Thai number before submit, the missing fields are
// named inline instead of leaving a silently greyed button, and the stored text
// is still exactly what the person typed (normalising is display-only).
// @spec ADR-027 D1/D8, BR-016, SDD-038
// @tested tests/unit/workspace-onboarding-routes.test.js
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Card, ErrorState, PageHeader } from '@/components/ui'
import BusinessRoutingShell from '@/components/layouts/BusinessRoutingShell'
import { LoadingCard, api, useFetch } from '@/modules/project-manager/components/useApi'
import { onboardingPathFor } from '@/modules/identity/onboarding-steps'
import { classifyViewerFailure, SESSION_UNAVAILABLE_DETAIL_TH, SESSION_UNAVAILABLE_TITLE_TH } from '@/lib/viewer-failure'
import { describeOnboardingError } from '@/modules/identity/onboarding-error-copy'
import { validateThaiPhone } from '@/modules/identity/thai-phone'
import { suggestNamesFromDisplayName } from '@/modules/identity/profile-name-suggestion'
import OnboardingErrorNote from '@/modules/identity/ui/OnboardingErrorNote'

const FIELD_LABELS = { firstName: 'ชื่อ', lastName: 'นามสกุล', phone: 'เบอร์โทรศัพท์' }

function fieldProblems({ firstName, lastName, phone }) {
  const problems = {}
  if (!firstName.trim()) problems.firstName = 'กรุณากรอกชื่อ'
  if (!lastName.trim()) problems.lastName = 'กรุณากรอกนามสกุล'
  const phoneResult = validateThaiPhone(phone)
  if (!phoneResult.ok) problems.phone = phoneResult.message
  return problems
}

export default function OnboardingProfilePage() {
  const router = useRouter()
  const state = useFetch('/api/onboarding/state')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [attempted, setAttempted] = useState(false)
  // @req FR-046 — SESSION_UNAVAILABLE (session store outage) is kept apart
  // from AUTH_REQUIRED (no valid session) so an outage never bounces an
  // already-logged-in person to /login (D1-entry-layers-09).
  const viewerFailure = classifyViewerFailure({ body: state.error })

  useEffect(() => {
    if (viewerFailure === 'AUTH_REQUIRED') {
      router.replace('/login')
    }
  }, [viewerFailure, router])

  useEffect(() => {
    if (state.data?.profile) {
      setDisplayName((current) => current || state.data.profile.displayName || '')
      setEmail((current) => current || state.data.profile.email || '')
      // Saved names win; only an untouched profile gets the signup-name guess.
      const suggested = state.data.profile.firstName || state.data.profile.lastName
        ? { firstName: '', lastName: '' }
        : suggestNamesFromDisplayName(state.data.profile.displayName)
      setFirstName((current) => current || state.data.profile.firstName || suggested.firstName)
      setLastName((current) => current || state.data.profile.lastName || suggested.lastName)
      setPhone((current) => current || state.data.profile.phone || '')
    }
  }, [state.data])

  if (state.loading || viewerFailure === 'AUTH_REQUIRED') return <LoadingCard />
  if (viewerFailure === 'SESSION_UNAVAILABLE') {
    return <ErrorState title={SESSION_UNAVAILABLE_TITLE_TH} detail={SESSION_UNAVAILABLE_DETAIL_TH} retry={state.reload} />
  }
  if (state.error) {
    return <ErrorState title="ไม่สามารถโหลดข้อมูลโปรไฟล์" detail={state.error} retry={state.reload} />
  }

  const problems = fieldProblems({ firstName, lastName, phone })
  const missing = Object.keys(problems)
  const showProblem = (field) => (attempted ? problems[field] : undefined)

  const save = async (event) => {
    event.preventDefault()
    setAttempted(true)
    if (missing.length > 0) {
      // Say what is wrong and put the cursor there, instead of a dead button.
      document.getElementById(`profile-${missing[0]}`)?.focus()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await api('/api/onboarding/profile', {
        method: 'POST',
        body: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          phone: phone.trim(),
          // Omitted rather than sent empty when untouched: the contract makes it
          // optional so the server can compose it, and "" would fail min(1).
          ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
          ...(email.trim() ? { email: email.trim() } : {}),
        },
      })
      const next = await api('/api/onboarding/state')
      router.replace(onboardingPathFor(next.nextStep))
    } catch (err) {
      setError(describeOnboardingError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BusinessRoutingShell>
      <PageHeader
        eyebrow="เริ่มต้นใช้งาน"
        title="ตั้งค่าโปรไฟล์"
        subtitle="บอกให้เรารู้ว่าคุณคือใครก่อน — ยังไม่ต้องสร้างองค์กร ธุรกิจ หรือโปรเจกต์ใด ๆ"
      />
      <Card className="max-w-xl p-5">
        <form onSubmit={save} noValidate className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1 text-sm">
              <label className="font-semibold" htmlFor="profile-firstName">ชื่อ *</label>
              <input
                id="profile-firstName"
                className="input"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="วรรณภา"
                autoComplete="given-name"
                aria-required="true"
                aria-invalid={showProblem('firstName') ? 'true' : undefined}
                aria-describedby={showProblem('firstName') ? 'profile-firstName-error' : undefined}
                maxLength={100}
              />
              {showProblem('firstName') ? <span id="profile-firstName-error" className="text-xs text-[var(--danger,#b91c1c)]">{problems.firstName}</span> : null}
            </div>
            <div className="grid gap-1 text-sm">
              <label className="font-semibold" htmlFor="profile-lastName">นามสกุล *</label>
              <input
                id="profile-lastName"
                className="input"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="ใจดี"
                autoComplete="family-name"
                aria-required="true"
                aria-invalid={showProblem('lastName') ? 'true' : undefined}
                aria-describedby={showProblem('lastName') ? 'profile-lastName-error' : undefined}
                maxLength={100}
              />
              {showProblem('lastName') ? <span id="profile-lastName-error" className="text-xs text-[var(--danger,#b91c1c)]">{problems.lastName}</span> : null}
            </div>
          </div>
          <div className="grid gap-1 text-sm">
            <label className="font-semibold" htmlFor="profile-phone">เบอร์โทรศัพท์ *</label>
            <input
              id="profile-phone"
              className="input"
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="08x-xxx-xxxx"
              autoComplete="tel"
              aria-required="true"
              aria-invalid={showProblem('phone') ? 'true' : undefined}
              aria-describedby={showProblem('phone') ? 'profile-phone-error' : 'profile-phone-hint'}
              maxLength={32}
            />
            {showProblem('phone')
              ? <span id="profile-phone-error" className="text-xs text-[var(--danger,#b91c1c)]">{problems.phone}</span>
              : <span id="profile-phone-hint" className="text-xs text-muted">เบอร์มือถือหรือเบอร์บ้านในประเทศไทย เช่น 081-234-5678 หรือ +66 81 234 5678</span>}
          </div>
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">ชื่อที่แสดง (ไม่บังคับ)</span>
            <input
              className="input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={firstName.trim() || lastName.trim() ? `${firstName.trim()} ${lastName.trim()}`.trim() : 'เช่น วรรณภา ใจดี'}
              autoComplete="nickname"
              maxLength={200}
            />
            <span className="text-xs text-muted">เว้นว่างได้ ระบบจะใช้ชื่อกับนามสกุลข้างบน</span>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">อีเมล (ไม่บังคับ)</span>
            <input
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              maxLength={320}
            />
          </label>
          {error ? <OnboardingErrorNote prefix="บันทึกไม่สำเร็จ" message={error.message} technical={error.technical} /> : null}
          <div className="grid gap-2">
            {/* Replaces the silently greyed-out button: the button stays usable
                and this line names exactly what is still missing or wrong. */}
            {missing.length > 0 ? (
              <p className="text-xs text-muted" role="status" data-testid="profile-missing-hint">
                ยังต้องกรอกให้ครบ: {missing.map((field) => FIELD_LABELS[field]).join(', ')}
              </p>
            ) : null}
            <div>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? 'กำลังบันทึก…' : 'บันทึกโปรไฟล์'}
              </button>
            </div>
          </div>
        </form>
      </Card>
    </BusinessRoutingShell>
  )
}
