// @req FR-146, FR-021, FR-061 — LINE Studio Enterprise Team & RBAC
// @spec SDD-060, SDD-061 — Live Team Directory & Workspace Invites
// @req FR-067 — the invite modal speaks the real POST /api/workspace-invites
// contract (portfolioId, role from the invite enum, optional invitedEmail) via
// buildMintRequest, checks the response, and shows the one-time hand-over box.
// @tested tests/unit/workspace-collaboration-view.test.js
"use client";

import React, { useState, useEffect } from "react";
import { useScope } from "@/context/ScopeContext";
import { api } from "@/modules/project-manager/components/useApi";
import {
  BUSINESS_MEMBER_ADD_PATH,
  DEFAULT_INVITE_ROLE,
  INVITE_HANDOFF_TH,
  MINTABLE_ROLE_OPTIONS,
  buildMintRequest,
  buildRosterMembers,
  describeMintResult,
  describeRefusal,
  rosterPath
} from "@/modules/identity/workspace-collaboration-view";
import {
  Users,
  UserPlus,
  Shield,
  Mail,
  Check,
  X,
  Crown,
  RefreshCw,
  Sparkles
} from "lucide-react";

export default function LineStudioTeam() {
  const scope = useScope();
  // The invite API's "portfolioId" is the top-level Workspace (schema Portfolio).
  const portfolioId = scope?.currentPortfolio?.id || scope?.selection?.portfolioId || "";

  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState(DEFAULT_INVITE_ROLE);
  const [inviting, setInviting] = useState(false);
  const [mintedInvite, setMintedInvite] = useState(null);
  const [copiedField, setCopiedField] = useState(null);
  const [error, setError] = useState("");

  const fetchMembers = async () => {
    setLoading(true);
    try {
      // /api/viewer answers { principal, role, ... } — there is no `user` key. The full
      // roster is owner-only, so a refusal there falls back to the signed-in person.
      const viewer = await api("/api/viewer").catch(() => null);
      const path = rosterPath(portfolioId);
      const roster = path ? await api(path).catch(() => null) : null;
      setMembers(buildRosterMembers({ roster, viewer }));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMembers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [portfolioId]);

  const closeInviteModal = () => {
    setShowInviteModal(false);
    setMintedInvite(null);
    setCopiedField(null);
    setError("");
  };

  const handleSendInvite = async (e) => {
    e.preventDefault();

    const built = buildMintRequest({
      portfolioId,
      role: inviteRole,
      invitedEmail: inviteEmail
    });
    if (built.error) {
      setError(built.error);
      return;
    }

    setInviting(true);
    setError("");
    setMintedInvite(null);
    setCopiedField(null);
    try {
      // api() rejects on any non-2xx response with the server's own message.
      const result = await api(built.request.path, {
        method: built.request.method,
        body: built.request.body
      });
      const minted = describeMintResult(result, {
        origin: typeof window === "undefined" ? "" : window.location.origin
      });
      if (!minted) {
        setError(describeRefusal("MINT", "ระบบไม่ส่งรหัสเชิญกลับมา"));
        return;
      }
      setMintedInvite(minted);
      setInviteEmail("");
    } catch (err) {
      setError(describeRefusal("MINT", err.message));
    } finally {
      setInviting(false);
    }
  };

  const copyText = async (text, field) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
    } catch {
      setCopiedField(null);
      setError("คัดลอกอัตโนมัติไม่สำเร็จ — เลือกข้อความในกล่องแล้วคัดลอกด้วยตนเอง");
    }
  };

  return (
    <div className="space-y-6 pb-12 font-thai">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-6 h-6 text-brand-amber" />
            <span>Team & Permissions ({members.length} สมาชิก)</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            จัดการสิทธิ์การเข้าถึงและทีมนักพัฒนาของ LINE Studio Enterprise
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={fetchMembers}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 text-slate-600 transition-colors"
            title="รีเฟรชข้อมูล"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          <button
            onClick={() => setShowInviteModal(true)}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-brand-amber to-brand-hover hover:opacity-90 text-white text-xs font-semibold transition-all shadow-md shadow-brand-amber/20 flex items-center justify-center gap-2"
          >
            <UserPlus className="w-4 h-4" />
            <span>เชิญสมาชิกใหม่</span>
          </button>
        </div>
      </div>

      {/* Team Members List */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300">
          รายชื่อสมาชิกที่ได้รับสิทธิ์ใน Workspace นี้
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {members.map((member) => (
            <div
              key={member.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/60 dark:hover:bg-slate-850/60 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-brand-amber/20 to-amber-500/30 text-brand-dark flex items-center justify-center font-bold text-sm">
                  {member.name.substring(0, 2).toUpperCase()}
                </div>
                <div>
                  <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>{member.name}</span>
                    {member.role === "OWNER" && <Crown className="w-3.5 h-3.5 text-amber-500" />}
                    {member.note ? <span className="text-[11px] font-normal text-slate-400">({member.note})</span> : null}
                  </h4>
                  <p className="text-xs text-slate-400 flex items-center gap-1">
                    <Mail className="w-3 h-3" />
                    <span>{member.code}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 text-xs">
                <span className={`px-2.5 py-1 rounded-xl text-[10px] font-bold border ${member.roleColor}`}>
                  {member.roleLabel}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Invite Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-brand-amber" />
                <span>เชิญสมาชิกเข้าสู่ LINE Studio</span>
              </h3>
              <button
                onClick={closeInviteModal}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 text-rose-700 text-xs border border-rose-200">
                {error}
              </div>
            )}

            {mintedInvite ? (
              <div className="space-y-3" data-testid="invite-handoff-box">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {INVITE_HANDOFF_TH.title} (บทบาท {mintedInvite.roleLabel})
                </p>
                <p className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs font-semibold" data-testid="invite-handoff-manual-notice">
                  {INVITE_HANDOFF_TH.manualNotice}
                </p>
                <p className="text-xs font-semibold text-rose-600" data-testid="invite-handoff-once-notice">
                  {INVITE_HANDOFF_TH.onceNotice}
                </p>
                {[
                  { field: "link", label: INVITE_HANDOFF_TH.linkLabel, value: mintedInvite.acceptUrl, button: INVITE_HANDOFF_TH.copyLink, testId: "invite-handoff-link" },
                  { field: "token", label: INVITE_HANDOFF_TH.tokenLabel, value: mintedInvite.inviteToken, button: INVITE_HANDOFF_TH.copyToken, testId: "invite-handoff-token" },
                  { field: "message", label: INVITE_HANDOFF_TH.messageLabel, value: mintedInvite.shareText, button: INVITE_HANDOFF_TH.copyMessage, testId: "invite-handoff-message" }
                ].map((item) => (
                  <div key={item.field}>
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">{item.label}</p>
                    <div className="flex items-start gap-2">
                      <pre className="min-w-0 flex-1 select-all whitespace-pre-wrap break-all rounded-lg bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs" data-testid={item.testId}>
                        {item.value}
                      </pre>
                      <button
                        type="button"
                        onClick={() => copyText(item.value, item.field)}
                        className="shrink-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        {copiedField === item.field ? INVITE_HANDOFF_TH.copied : item.button}
                      </button>
                    </div>
                  </div>
                ))}
                <p className="text-xs text-slate-600 dark:text-slate-300" data-testid="invite-handoff-next-step">
                  {INVITE_HANDOFF_TH.nextStep}{" "}
                  <a href={BUSINESS_MEMBER_ADD_PATH} className="font-semibold underline underline-offset-2">
                    {INVITE_HANDOFF_TH.nextStepLink}
                  </a>
                </p>
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={closeInviteModal}
                    className="px-4 py-2 rounded-xl bg-brand-amber hover:bg-brand-hover text-white text-xs font-semibold shadow-sm"
                  >
                    ปิด
                  </button>
                </div>
              </div>
            ) : (
            <form onSubmit={handleSendInvite} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">อีเมลผู้รับเชิญ (ไม่บังคับ — ระบบไม่ส่งอีเมล)</label>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="เช่น name@example.com"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs focus:ring-2 focus:ring-brand-amber/30 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">บทบาทและสิทธิ์ (Role)</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs"
                >
                  {MINTABLE_ROLE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.value} ({option.label})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeInviteModal}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={inviting}
                  className="px-4 py-2 rounded-xl bg-brand-amber hover:bg-brand-hover text-white text-xs font-semibold shadow-sm"
                >
                  {inviting ? "กำลังออกรหัสเชิญ..." : "สร้างลิงก์เชิญ"}
                </button>
              </div>
            </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
