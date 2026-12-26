'use client'

// @req FR-036 — team manager exposes scoped memberships and active assignee load.
// @req FR-089 — Team grouping management is added without changing FR-036 membership authority.
// @spec SDD-015, BR-001, SEC-003, docs/features/FR-036-project-team.md
// @tested tests/unit/project-team-service.test.js
// @tested tests/unit/project-team-grouping.test.js
import { useState } from 'react'
import { useParams } from 'next/navigation'
import { UserMinus, UserPlus } from 'lucide-react'
import { Card, EmptyState, ErrorState, PageHeader, SectionTitle, StatusPill } from '@/components/ui'
import { inactiveState } from '@/modules/identity/member-list-view'
import { api, LoadingCard, useFetch } from '@/modules/project-manager/components/useApi'
import ProjectTeamGrouping from '@/modules/project-manager/components/ProjectTeamGrouping'

function MemberRow({ member, canManage, onRoleChange, onRemove }) {
  // @req FR-038 — a row that gives no access says so instead of showing a role.
  const inactive = inactiveState(member)
  const removeButton = (
    <button type="button" className="btn px-2 py-1 text-[11px]" onClick={() => onRemove(member.id)} aria-label={`นำ ${member.person.displayName} ออก`}>
      <UserMinus size={14} aria-hidden />
    </button>
  )
  return (
    <div className="flex items-center gap-3 border-t border-[var(--border)] py-3 first:border-t-0">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--brand-tint)] text-xs font-bold text-[var(--brand-dark)]" aria-hidden>
        {member.person.displayName.slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-bold">{member.person.displayName}</p>
        <p className="truncate text-[10px] text-muted">{member.person.code}{member.person.email ? ` · ${member.person.email}` : ''}</p>
      </div>
      <span className="hidden text-[11px] text-muted sm:block">งานที่กำลังทำ {member.activeWorkItems} รายการ</span>
      {inactive ? (
        <>
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-muted">{inactive.label}</span>
          {/* Removing revokes the grant; a revoked one has nothing left to revoke. */}
          {canManage && member.mutable && member.accessState !== 'REVOKED' && removeButton}
        </>
      ) : canManage && member.mutable ? (
        <>
          <select
            className="input !w-auto shrink-0 py-1 text-[11px]"
            value={member.role}
            aria-label={`บทบาทของ ${member.person.displayName}`}
            onChange={(event) => onRoleChange(member.id, event.target.value)}
          >
            <option value="OWNER">เจ้าของ</option>
            <option value="MEMBER">สมาชิก</option>
          </select>
          {removeButton}
        </>
      ) : (
        <StatusPill status={member.role} />
      )}
    </div>
  )
}

export default function ProjectTeamPage() {
  const { projectId } = useParams()
  const project = useFetch(`/api/projects/${projectId}`)
  const team = useFetch(`/api/projects/${projectId}/team`)
  const [personId, setPersonId] = useState('')
  const [role, setRole] = useState('MEMBER')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  if (project.loading || team.loading) return <LoadingCard />
  if (project.error) return <ErrorState detail={project.error} retry={project.reload} />
  if (team.error) return <ErrorState detail={team.error} retry={team.reload} />

  const refresh = () => {
    project.reload()
    team.reload()
  }
  const mutate = async (request) => {
    setBusy(true)
    setError(null)
    try {
      await request()
      refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const data = team.data
  const mutable = Boolean(data.businessId ?? data.workspace?.businessId)
  // The server computes this with the same predicate its write paths assert, so a
  // MEMBER is never shown a role picker or an add form that would only be refused.
  const canManage = mutable && Boolean(data.canManage)

  return (
    <div>
      <PageHeader
        eyebrow={project.data?.code || 'โปรเจกต์'}
        title="ทีม"
        subtitle={canManage ? 'คนที่เข้าถึงธุรกิจนี้ได้ และงานที่ได้รับมอบหมายอยู่' : mutable ? 'คนที่เข้าถึงธุรกิจนี้ได้ ดูได้อย่างเดียว — เฉพาะเจ้าของธุรกิจที่แก้ไขทีมได้' : 'สมาชิกโปรเจกต์ระดับกลุ่มใช้ร่วมทั้งองค์กร และดูได้อย่างเดียวที่นี่'}
      />
      {error && <ErrorState detail={error} retry={() => setError(null)} />}
      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <SectionTitle caption="สมาชิกในขอบเขตธุรกิจของโปรเจกต์นี้">สมาชิก</SectionTitle>
          {data.members.length === 0 ? (
            <EmptyState title="ยังไม่มีสมาชิกทีม" hint="เพิ่มคนที่มีอยู่แล้วเข้าทีมของธุรกิจ" />
          ) : (
            data.members.map((member) => (
              <MemberRow
                key={member.id}
                member={member}
                canManage={canManage}
                onRoleChange={(membershipId, nextRole) => mutate(() => api(`/api/projects/${projectId}/team`, { method: 'PATCH', body: { membershipId, role: nextRole } }))}
                onRemove={(membershipId) => mutate(() => api(`/api/projects/${projectId}/team`, { method: 'DELETE', body: { membershipId } }))}
              />
            ))
          )}
        </Card>
        <Card>
          <SectionTitle caption={canManage ? 'เพิ่มสมาชิกระดับธุรกิจและบันทึกประวัติการแก้ไข' : mutable ? 'เฉพาะเจ้าของธุรกิจที่เพิ่มสมาชิกได้' : 'ต้องมีระบบสมาชิกเฉพาะโปรเจกต์ก่อน จึงจะแก้ไขในขอบเขตนี้ได้'}>
            เพิ่มสมาชิกทีม
          </SectionTitle>
          {canManage ? (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault()
                mutate(async () => {
                  await api(`/api/projects/${projectId}/team`, { method: 'POST', body: { personId, role } })
                  setPersonId('')
                  setRole('MEMBER')
                })
              }}
            >
              <select className="input" value={personId} onChange={(event) => setPersonId(event.target.value)} aria-label="คนที่จะเพิ่ม">
                <option value="">เลือกคน</option>
                {data.availablePeople.map((person) => <option key={person.id} value={person.id}>{person.displayName} · {person.code}</option>)}
              </select>
              <select className="input" value={role} onChange={(event) => setRole(event.target.value)} aria-label="บทบาท">
                <option value="OWNER">เจ้าของ</option>
                <option value="MEMBER">สมาชิก</option>
              </select>
              <button type="submit" className="btn btn-primary flex items-center gap-1" disabled={busy || !personId}>
                <UserPlus size={14} aria-hidden /> เพิ่มสมาชิก
              </button>
            </form>
          ) : (
            <p className="text-xs text-muted">{mutable ? 'ขอให้เจ้าของธุรกิจเป็นผู้เพิ่มสมาชิกหรือเปลี่ยนบทบาท' : 'เพื่อไม่ให้แก้สิทธิ์ระดับองค์กรจากหน้าโปรเจกต์เดียว'}</p>
          )}
        </Card>
      </div>
      <ProjectTeamGrouping
        projectId={projectId}
        businessId={data.businessId ?? data.workspace?.businessId ?? null}
        projectMembers={data.members}
      />
    </div>
  )
}
