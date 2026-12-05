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
  Square,
} from "lucide-react";

interface EmailRecipientLog {
  id: string;
  email: string;
  name?: string | null;
  status: "PENDING" | "SENT" | "FAILED" | "SKIPPED";
  subjectUsed?: string | null;
  bodyUsed?: string | null;
  templateIndex?: number | null;
  messageId?: string | null;
  errorMessage?: string | null;
  sentAt?: string | null;
}

interface EmailCampaignDetail {
  id: string;
  name: string;
  status: string;
  subjects: string[];
  bodies: string[];
  contentType: string;
  rotationMode: string;
  minDelaySec: number;
  maxDelaySec: number;
  totalCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  createdAt: string;
  recipients: EmailRecipientLog[];
}

export default function EmailCampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;

  const [campaign, setCampaign] = useState<EmailCampaignDetail | null>(null);
  const [filter, setFilter] = useState<string>("ALL");
  const [loading, setLoading] = useState(true);

  const loadDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/email-campaigns/${id}`);
      if (res.ok) {
        const data = await res.json();
        setCampaign(data.campaign);
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadDetail();
    }, 0);
    return () => clearTimeout(t);
  }, [loadDetail]);

  useEffect(() => {
    if (campaign?.status !== "RUNNING") return;
    const timer = setInterval(loadDetail, 2500);
    return () => clearInterval(timer);
  }, [campaign?.status, loadDetail]);

  async function handleAction(
    action: "start" | "resume" | "pause" | "cancel" | "retry_failed"
  ) {
    await fetch(`/api/email-campaigns/${id}`, {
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
          Email campaign not found.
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
            Format: {campaign.contentType} · Delay: {campaign.minDelaySec}–
            {campaign.maxDelaySec}s · Rotation: {campaign.rotationMode}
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
            href={`/api/email-campaigns/${campaign.id}/export`}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>
        </div>
      </div>

      {/* Templates Used */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
        <h2 className="mb-3 text-sm font-bold text-neutral-900 dark:text-white">
          Subject &amp; Body Rotation Variants
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {(Array.isArray(campaign.subjects) ? campaign.subjects : []).map(
            (sub, i) => (
              <div
                key={`sub-${i}`}
                className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700 dark:border-[#262626] dark:bg-[#111111] dark:text-neutral-300"
              >
                <span className="mb-1 inline-block rounded bg-[#0dbd7f]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#0dbd7f]">
                  Subject #{i + 1}
                </span>
                <p>{sub}</p>
              </div>
            )
          )}
          {(Array.isArray(campaign.bodies) ? campaign.bodies : []).map(
            (body, i) => (
              <div
                key={`body-${i}`}
                className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700 dark:border-[#262626] dark:bg-[#111111] dark:text-neutral-300"
              >
                <span className="mb-1 inline-block rounded bg-[#0dbd7f]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#0dbd7f]">
                  Body #{i + 1}
                </span>
                <p className="whitespace-pre-wrap">{body}</p>
              </div>
            )
          )}
        </div>
      </div>

      {/* Recipient Logs */}
      <div className="rounded-2xl border border-neutral-200 bg-white shadow-xs dark:border-[#242424] dark:bg-[#181818]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-5 py-3.5 dark:border-[#242424]">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
            Email Delivery Logs ({filteredRecipients.length})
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
                <th className="px-4 py-2.5 font-semibold">Email</th>
                <th className="px-4 py-2.5 font-semibold">Name</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold">Variant</th>
                <th className="px-4 py-2.5 font-semibold">
                  Subject / Body / Error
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
                    {r.email}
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
                      {r.status}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-neutral-500 dark:text-neutral-400">
                    {r.templateIndex !== null && r.templateIndex !== undefined
                      ? `#${r.templateIndex + 1}`
                      : "—"}
                  </td>
                  <td className="max-w-md px-4 py-2.5 text-neutral-700 dark:text-neutral-300">
                    {r.subjectUsed && (
                      <p className="truncate font-semibold">{r.subjectUsed}</p>
                    )}
                    {r.bodyUsed && (
                      <p className="truncate text-neutral-500 dark:text-neutral-400">
                        {r.bodyUsed}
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
