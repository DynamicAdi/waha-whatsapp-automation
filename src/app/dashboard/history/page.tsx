"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  Download,
  ExternalLink,
  History,
  Mail,
  MessageSquareText,
  Pause,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react";

interface WhatsAppCampaignSummary {
  id: string;
  name: string;
  wahaSession: string;
  status: string;
  messages: unknown;
  rotationMode: string;
  minDelaySec: number;
  maxDelaySec: number;
  totalCount: number;
  sentCount: number;
  deliveredCount?: number;
  readCount?: number;
  failedCount: number;
  skippedCount: number;
  repliedCount?: number;
  optedOutCount?: number;
  notOnWaCount?: number;
  pauseReason?: string | null;
  pauseType?: string | null;
  createdAt: string;
  contactList?: {
    id: string;
    name: string;
    fileName?: string | null;
    sourceType: string;
  } | null;
}

interface EmailCampaignSummary {
  id: string;
  name: string;
  status: string;
  subjects: unknown;
  bodies: unknown;
  rotationMode: string;
  minDelaySec: number;
  maxDelaySec: number;
  totalCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  createdAt: string;
  contactList?: {
    id: string;
    name: string;
    fileName?: string | null;
    sourceType: string;
  } | null;
}

export default function HistoryPage() {
  const [channelTab, setChannelTab] = useState<"whatsapp" | "email">("whatsapp");
  const [waCampaigns, setWaCampaigns] = useState<WhatsAppCampaignSummary[]>([]);
  const [emailCampaigns, setEmailCampaigns] = useState<EmailCampaignSummary[]>(
    []
  );
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    try {
      const [waRes, emailRes] = await Promise.all([
        fetch("/api/campaigns"),
        fetch("/api/email-campaigns"),
      ]);
      if (waRes.ok) {
        const waData = await waRes.json();
        setWaCampaigns(waData.campaigns || []);
      }
      if (emailRes.ok) {
        const emData = await emailRes.json();
        setEmailCampaigns(emData.campaigns || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  useEffect(() => {
    const hasRunning =
      waCampaigns.some((c) => c.status === "RUNNING") ||
      emailCampaigns.some((c) => c.status === "RUNNING");
    if (!hasRunning) return;
    const timer = setInterval(loadAll, 4000);
    return () => clearInterval(timer);
  }, [waCampaigns, emailCampaigns, loadAll]);

  async function handleAction(
    channel: "whatsapp" | "email",
    id: string,
    action: "start" | "resume" | "pause" | "cancel" | "retry_failed"
  ) {
    const base =
      channel === "whatsapp" ? "/api/campaigns" : "/api/email-campaigns";
    await fetch(`${base}/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    await loadAll();
  }

  async function handleDelete(channel: "whatsapp" | "email", id: string) {
    const base =
      channel === "whatsapp" ? "/api/campaigns" : "/api/email-campaigns";
    await fetch(`${base}/${id}`, { method: "DELETE" });
    await loadAll();
  }

  const activeList = channelTab === "whatsapp" ? waCampaigns : emailCampaigns;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
        <div>
          <h1 className="text-lg font-bold text-neutral-900 dark:text-white">
            Campaign &amp; Message History
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            WhatsApp &amp; Email campaigns, rotation variants, and delivery metrics persisted in PostgreSQL
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200 dark:hover:bg-[#222222]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          <Link
            href={channelTab === "whatsapp" ? "/dashboard" : "/dashboard/email"}
            className="inline-flex items-center rounded-xl bg-[#0dbd7f] px-3.5 py-2 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
          >
            New {channelTab === "whatsapp" ? "WhatsApp" : "Email"} Campaign
          </Link>
        </div>
      </div>

      {/* Channel Switcher */}
      <div className="flex max-w-md rounded-xl border border-neutral-200 bg-white p-1 dark:border-[#242424] dark:bg-[#181818]">
        <button
          type="button"
          onClick={() => setChannelTab("whatsapp")}
          className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold transition ${
            channelTab === "whatsapp"
              ? "bg-[#0dbd7f] text-neutral-950"
              : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
          }`}
        >
          <MessageSquareText className="h-3.5 w-3.5" />
          WhatsApp ({waCampaigns.length})
        </button>
        <button
          type="button"
          onClick={() => setChannelTab("email")}
          className={`flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold transition ${
            channelTab === "email"
              ? "bg-[#0dbd7f] text-neutral-950"
              : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
          }`}
        >
          <Mail className="h-3.5 w-3.5" />
          Email ({emailCampaigns.length})
        </button>
      </div>

      {activeList.length === 0 && !loading ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-12 text-center dark:border-[#2e2e2e] dark:bg-[#181818]">
          <History className="mx-auto h-10 w-10 text-neutral-400" />
          <h3 className="mt-3 text-sm font-bold text-neutral-900 dark:text-white">
            No {channelTab === "whatsapp" ? "WhatsApp" : "Email"} Campaigns Yet
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Launch your first campaign from the{" "}
            {channelTab === "whatsapp" ? "Bulk Sender" : "Email Bulk Sender"}{" "}
            workspace.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-[#242424] dark:bg-[#111111] dark:text-neutral-400">
                <tr>
                  <th className="px-4 py-3 font-semibold">Campaign</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">
                    {channelTab === "whatsapp" ? "Session" : "Channel"}
                  </th>
                  <th className="px-4 py-3 font-semibold">Rotation / Delay</th>
                  <th className="px-4 py-3 font-semibold">Delivery</th>
                  <th className="px-4 py-3 font-semibold">Created</th>
                  <th className="px-4 py-3 text-right font-semibold">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-[#242424]">
                {activeList.map((c) => {
                  const detailHref =
                    channelTab === "whatsapp"
                      ? `/dashboard/history/${c.id}`
                      : `/dashboard/history/email/${c.id}`;
                  const exportHref =
                    channelTab === "whatsapp"
                      ? `/api/campaigns/${c.id}/export`
                      : `/api/email-campaigns/${c.id}/export`;
                  const variantLabel =
                    channelTab === "whatsapp"
                      ? `${
                          Array.isArray(
                            (c as WhatsAppCampaignSummary).messages
                          )
                            ? ((c as WhatsAppCampaignSummary).messages as unknown[])
                                .length
                            : 1
                        } msg`
                      : `${
                          Array.isArray((c as EmailCampaignSummary).subjects)
                            ? ((c as EmailCampaignSummary).subjects as unknown[])
                                .length
                            : 1
                        }S / ${
                          Array.isArray((c as EmailCampaignSummary).bodies)
                            ? ((c as EmailCampaignSummary).bodies as unknown[])
                                .length
                            : 1
                        }B`;

                  return (
                    <tr
                      key={c.id}
                      className="hover:bg-neutral-50/70 dark:hover:bg-[#202020]"
                    >
                      <td className="px-4 py-3">
                        <Link
                          href={detailHref}
                          className="font-bold text-neutral-900 hover:text-[#0dbd7f] dark:text-white dark:hover:text-[#0dbd7f]"
                        >
                          {c.name}
                        </Link>
                        {c.contactList && (
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                            {c.contactList.name} ({c.contactList.sourceType})
                          </p>
                        )}
                        {channelTab === "whatsapp" &&
                          (c as WhatsAppCampaignSummary).pauseReason && (
                            <p className="mt-0.5 max-w-xs truncate text-[10px] text-amber-600 dark:text-amber-300">
                              {(c as WhatsAppCampaignSummary).pauseReason}
                            </p>
                          )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            c.status === "RUNNING"
                              ? "bg-[#0dbd7f]/15 text-[#0dbd7f]"
                              : c.status === "PAUSED"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                : c.status === "COMPLETED"
                                  ? "bg-[#0dbd7f]/20 text-[#0dbd7f]"
                                  : c.status === "FAILED"
                                    ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                    : "bg-neutral-100 text-neutral-700 dark:bg-[#222222] dark:text-neutral-300"
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-neutral-700 dark:text-neutral-300">
                        {channelTab === "whatsapp"
                          ? (c as WhatsAppCampaignSummary).wahaSession
                          : "SMTP"}
                      </td>
                      <td className="px-4 py-3 text-neutral-600 dark:text-neutral-300">
                        {variantLabel} · {c.rotationMode}
                        <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
                          {c.minDelaySec}–{c.maxDelaySec}s delay
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-[#0dbd7f]">
                          {c.sentCount}
                        </span>
                        {" / "}
                        <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                          {c.totalCount}
                        </span>
                        {c.failedCount > 0 && (
                          <span className="ml-1.5 text-rose-500">
                            ({c.failedCount} failed)
                          </span>
                        )}
                        {channelTab === "whatsapp" && (
                          <p className="mt-0.5 text-[10px] text-neutral-500">
                            {(c as WhatsAppCampaignSummary).repliedCount ?? 0} replied ·{" "}
                            {(c as WhatsAppCampaignSummary).notOnWaCount ?? 0} invalid ·{" "}
                            {(c as WhatsAppCampaignSummary).optedOutCount ?? 0} opted out
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-neutral-500 dark:text-neutral-400">
                        {new Date(c.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          {c.status === "RUNNING" ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleAction(channelTab, c.id, "pause")
                              }
                              title="Pause"
                              className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-1.5 text-amber-600 hover:bg-amber-500/20 dark:text-amber-300"
                            >
                              <Pause className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            (c.status === "PAUSED" || c.status === "DRAFT") && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAction(channelTab, c.id, "resume")
                                }
                                title="Start / Resume"
                                className="rounded-lg border border-[#0dbd7f]/35 bg-[#0dbd7f]/10 p-1.5 text-[#0dbd7f] hover:bg-[#0dbd7f]/20"
                              >
                                <Play className="h-3.5 w-3.5" />
                              </button>
                            )
                          )}

                          {(c.status === "RUNNING" || c.status === "PAUSED") && (
                            <button
                              type="button"
                              onClick={() =>
                                handleAction(channelTab, c.id, "cancel")
                              }
                              title="Stop"
                              className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
                            >
                              <Square className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <a
                            href={exportHref}
                            title="Export CSV"
                            className="rounded-lg border border-neutral-200 p-1.5 text-neutral-600 hover:bg-neutral-100 dark:border-[#2e2e2e] dark:text-neutral-300 dark:hover:bg-[#222222]"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>

                          <Link
                            href={detailHref}
                            title="View Logs"
                            className="rounded-lg border border-neutral-200 p-1.5 text-neutral-600 hover:bg-neutral-100 dark:border-[#2e2e2e] dark:text-neutral-300 dark:hover:bg-[#222222]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>

                          <button
                            type="button"
                            onClick={() => handleDelete(channelTab, c.id)}
                            title="Delete"
                            className="rounded-lg border border-neutral-200 p-1.5 text-rose-500 hover:bg-rose-500/10 dark:border-[#2e2e2e]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
