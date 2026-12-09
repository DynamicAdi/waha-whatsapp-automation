"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Ban,
  Flame,
  MessageSquareReply,
  Plus,
  RefreshCw,
  ScrollText,
  Trash2,
} from "lucide-react";

interface SessionHealth {
  id: string;
  sessionName: string;
  wahaStatus: string;
  sentToday: number;
  sentThisWeek: number;
  failedThisWeek: number;
  repliedThisWeek: number;
  failureRatePct: number;
  replyRatePct: number;
  sendWindowStart: string;
  sendWindowEnd: string;
  timezone: string;
  warmup: {
    stage: string;
    label: string;
    dayNumber: number;
    effectiveCap: number;
  };
}

interface CampaignHealth {
  id: string;
  name: string;
  wahaSession: string;
  status: string;
  totalCount: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  repliedCount: number;
  optedOutCount: number;
  notOnWaCount: number;
  failureRatePct: number;
  replyRatePct: number;
  atRisk: boolean;
  riskReasons: string[];
  pauseReason?: string | null;
  createdAt: string;
}

interface ReplyItem {
  id: string;
  phone: string;
  name?: string | null;
  repliedAt: string;
  replyText?: string | null;
  assignedSession?: string | null;
  campaign: {
    id: string;
    name: string;
    wahaSession: string;
  };
}

interface DncEntry {
  id: string;
  number: string;
  sessionName?: string | null;
  reason: string;
  sourceText?: string | null;
  createdAt: string;
}

interface AuditEntry {
  id: string;
  action: string;
  sessionName?: string | null;
  contactNumber?: string | null;
  details?: Record<string, unknown> | null;
  createdAt: string;
}

export default function SafetyHealthPage() {
  const [tab, setTab] = useState<
    "overview" | "replies" | "dnc" | "audit"
  >("overview");
  const [sessions, setSessions] = useState<SessionHealth[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignHealth[]>([]);
  const [replies, setReplies] = useState<ReplyItem[]>([]);
  const [dncList, setDncList] = useState<DncEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const [newDncNumber, setNewDncNumber] = useState("");
  const [newDncReason, setNewDncReason] = useState("MANUAL_OPT_OUT");
  const [dncError, setDncError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    try {
      const tz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : "";
      const res = await fetch(
        `/api/health-dashboard${tz ? `?tz=${encodeURIComponent(tz)}` : ""}`
      );
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions || []);
        setCampaigns(data.campaigns || []);
        setReplies(data.replies || []);
        setDncList(data.dncList || []);
        setAuditLogs(data.auditLogs || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  async function handleAddDnc(e: React.FormEvent) {
    e.preventDefault();
    setDncError(null);
    const res = await fetch("/api/dnc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        number: newDncNumber,
        reason: newDncReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setDncError(data.error || "Failed to add number.");
      return;
    }
    setNewDncNumber("");
    await loadHealth();
  }

  async function handleRemoveDnc(id: string) {
    await fetch(`/api/dnc?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await loadHealth();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
        <div>
          <h1 className="text-lg font-bold text-neutral-900 dark:text-white">
            Safety, Campaign Health &amp; Replies
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Monitor risk flags, session warm-up pacing, incoming replies, Do Not Contact list, and audit logs
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadHealth}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          <Link
            href="/dashboard/settings"
            className="rounded-xl bg-[#0dbd7f] px-3.5 py-2 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
          >
            Webhook &amp; Opt-Out Settings
          </Link>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-neutral-200 bg-white p-1.5 dark:border-[#242424] dark:bg-[#181818]">
        {[
          { id: "overview", label: "Health Dashboard", icon: Activity },
          {
            id: "replies",
            label: `Replies Inbox (${replies.length})`,
            icon: MessageSquareReply,
          },
          {
            id: "dnc",
            label: `Do Not Contact (${dncList.length})`,
            icon: Ban,
          },
          {
            id: "audit",
            label: `Audit Log (${auditLogs.length})`,
            icon: ScrollText,
          },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition ${
                active
                  ? "bg-[#0dbd7f] text-neutral-950"
                  : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-[#222222]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "overview" && (
        <div className="space-y-6">
          {/* Session Health */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
                Session Health &amp; Warm-up Status
              </h2>
              <Link
                href="/dashboard/sessions"
                className="text-xs font-semibold text-[#0dbd7f] hover:underline"
              >
                Configure Caps &amp; Windows →
              </Link>
            </div>
            {sessions.length === 0 ? (
              <p className="text-xs text-neutral-500">
                No sessions synced yet. Visit WAHA Numbers to connect a number.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-[#242424] dark:bg-[#111111] dark:text-neutral-400">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Session</th>
                      <th className="px-3 py-2.5 font-semibold">Status</th>
                      <th className="px-3 py-2.5 font-semibold">Warm-up</th>
                      <th className="px-3 py-2.5 font-semibold">Today / Cap</th>
                      <th className="px-3 py-2.5 font-semibold">This Week</th>
                      <th className="px-3 py-2.5 font-semibold">Fail Rate</th>
                      <th className="px-3 py-2.5 font-semibold">Reply Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-[#242424]">
                    {sessions.map((s) => (
                      <tr key={s.id}>
                        <td className="px-3 py-2.5 font-mono font-bold text-neutral-900 dark:text-white">
                          {s.sessionName}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              s.wahaStatus === "WORKING"
                                ? "bg-[#0dbd7f]/15 text-[#0dbd7f]"
                                : "bg-rose-500/15 text-rose-500"
                            }`}
                          >
                            {s.wahaStatus}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold text-neutral-700 dark:bg-[#222222] dark:text-neutral-300">
                            <Flame className="h-3 w-3 text-[#0dbd7f]" />
                            {s.warmup.label} (Day {s.warmup.dayNumber})
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-semibold">
                          {s.sentToday} / {s.warmup.effectiveCap}
                        </td>
                        <td className="px-3 py-2.5">{s.sentThisWeek}</td>
                        <td
                          className={`px-3 py-2.5 font-semibold ${
                            s.failureRatePct >= 15
                              ? "text-rose-500"
                              : "text-neutral-700 dark:text-neutral-300"
                          }`}
                        >
                          {s.failureRatePct}%
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-[#0dbd7f]">
                          {s.replyRatePct}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Campaign Health */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <h2 className="mb-4 text-sm font-bold text-neutral-900 dark:text-white">
              Campaign Health Overview
            </h2>
            {campaigns.length === 0 ? (
              <p className="text-xs text-neutral-500">No campaigns yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-[#242424] dark:bg-[#111111] dark:text-neutral-400">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Campaign</th>
                      <th className="px-3 py-2.5 font-semibold">Health</th>
                      <th className="px-3 py-2.5 font-semibold">Sent</th>
                      <th className="px-3 py-2.5 font-semibold">Delivered</th>
                      <th className="px-3 py-2.5 font-semibold">Read</th>
                      <th className="px-3 py-2.5 font-semibold">Failed</th>
                      <th className="px-3 py-2.5 font-semibold">Replied</th>
                      <th className="px-3 py-2.5 font-semibold">Opted Out</th>
                      <th className="px-3 py-2.5 font-semibold">Not on WA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-[#242424]">
                    {campaigns.map((c) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2.5">
                          <Link
                            href={`/dashboard/history/${c.id}`}
                            className="font-bold text-neutral-900 hover:text-[#0dbd7f] dark:text-white"
                          >
                            {c.name}
                          </Link>
                          <p className="font-mono text-[10px] text-neutral-500">
                            {c.wahaSession} · {c.status}
                          </p>
                          {c.pauseReason && (
                            <p className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-300">
                              {c.pauseReason}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {c.atRisk ? (
                            <span
                              title={c.riskReasons.join(" | ")}
                              className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-600 dark:text-rose-300"
                            >
                              <AlertTriangle className="h-3 w-3" />
                              At Risk
                            </span>
                          ) : (
                            <span className="rounded-full bg-[#0dbd7f]/15 px-2 py-0.5 text-[10px] font-bold text-[#0dbd7f]">
                              Healthy
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-semibold">
                          {c.sentCount}/{c.totalCount}
                        </td>
                        <td className="px-3 py-2.5">{c.deliveredCount}</td>
                        <td className="px-3 py-2.5">{c.readCount}</td>
                        <td className="px-3 py-2.5 text-rose-500">
                          {c.failedCount} ({c.failureRatePct}%)
                        </td>
                        <td className="px-3 py-2.5 text-[#0dbd7f]">
                          {c.repliedCount} ({c.replyRatePct}%)
                        </td>
                        <td className="px-3 py-2.5 text-amber-500">
                          {c.optedOutCount}
                        </td>
                        <td className="px-3 py-2.5 text-neutral-500">
                          {c.notOnWaCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "replies" && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <h2 className="mb-1 text-sm font-bold text-neutral-900 dark:text-white">
            Incoming Contact Replies (Automation Stopped Automatically)
          </h2>
          <p className="mb-4 text-xs text-neutral-500 dark:text-neutral-400">
            Contacts who reply are automatically marked Replied and skipped from any further automated campaign sends.
          </p>
          {replies.length === 0 ? (
            <p className="rounded-xl bg-neutral-50 p-6 text-center text-xs text-neutral-500 dark:bg-[#111111]">
              No replies captured yet. Configure your WAHA webhook in VPS Settings to receive incoming messages.
            </p>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-[#242424]">
              {replies.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3"
                >
                  <div>
                    <p className="font-mono text-xs font-bold text-neutral-900 dark:text-white">
                      +{r.phone}{" "}
                      {r.name && (
                        <span className="font-sans font-normal text-neutral-500">
                          ({r.name})
                        </span>
                      )}
                    </p>
                    <p className="mt-1 rounded-lg bg-neutral-100 px-3 py-2 text-xs text-neutral-800 dark:bg-[#111111] dark:text-neutral-200">
                      {r.replyText || "(reply received)"}
                    </p>
                    <p className="mt-1 text-[11px] text-neutral-500">
                      Campaign:{" "}
                      <Link
                        href={`/dashboard/history/${r.campaign.id}`}
                        className="text-[#0dbd7f] hover:underline"
                      >
                        {r.campaign.name}
                      </Link>{" "}
                      · Session: {r.assignedSession || r.campaign.wahaSession}
                    </p>
                  </div>
                  <span className="text-[11px] text-neutral-400">
                    {new Date(r.repliedAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "dnc" && (
        <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <div>
            <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
              Do Not Contact (Opt-Out List)
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Checked before every message send. Contacts replying with opt-out keywords (STOP, UNSUBSCRIBE, NOT INTERESTED) are added automatically.
            </p>
          </div>

          <form onSubmit={handleAddDnc} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newDncNumber}
              onChange={(e) => setNewDncNumber(e.target.value)}
              placeholder="+919876543210"
              className="min-w-48 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 font-mono text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
            <input
              type="text"
              value={newDncReason}
              onChange={(e) => setNewDncReason(e.target.value)}
              placeholder="Reason (e.g. OPT_OUT)"
              className="w-44 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-4 py-2 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add to DNC
            </button>
          </form>
          {dncError && <p className="text-xs text-rose-500">{dncError}</p>}

          {dncList.length === 0 ? (
            <p className="rounded-xl bg-neutral-50 p-6 text-center text-xs text-neutral-500 dark:bg-[#111111]">
              Do Not Contact list is empty.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-[#242424] dark:bg-[#111111] dark:text-neutral-400">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Number</th>
                    <th className="px-3 py-2 font-semibold">Reason</th>
                    <th className="px-3 py-2 font-semibold">Trigger Text</th>
                    <th className="px-3 py-2 font-semibold">Added</th>
                    <th className="px-3 py-2 text-right font-semibold">
                      Remove
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-[#242424]">
                  {dncList.map((d) => (
                    <tr key={d.id}>
                      <td className="px-3 py-2 font-mono font-bold">
                        +{d.number}
                      </td>
                      <td className="px-3 py-2">
                        <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-500">
                          {d.reason}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-neutral-500">
                        {d.sourceText || "—"}
                      </td>
                      <td className="px-3 py-2 text-neutral-500">
                        {new Date(d.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveDnc(d.id)}
                          className="text-neutral-400 hover:text-rose-500"
                        >
                          <Trash2 className="inline h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "audit" && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <h2 className="mb-3 text-sm font-bold text-neutral-900 dark:text-white">
            Safety &amp; Activity Audit Log
          </h2>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-neutral-500">No audit events recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-[#242424] dark:bg-[#111111] dark:text-neutral-400">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Time</th>
                    <th className="px-3 py-2 font-semibold">Action</th>
                    <th className="px-3 py-2 font-semibold">Session</th>
                    <th className="px-3 py-2 font-semibold">Number</th>
                    <th className="px-3 py-2 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-[#242424]">
                  {auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="whitespace-nowrap px-3 py-2 text-neutral-500">
                        {new Date(a.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 font-mono font-bold text-[#0dbd7f]">
                        {a.action}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {a.sessionName || "—"}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        {a.contactNumber ? `+${a.contactNumber}` : "—"}
                      </td>
                      <td className="max-w-md truncate px-3 py-2 font-mono text-[11px] text-neutral-500">
                        {a.details ? JSON.stringify(a.details) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
