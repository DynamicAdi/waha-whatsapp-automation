"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Download,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
} from "lucide-react";

interface RecipientLog {
  id: string;
  phone: string;
  name?: string | null;
  assignedSession?: string | null;
  status: "PENDING" | "SENT" | "FAILED" | "SKIPPED";
  skipReason?: string | null;
  messageUsed?: string | null;
  templateIndex?: number | null;
  wahaMessageId?: string | null;
  errorMessage?: string | null;
  sentAt?: string | null;
  repliedAt?: string | null;
  replyText?: string | null;
}

interface CampaignDetail {
  id: string;
  name: string;
  wahaSession: string;
  status: string;
  messages: string[];
  rotationMode: string;
  minDelaySec: number;
  maxDelaySec: number;
  batchSize: number;
  batchPauseSec: number;
  totalCount: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  skippedCount: number;
  repliedCount: number;
  optedOutCount: number;
  notOnWaCount: number;
  pauseReason?: string | null;
  pauseType?: string | null;
  autoResumeAt?: string | null;
  createdAt: string;
  recipients: RecipientLog[];
}

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [campaign, setCampaign] = useState<CampaignDetail | null>(null);
  const [filter, setFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);

  const loadDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/campaigns/${id}`);
      if (res.ok) {
        const data = await res.json();
        setCampaign(data.campaign);
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (campaign?.status !== "RUNNING") return;
    const timer = setInterval(loadDetail, 2500);
    return () => clearInterval(timer);
  }, [campaign?.status, loadDetail]);

  async function handleAction(
    action: "start" | "resume" | "pause" | "cancel" | "retry_failed"
  ) {
    await fetch(`/api/campaigns/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    await loadDetail();
  }

  const filteredRecipients = useMemo(() => {
    if (!campaign) return [];
    if (filter === "ALL") return campaign.recipients;
    return campaign.recipients.filter((r) => r.status === filter);
  }, [campaign, filter]);

  const hasPendingContacts = useMemo(() => {
    if (!campaign) return false;
    return (
      campaign.recipients.some((r) => r.status === "PENDING") ||
      campaign.totalCount >
        campaign.sentCount + campaign.failedCount + campaign.skippedCount
    );
  }, [campaign]);

  const hasSentContacts = useMemo(() => {
    if (!campaign) return false;
    return (
      campaign.recipients.some((r) => r.status === "SENT") ||
      campaign.sentCount > 0
    );
  }, [campaign]);

  if (loading && !campaign) {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="h-32 animate-pulse rounded-2xl bg-neutral-200 dark:bg-[#181818]" />
        <div className="h-64 animate-pulse rounded-2xl bg-neutral-200 dark:bg-[#181818]" />
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-neutral-200 bg-white p-8 text-center dark:border-[#242424] dark:bg-[#181818]">
        <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
          Campaign not found.
        </p>
        <Link
          href="/dashboard/history"
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0dbd7f]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to History
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
        <div>
          <Link
            href="/dashboard/history"
            className="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Campaigns
          </Link>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-neutral-900 dark:text-white">
              {campaign.name}
            </h1>
            <span className="rounded-full bg-[#0dbd7f]/15 px-2.5 py-0.5 text-xs font-bold text-[#0dbd7f]">
              {campaign.status}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            Session: <code className="font-mono">{campaign.wahaSession}</code> ·
            Delay: {campaign.minDelaySec}–{campaign.maxDelaySec}s · Rotation:{" "}
            {campaign.rotationMode}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {campaign.status === "RUNNING" ? (
            <button
              type="button"
              onClick={() => handleAction("pause")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
            >
              <Pause className="h-3.5 w-3.5" />
              Pause
            </button>
          ) : (
            (campaign.status === "PAUSED" || campaign.status === "DRAFT") && (
              <button
                type="button"
                onClick={() => handleAction("resume")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950"
              >
                <Play className="h-3.5 w-3.5" />
                Resume
              </button>
            )
          )}

          {(campaign.status === "RUNNING" || campaign.status === "PAUSED") && (
            <button
              type="button"
              onClick={() => handleAction("cancel")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300"
            >
              <Square className="h-3.5 w-3.5" />
              Stop
            </button>
          )}

          {campaign.failedCount > 0 && campaign.status !== "RUNNING" && (
            <button
              type="button"
              onClick={() => handleAction("retry_failed")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:border-[#2e2e2e] dark:text-neutral-200"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Failed
            </button>
          )}

          <a
            href={`/api/campaigns/${campaign.id}/export`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>

          {hasPendingContacts && (
            <Link
              href={`/dashboard?fromCampaign=${campaign.id}&mode=pending`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0dbd7f]/40 bg-[#0dbd7f]/10 px-3 py-1.5 text-xs font-bold text-[#0dbd7f] hover:bg-[#0dbd7f]/20"
            >
              <Play className="h-3.5 w-3.5" />
              Resume Campaign
            </Link>
          )}

          {hasSentContacts && (
            <Link
              href={`/dashboard?fromCampaign=${campaign.id}&mode=sent`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold text-[#0dbd7f] underline-offset-4 hover:text-[#0aa870] hover:underline"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restart
            </Link>
          )}
        </div>
      </div>

      {campaign.pauseReason && (
        <div
          className={`rounded-2xl border p-4 text-xs font-medium ${
            campaign.pauseType === "FAILURE_STOP" ||
            campaign.pauseType === "KILL_SWITCH"
              ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-200"
              : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200"
          }`}
        >
          <p className="font-bold">
            {campaign.pauseType === "FAILURE_STOP"
              ? "Auto-Stopped on Trouble (Manual Resume Required)"
              : "Campaign Paused"}
          </p>
          <p className="mt-0.5">{campaign.pauseReason}</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {[
          { label: "Sent", val: campaign.sentCount, cls: "text-[#0dbd7f]" },
          { label: "Delivered", val: campaign.deliveredCount ?? 0, cls: "text-neutral-900 dark:text-white" },
          { label: "Read", val: campaign.readCount ?? 0, cls: "text-sky-500" },
          { label: "Replied", val: campaign.repliedCount ?? 0, cls: "text-[#0dbd7f]" },
          { label: "Failed", val: campaign.failedCount, cls: "text-rose-500" },
          { label: "Not on WA", val: campaign.notOnWaCount ?? 0, cls: "text-amber-500" },
          { label: "Opted Out", val: campaign.optedOutCount ?? 0, cls: "text-rose-400" },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-neutral-200 bg-white px-3 py-2.5 dark:border-[#242424] dark:bg-[#181818]"
          >
            <p className="text-[11px] text-neutral-500">{stat.label}</p>
            <p className={`text-lg font-bold ${stat.cls}`}>{stat.val}</p>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
        <h2 className="mb-3 text-sm font-bold text-neutral-900 dark:text-white">
          Message Rotation Variants (
          {Array.isArray(campaign.messages) ? campaign.messages.length : 0})
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {(Array.isArray(campaign.messages) ? campaign.messages : []).map(
            (msg, i) => (
              <div
                key={i}
                className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700 dark:border-[#262626] dark:bg-[#111111] dark:text-neutral-300"
              >
                <span className="mb-1 inline-block rounded bg-[#0dbd7f]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#0dbd7f]">
                  Variant #{i + 1}
                </span>
                <p className="whitespace-pre-wrap">{msg}</p>
              </div>
            )
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-neutral-200 bg-white shadow-xs dark:border-[#242424] dark:bg-[#181818]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-5 py-3.5 dark:border-[#242424]">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
            Delivery Logs ({filteredRecipients.length})
          </h2>
          <div className="flex flex-wrap gap-1">
            {["ALL", "SENT", "FAILED", "SKIPPED", "PENDING"].map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  filter === tab
                    ? "bg-[#0dbd7f] text-neutral-950"
                    : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-[#111111] dark:text-neutral-300 dark:hover:bg-[#222222]"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-[#242424] dark:bg-[#111111] dark:text-neutral-400">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Phone</th>
                <th className="px-4 py-2.5 font-semibold">Name</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold">Variant</th>
                <th className="px-4 py-2.5 font-semibold">
                  Message Sent / Error
                </th>
                <th className="px-4 py-2.5 font-semibold">Sent At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-[#242424]">
              {filteredRecipients.map((r) => (
                <tr
                  key={r.id}
                  className="hover:bg-neutral-50 dark:hover:bg-[#202020]"
                >
                  <td className="px-4 py-2.5 font-mono text-neutral-800 dark:text-neutral-200">
                    {r.phone}
                  </td>
                  <td className="px-4 py-2.5 text-neutral-700 dark:text-neutral-300">
                    {r.name || "—"}
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        r.status === "SENT"
                          ? "bg-[#0dbd7f]/15 text-[#0dbd7f]"
                          : r.status === "FAILED"
                            ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                            : r.status === "SKIPPED"
                              ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "bg-neutral-100 text-neutral-600 dark:bg-[#222222] dark:text-neutral-400"
                      }`}
                    >
                      {r.skipReason === "NOT_ON_WHATSAPP"
                        ? "NOT ON WA"
                        : r.status}
                    </span>
                    {r.repliedAt && (
                      <span className="ml-1 rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold text-sky-500">
                        REPLIED
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-neutral-500 dark:text-neutral-400">
                    {r.templateIndex !== null && r.templateIndex !== undefined
                      ? `#${r.templateIndex + 1}`
                      : "—"}
                  </td>
                  <td className="max-w-md px-4 py-2.5 text-neutral-700 dark:text-neutral-300">
                    {r.messageUsed && (
                      <p className="truncate" title={r.messageUsed}>
                        {r.messageUsed}
                      </p>
                    )}
                    {r.replyText && (
                      <p className="mt-0.5 text-[11px] font-medium text-sky-500">
                        Reply: {r.replyText}
                      </p>
                    )}
                    {r.errorMessage && (
                      <p className="mt-0.5 text-[11px] text-rose-500">
                        {r.errorMessage}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-neutral-500 dark:text-neutral-400">
                    {r.sentAt ? new Date(r.sentAt).toLocaleString() : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
