'use client'

// @req FR-038 — the profile shows the resolved account, language preference, identity link, and session boundary.
// @spec SDD-017, docs/features/FR-038-profile-and-permissions.md
// @tested tests/unit/profile-permission-service.test.js
import { useEffect, useState } from 'react'
import { Link2 } from 'lucide-react'
import { Card, ErrorState, PageHeader, SectionTitle } from '@/components/ui'
import { LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import MfaSecurityCard from '@/modules/identity/ui/MfaSecurityCard'
import LogoutAllCard from '@/modules/identity/ui/LogoutAllCard'
import OwnPinCard from '@/modules/identity/ui/OwnPinCard'

const LANGUAGE_KEY = 'zuri-v2-language'

// Plain-Thai labels for the viewer's role. Unknown values are shown as given
// rather than hidden; the internal person code is deliberately not
// shown on this page — it identifies a row, not a person.
const ROLE_LABELS = { OWNER: 'เจ้าของ', ADMIN: 'ผู้ดูแล', MEMBER: 'สมาชิก' }

export default function ProfilePage() {
  const profile = useFetch('/api/profile')
  const [language, setLanguage] = useState('TH')
  useEffect(() => {
    try { setLanguage(localStorage.getItem(LANGUAGE_KEY) || 'TH') } catch {}
  }, [])
  const changeLanguage = (next) => {
    setLanguage(next)
    try { localStorage.setItem(LANGUAGE_KEY, next) } catch {}
  }
  if (profile.loading) return <LoadingCard />
  if (profile.error) return <ErrorState title="ไม่สามารถโหลดโปรไฟล์ได้" detail={profile.error} retry={profile.reload} />
  const data = profile.data
  const initials = data.principal.displayName.slice(0, 1).toUpperCase()

  return (
    <div>
      <PageHeader eyebrow="บัญชี" title="โปรไฟล์ของฉัน" subtitle="บัญชีที่เข้าสู่ระบบอยู่ การเชื่อมต่อกับ LINE และอุปกรณ์ที่ใช้งานอยู่" />
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <SectionTitle caption="บัญชีที่คุณใช้เข้าสู่ระบบ">บัญชี</SectionTitle>
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--brand-tint)] text-lg font-bold text-[var(--brand-dark)]" aria-hidden>{initials}</span>
            <div><p className="text-sm font-bold">{data.principal.displayName}</p></div>
            <span className="pill pill-planned">{ROLE_LABELS[data.role] || String(data.role || '').replace(/_/g, ' ')}</span>
          </div>
        </Card>
        <Card>
          <SectionTitle caption="บันทึกไว้ในเบราว์เซอร์นี้เท่านั้น">ภาษา</SectionTitle>
          <div className="flex gap-2"><button type="button" className={`btn ${language === 'TH' ? 'btn-primary' : ''}`} onClick={() => changeLanguage('TH')}>ไทย</button><button type="button" className={`btn ${language === 'EN' ? 'btn-primary' : ''}`} onClick={() => changeLanguage('EN')}>English</button></div>
        </Card>
        <Card>
          <SectionTitle caption="ใช้ยืนยันว่าบัญชี LINE เป็นของคุณ ไม่ใช่บัญชีพนักงานแยกต่างหาก">การเชื่อมต่อ LINE</SectionTitle>
          <div className="flex items-center gap-2 text-xs"><Link2 size={16} aria-hidden /> {data.identities.some((identity) => identity.provider === 'LINE') ? 'เชื่อมต่อ LINE แล้ว' : 'ยังไม่ได้เชื่อมต่อ LINE'}</div>
        </Card>
        <LogoutAllCard active={data.session.active} />
        <MfaSecurityCard />
        {/* @req FR-301 */}
        <OwnPinCard personId={data.principal.id} name={data.principal.displayName} />
      </div>
    </div>
  )
}
