"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Eye, FileSpreadsheet, Send, Trash2, X } from "lucide-react";

interface ContactListSummary {
  id: string;
  name: string;
  channel: string;
  sourceType: string;
  fileName?: string | null;
  totalContacts: number;
  createdAt: string;
  _count?: {
    contacts: number;
    campaigns: number;
    emailCampaigns?: number;
  };
}

interface ContactDetail {
  id: string;
  phone: string;
  email?: string | null;
  name?: string | null;
  source: string;
  variables?: Record<string, string> | null;
}

export default function ContactsHistoryPage() {
  const [lists, setLists] = useState<ContactListSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedList, setSelectedList] = useState<{
    name: string;
    channel: string;
    contacts: ContactDetail[];
  } | null>(null);

  const loadLists = useCallback(async () => {
    try {
      const res = await fetch("/api/contacts");
      if (res.ok) {
        const data = await res.json();
        setLists(data.contactLists || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadLists();
    }, 0);
    return () => clearTimeout(t);
  }, [loadLists]);

  async function inspectList(id: string) {
    const res = await fetch(`/api/contacts/${id}`);
    if (res.ok) {
      const data = await res.json();
      setSelectedList({
        name: data.contactList.name,
        channel: data.contactList.channel || "WHATSAPP",
        contacts: data.contactList.contacts || [],
      });
    }
  }

  async function deleteList(id: string) {
    await fetch(`/api/contacts/${id}`, { method: "DELETE" });
    await loadLists();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
        <div>
          <h1 className="text-lg font-bold text-neutral-900 dark:text-white">
            CSV Uploads &amp; Contact Lists History
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Every WhatsApp &amp; Email CSV batch saved in PostgreSQL for instant reuse
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 px-3.5 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:text-neutral-200 dark:hover:bg-[#222222]"
          >
            WhatsApp CSV
          </Link>
          <Link
            href="/dashboard/email"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3.5 py-2 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
          >
            Email CSV
          </Link>
        </div>
      </div>

      {lists.length === 0 && !loading ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-12 text-center dark:border-[#2e2e2e] dark:bg-[#181818]">
          <FileSpreadsheet className="mx-auto h-10 w-10 text-neutral-400" />
          <h3 className="mt-3 text-sm font-bold text-neutral-900 dark:text-white">
            No Saved CSV / Contact Lists
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Upload a CSV or add manual contacts in Bulk Sender or Email Bulk Sender.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {lists.map((list) => {
            const isEmail = list.channel === "EMAIL";
            const senderHref = isEmail
              ? `/dashboard/email?listId=${list.id}`
              : `/dashboard?listId=${list.id}`;
            const campaignCount = isEmail
              ? list._count?.emailCampaigns ?? 0
              : list._count?.campaigns ?? 0;

            return (
              <div
                key={list.id}
                className="flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-neutral-900 dark:text-white">
                      {list.name}
                    </h3>
                    <div className="flex gap-1">
                      <span className="rounded-md bg-[#0dbd7f]/15 px-2 py-0.5 text-[10px] font-bold text-[#0dbd7f]">
                        {list.channel || "WHATSAPP"}
                      </span>
                      <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-[10px] font-bold text-neutral-600 dark:bg-[#222222] dark:text-neutral-300">
                        {list.sourceType}
                      </span>
                    </div>
                  </div>
                  {list.fileName && (
                    <p className="mt-1 truncate font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                      {list.fileName}
                    </p>
                  )}
                  <div className="mt-3 flex items-center gap-4 text-xs text-neutral-600 dark:text-neutral-400">
                    <span>
                      <strong className="text-neutral-900 dark:text-white">
                        {list.totalContacts}
                      </strong>{" "}
                      contacts
                    </span>
                    <span>
                      <strong className="text-neutral-900 dark:text-white">
                        {campaignCount}
                      </strong>{" "}
                      campaigns
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] text-neutral-400 dark:text-neutral-500">
                    {new Date(list.createdAt).toLocaleString()}
                  </p>
                </div>

                <div className="mt-4 flex items-center gap-2 border-t border-neutral-100 pt-3 dark:border-[#242424]">
                  <Link
                    href={senderHref}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Use in {isEmail ? "Email" : "WhatsApp"}
                  </Link>
                  <button
                    type="button"
                    onClick={() => inspectList(list.id)}
                    className="rounded-xl border border-neutral-200 p-1.5 text-neutral-600 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:text-neutral-300 dark:hover:bg-[#222222]"
                    title="Inspect contacts"
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteList(list.id)}
                    className="rounded-xl border border-neutral-200 p-1.5 text-rose-500 hover:bg-rose-500/10 dark:border-[#2e2e2e]"
                    title="Delete list"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {selectedList && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-[#2a2a2a] dark:bg-[#181818]">
            <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4 dark:border-[#242424]">
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  {selectedList.name}
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Showing {selectedList.contacts.length} contacts (
                  {selectedList.channel})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedList(null)}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-[#242424]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-neutral-50 text-neutral-600 dark:bg-[#111111] dark:text-neutral-400">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">
                      {selectedList.channel === "EMAIL" ? "Email" : "Phone"}
                    </th>
                    <th className="px-4 py-2.5 font-semibold">Name</th>
                    <th className="px-4 py-2.5 font-semibold">Source</th>
                    <th className="px-4 py-2.5 font-semibold">Variables</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-[#242424]">
                  {selectedList.contacts.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2 font-mono text-neutral-800 dark:text-neutral-200">
                        {selectedList.channel === "EMAIL"
                          ? c.email || "—"
                          : c.phone || "—"}
                      </td>
                      <td className="px-4 py-2 text-neutral-700 dark:text-neutral-300">
                        {c.name || "—"}
                      </td>
                      <td className="px-4 py-2 text-neutral-500 dark:text-neutral-400">
                        {c.source}
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                        {c.variables ? JSON.stringify(c.variables) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
