'use client'

// @req FR-089 — manage Business Teams and Project attachments from the existing Project Team tab.
// @spec BR-018, ADR-037
// @tested tests/unit/project-team-grouping.test.js
import { useState } from 'react'
import { Archive, ChevronDown, Link2, Pencil, Plus, UserMinus, UserPlus, Unlink2 } from 'lucide-react'
import { Card, EmptyState, ErrorState, SectionTitle } from '@/components/ui'
import { api, useFetch } from './useApi'

export function getAvailableTeamsToAttach(businessTeams, attachedTeams) {
  const attachedIds = new Set(
    (Array.isArray(attachedTeams) ? attachedTeams : []).map((team) => team?.id).filter(Boolean),
  )
  return (Array.isArray(businessTeams) ? businessTeams : []).filter(
    (team) => team?.id && !team.deletedAt && team.manageable === true && !attachedIds.has(team.id),
  )
}

export function getAvailablePeopleForTeam(projectMembers, teamMembers) {
  const alreadyInTeam = new Set(
    (Array.isArray(teamMembers) ? teamMembers : []).map((member) => member?.personId).filter(Boolean),
  )
  const people = new Map()
  for (const member of Array.isArray(projectMembers) ? projectMembers : []) {
    const personId = member?.personId ?? member?.person?.id
    if (!personId || !member?.person || alreadyInTeam.has(personId) || people.has(personId)) continue
    people.set(personId, member.person)
  }
  return [...people.values()]
}

function ActionError({ error, clear }) {
  if (!error) return null
  return <ErrorState detail={error} retry={clear} />
}

export default function ProjectTeamGrouping({ projectId, businessId, projectMembers = [] }) {
  const businessScope = businessId ?? 'no-business'
  const attached = useFetch(
    `/api/projects/${projectId}/teams`,
    [projectId],
    projectId,
  )
  const business = useFetch(
    businessId ? `/api/teams?businessId=${encodeURIComponent(businessId)}` : null,
    [businessId],
    businessScope,
  )
  const attachedCurrent = attached.requestKey === projectId
  const attachedState = attachedCurrent
    ? attached
    : { data: null, loading: true, error: null, errorStatus: null, reload: attached.reload }
  const businessCurrent = business.requestKey === businessScope
  const businessState = businessCurrent
    ? business
    : { data: null, loading: true, error: null, reload: business.reload }

  const [expandedTeamId, setExpandedTeamId] = useState(null)
  const detailScope = expandedTeamId ?? ''
  const detail = useFetch(
    expandedTeamId ? `/api/teams/${expandedTeamId}` : null,
    [expandedTeamId],
    detailScope,
  )
  const currentDetail = detail.requestKey === detailScope
    ? detail
    : { data: null, loading: Boolean(expandedTeamId), error: null, reload: detail.reload }

  const [attachTeamId, setAttachTeamId] = useState('')
  const [newTeamName, setNewTeamName] = useState('')
  const [editingTeamId, setEditingTeamId] = useState(null)
  const [renameValue, setRenameValue] = useState('')
  const [personId, setPersonId] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState(null)

  const manageable = attachedState.data?.manageable === true
  const attachedTeams = Array.isArray(attachedState.data?.teams) ? attachedState.data.teams : []
  const businessTeams = Array.isArray(businessState.data) ? businessState.data : []
  const availableTeams = getAvailableTeamsToAttach(businessTeams, attachedTeams)
  const memberCountByTeam = new Map(businessTeams.map((team) => [team.id, team.memberCount]))

  const reloadAffectedLists = async ({ reloadDetail = true } = {}) => {
    const pending = [attached.reload(), business.reload()]
    if (reloadDetail && expandedTeamId) pending.push(detail.reload())
    await Promise.all(pending)
  }

  const mutate = async (request, { onSuccess, reloadDetail = true } = {}) => {
    setBusy(true)
    setActionError(null)
    try {
      await request()
      onSuccess?.()
      await reloadAffectedLists({ reloadDetail })
    } catch (error) {
      setActionError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const toggleExpanded = (teamId) => {
    setExpandedTeamId((current) => current === teamId ? null : teamId)
    setPersonId('')
    setEditingTeamId(null)
  }

  return (
    <div className="mt-4 space-y-4">
      <ActionError error={actionError} clear={() => setActionError(null)} />
      <Card>
        <SectionTitle caption="กลุ่มคนที่ทำงานร่วมกันในโปรเจกต์นี้">ทีมที่ดูแลโปรเจกต์นี้</SectionTitle>
        {!businessId && attachedState.loading ? (
          <p className="py-2 text-xs text-muted" role="status">กำลังตรวจสอบการเชื่อมทีม…</p>
        ) : !businessId && attachedState.errorStatus === 404 ? (
          <p className="text-xs text-muted">ส่วนนี้ใช้ไม่ได้กับโปรเจกต์ที่ใช้ร่วมกัน</p>
        ) : !businessId ? (
          attachedState.error
            ? <ErrorState detail={attachedState.error} retry={attachedState.reload} />
            : <p className="text-xs text-muted">ส่วนนี้ใช้ไม่ได้กับโปรเจกต์ที่ใช้ร่วมกัน</p>
        ) : attachedState.error ? (
          <ErrorState detail={attachedState.error} retry={attachedState.reload} />
        ) : attachedState.loading || businessState.loading ? (
          <p className="py-2 text-xs text-muted" role="status">กำลังโหลดรายชื่อทีม…</p>
        ) : (
          <>
            {businessState.error && <ErrorState title="โหลดจำนวนสมาชิกทีมไม่สำเร็จ" detail={businessState.error} retry={businessState.reload} />}
            {attachedTeams.length === 0 ? (
              <EmptyState title="ยังไม่มีทีมที่เชื่อมกับโปรเจกต์นี้" hint="ทีมของธุรกิจสามารถเชื่อมกับโปรเจกต์ได้เมื่อพร้อม" />
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {attachedTeams.map((team) => (
                  <div key={team.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{team.name}</p>
                      <p className="text-[11px] text-muted">{team.code} · สมาชิก {memberCountByTeam.get(team.id) ?? '—'} คน</p>
                    </div>
                    {manageable && (
                      <button
                        type="button"
                        className="btn flex items-center gap-1 px-2 py-1 text-[11px]"
                        aria-label={`ถอดทีม ${team.name} ออกจากโปรเจกต์`}
                        disabled={busy}
                        onClick={() => mutate(() => api(`/api/projects/${projectId}/teams`, { method: 'DELETE', body: { teamId: team.id } }))}
                      >
                        <Unlink2 size={14} aria-hidden /> ถอดทีม
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {manageable && (
              <form
                className="mt-4 flex flex-col gap-2 border-t border-[var(--border)] pt-4 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (!attachTeamId) return
                  mutate(() => api(`/api/projects/${projectId}/teams`, { method: 'POST', body: { teamId: attachTeamId } }), {
                    onSuccess: () => setAttachTeamId(''),
                  })
                }}
              >
                <select
                  className="input min-w-0 flex-1"
                  aria-label="เลือกทีมที่จะเชื่อมกับโปรเจกต์นี้"
                  value={attachTeamId}
                  onChange={(event) => setAttachTeamId(event.target.value)}
                >
                  <option value="">{availableTeams.length ? 'เลือกทีมของธุรกิจ' : 'ไม่มีทีมที่ยังไม่ได้เชื่อม'}</option>
                  {availableTeams.map((team) => <option key={team.id} value={team.id}>{team.name} · {team.code}</option>)}
                </select>
                <button type="submit" className="btn btn-primary flex items-center justify-center gap-1" disabled={busy || !attachTeamId} aria-label="เชื่อมทีมกับโปรเจกต์">
                  <Link2 size={14} aria-hidden /> เชื่อมทีม
                </button>
              </form>
            )}
          </>
        )}
        <p className="mt-4 border-t border-[var(--border)] pt-3 text-[11px] text-muted">ทีมเป็นการจัดกลุ่ม ไม่ได้ให้สิทธิ์เข้าถึง</p>
      </Card>

      {businessId && manageable && (
        <Card>
          <SectionTitle caption="จัดการกลุ่มบุคลากรของธุรกิจ">ทีมของธุรกิจ</SectionTitle>
          {businessState.error ? (
            <ErrorState detail={businessState.error} retry={businessState.reload} />
          ) : businessState.loading ? (
            <p className="py-2 text-xs text-muted" role="status">กำลังโหลดทีมของธุรกิจ…</p>
          ) : (
            <>
              <form
                className="mb-4 flex flex-col gap-2 border-b border-[var(--border)] pb-4 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault()
                  const name = newTeamName.trim()
                  if (!name) return
                  mutate(() => api('/api/teams', { method: 'POST', body: { businessId, name } }), {
                    onSuccess: () => setNewTeamName(''),
                  })
                }}
              >
                <input
                  className="input min-w-0 flex-1"
                  aria-label="ชื่อทีมใหม่"
                  placeholder="ชื่อทีมใหม่"
                  value={newTeamName}
                  onChange={(event) => setNewTeamName(event.target.value)}
                  required
                />
                <button type="submit" className="btn btn-primary flex items-center justify-center gap-1" disabled={busy || !newTeamName.trim()} aria-label="สร้างทีม">
                  <Plus size={14} aria-hidden /> สร้างทีม
                </button>
              </form>
              {businessTeams.length === 0 ? (
                <EmptyState title="ยังไม่มีทีมของธุรกิจนี้" hint="สร้างทีมเพื่อจัดกลุ่มคนที่ทำงานร่วมกัน" />
              ) : (
                <div className="space-y-3">
                  {businessTeams.map((team) => {
                    const rowManageable = team.manageable === true
                    const expanded = expandedTeamId === team.id
                    const details = expanded ? currentDetail.data : null
                    const canManageDetails = rowManageable && details?.manageable === true
                    const people = details ? getAvailablePeopleForTeam(projectMembers, details.members) : []
                    return (
                      <section key={team.id} className="rounded-xl border border-[var(--border)] px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
                            aria-label={`ดูสมาชิกทีม ${team.name}`}
                            aria-expanded={expanded}
                            aria-controls={`team-members-${team.id}`}
                            onClick={() => toggleExpanded(team.id)}
                          >
                            <ChevronDown size={15} className={expanded ? 'rotate-180 transition-transform' : 'transition-transform'} aria-hidden />
                            <span className="truncate text-sm font-semibold">{team.name}</span>
                            <span className="text-[11px] text-muted">{team.memberCount} คน</span>
                          </button>
                          {rowManageable && (editingTeamId === team.id ? (
                            <form
                              className="flex items-center gap-2"
                              onSubmit={(event) => {
                                event.preventDefault()
                                const name = renameValue.trim()
                                if (!name) return
                                mutate(() => api(`/api/teams/${team.id}`, { method: 'PATCH', body: { name } }), {
                                  onSuccess: () => setEditingTeamId(null),
                                })
                              }}
                            >
                              <input
                                className="input !w-40 py-1 text-xs"
                                aria-label={`ชื่อใหม่ของทีม ${team.name}`}
                                value={renameValue}
                                onChange={(event) => setRenameValue(event.target.value)}
                                required
                              />
                              <button type="submit" className="btn btn-primary px-2 py-1 text-[11px]" aria-label={`บันทึกชื่อทีม ${team.name}`} disabled={busy || !renameValue.trim()}>บันทึก</button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              className="btn flex items-center gap-1 px-2 py-1 text-[11px]"
                              aria-label={`เปลี่ยนชื่อทีม ${team.name}`}
                              disabled={busy}
                              onClick={() => {
                                setEditingTeamId(team.id)
                                setRenameValue(team.name)
                              }}
                            >
                              <Pencil size={13} aria-hidden /> เปลี่ยนชื่อ
                            </button>
                          ))}
                          {rowManageable && (
                            <button
                              type="button"
                              className="btn flex items-center gap-1 px-2 py-1 text-[11px]"
                              aria-label={`เก็บทีม ${team.name} เข้าคลัง`}
                              disabled={busy}
                              onClick={() => {
                                if (!window.confirm(`เก็บทีม “${team.name}” เข้าคลังหรือไม่?`)) return
                                mutate(() => api(`/api/teams/${team.id}`, { method: 'DELETE' }), {
                                  reloadDetail: false,
                                  onSuccess: () => {
                                    setEditingTeamId(null)
                                    if (expandedTeamId === team.id) setExpandedTeamId(null)
                                  },
                                })
                              }}
                            >
                              <Archive size={13} aria-hidden /> เก็บเข้าคลัง
                            </button>
                          )}
                        </div>

                        {expanded && (
                          <div id={`team-members-${team.id}`} className="border-t border-[var(--border)] pt-3">
                            {currentDetail.error ? (
                              <ErrorState detail={currentDetail.error} retry={currentDetail.reload} />
                            ) : currentDetail.loading || !details ? (
                              <p className="py-2 text-xs text-muted" role="status">กำลังโหลดสมาชิกทีม…</p>
                            ) : (
                              <>
                                {details.members.length === 0 ? (
                                  <EmptyState title="ยังไม่มีสมาชิกในทีมนี้" />
                                ) : (
                                  <div className="divide-y divide-[var(--border)]">
                                    {details.members.map((member) => (
                                      <div key={member.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                                        <div className="min-w-0 flex-1">
                                          <p className="truncate text-xs font-semibold">{member.person.displayName}</p>
                                          <p className="text-[10px] text-muted">{member.person.code}</p>
                                        </div>
                                        {canManageDetails && (
                                          <button
                                            type="button"
                                            className="btn px-2 py-1 text-[11px]"
                                            aria-label={`นำ ${member.person.displayName} ออกจากทีม ${team.name}`}
                                            disabled={busy}
                                            onClick={() => mutate(() => api(`/api/teams/${team.id}/members`, { method: 'DELETE', body: { personId: member.personId } }))}
                                          >
                                            <UserMinus size={14} aria-hidden />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {canManageDetails && (
                                  people.length ? (
                                    <form
                                      className="mt-3 flex flex-col gap-2 border-t border-[var(--border)] pt-3 sm:flex-row"
                                      onSubmit={(event) => {
                                        event.preventDefault()
                                        if (!personId) return
                                        mutate(() => api(`/api/teams/${team.id}/members`, { method: 'POST', body: { personId } }), {
                                          onSuccess: () => setPersonId(''),
                                        })
                                      }}
                                    >
                                      <select
                                        className="input min-w-0 flex-1"
                                        aria-label={`เลือกคนที่จะเพิ่มเข้าทีม ${team.name}`}
                                        value={personId}
                                        onChange={(event) => setPersonId(event.target.value)}
                                      >
                                        <option value="">เลือกคนที่จะเพิ่ม</option>
                                        {people.map((person) => <option key={person.id} value={person.id}>{person.displayName} · {person.code}</option>)}
                                      </select>
                                      <button type="submit" className="btn btn-primary flex items-center justify-center gap-1" aria-label={`เพิ่มคนเข้าทีม ${team.name}`} disabled={busy || !personId}>
                                        <UserPlus size={14} aria-hidden /> เพิ่มคน
                                      </button>
                                    </form>
                                  ) : (
                                    <p className="mt-3 border-t border-[var(--border)] pt-3 text-[11px] text-muted">ไม่มีคนในขอบเขตของโปรเจกต์ที่เพิ่มเข้าทีมนี้ได้</p>
                                  )
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </section>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </Card>
      )}
    </div>
  )
}
