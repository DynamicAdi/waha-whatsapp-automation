"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  KeyRound,
  LogOut,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  X,
} from "lucide-react";

interface WarmupInfo {
  stage: "NEW" | "WARMING" | "MATURE";
  label: string;
  ageDays: number;
  dayNumber: number;
  recommendedCap: number;
  effectiveCap: number;
  isOverridden: boolean;
  isRestricted: boolean;
  inRecovery: boolean;
  fastAllowed: boolean;
}

interface EnrichedSession {
  id: string;
  sessionName: string;
  phoneNumber: string | null;
  provider: string;
  connectedAt: string | null;
  dailyCap: number;
  warmupOverride: boolean;
  status: string;
  wahaStatus: string;
  restrictedUntil: string | null;
  recoveryUntil: string | null;
  sendWindowStart: string;
  sendWindowEnd: string;
  timezone: string;
  skipSundays: boolean;
  holidayDates: string[];
  warmup: WarmupInfo;
  sentToday: number;
  sentThisWeek: number;
  failedThisWeek: number;
  repliedThisWeek: number;
  failureRatePct: number;
  replyRatePct: number;
  me?: { id?: string; pushName?: string } | null;
  engine?: { engine?: string };
}

const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Singapore",
  "Australia/Sydney",
];

export default function SessionsPage() {
  const [sessions, setSessions] = useState<EnrichedSession[]>([]);
  const [baseUrl, setBaseUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newSessionName, setNewSessionName] = useState("default");
  const [creating, setCreating] = useState(false);

  const [qrSession, setQrSession] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [pairingPhone, setPairingPhone] = useState("");
  const [pairingCode, setPairingCode] = useState<string | null>(null);

  const [checkSession, setCheckSession] = useState("default");
  const [checkPhone, setCheckPhone] = useState("");
  const [checkResult, setCheckResult] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  // Per-session Safety Settings editor modal
  const [editingSession, setEditingSession] = useState<EnrichedSession | null>(
    null
  );
  const [editDailyCap, setEditDailyCap] = useState(30);
  const [editConnectedAt, setEditConnectedAt] = useState("");
  const [editWindowStart, setEditWindowStart] = useState("10:00");
  const [editWindowEnd, setEditWindowEnd] = useState("19:00");
  const [editTimezone, setEditTimezone] = useState("Asia/Kolkata");
  const [editSkipSundays, setEditSkipSundays] = useState(false);
  const [editHolidays, setEditHolidays] = useState("");
  const [editWarmupOverride, setEditWarmupOverride] = useState(false);
  const [overrideConfirmOpen, setOverrideConfirmOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Restriction recovery modal
  const [restrictModalSession, setRestrictModalSession] =
    useState<EnrichedSession | null>(null);
  const [restrictUntilDate, setRestrictUntilDate] = useState(() => {
    const d = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  });

  const loadSessions = useCallback(async () => {
    try {
      const tz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : "Asia/Kolkata";
      const res = await fetch(
        `/api/waha/sessions?tz=${encodeURIComponent(tz)}`
      );
      const data = await res.json();
      const list: EnrichedSession[] = Array.isArray(data.enrichedSessions)
        ? data.enrichedSessions
        : [];
      setSessions(list);
      setBaseUrl(data.baseUrl || "");
      if (!res.ok) {
        setError(data.error || "Unable to connect to WAHA API.");
      } else {
        setError(null);
      }
      if (list.length > 0) {
        const working = list.find((s) => s.wahaStatus === "WORKING");
        setCheckSession(working?.sessionName || list[0].sessionName);
      }
    } catch {
      setError("Network error while fetching WAHA sessions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadSessions();
    }, 0);
    return () => clearTimeout(t);
  }, [loadSessions]);

  const fetchQr = useCallback(async (sessionName: string) => {
    try {
      const res = await fetch(
        `/api/waha/sessions/${encodeURIComponent(sessionName)}/qr`
      );
      const data = await res.json();
      if (!res.ok || !data.dataUrl) {
        setQrError(
          data.error ||
            "QR code not ready yet. Ensure session status is SCAN_QR_CODE."
        );
        setQrDataUrl(null);
      } else {
        setQrError(null);
        setQrDataUrl(data.dataUrl);
      }
    } catch {
      setQrError("Failed to fetch QR code from WAHA.");
    }
  }, []);

  useEffect(() => {
    if (!qrSession) return;
    const activeSession = qrSession;
    const run = async () => {
      try {
        const res = await fetch(
          `/api/waha/sessions/${encodeURIComponent(activeSession)}`
        );
        if (res.ok) {
          const data = await res.json();
          if (data.session?.status === "WORKING") {
            setNotice(`Session "${activeSession}" authenticated and WORKING!`);
            setQrSession(null);
            setQrDataUrl(null);
            await loadSessions();
            return;
          }
        }
      } catch {
        // ignore transient error
      }
      await fetchQr(activeSession);
    };
    const initTimer = setTimeout(() => {
      void fetchQr(activeSession);
    }, 0);
    const interval = setInterval(() => {
      void run();
    }, 4500);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, [qrSession, fetchQr, loadSessions]);

  function openSafetyEditor(s: EnrichedSession) {
    setEditingSession(s);
    setEditDailyCap(s.dailyCap);
    setEditConnectedAt(s.connectedAt ? s.connectedAt.slice(0, 10) : "");
    setEditWindowStart(s.sendWindowStart || "10:00");
    setEditWindowEnd(s.sendWindowEnd || "19:00");
    setEditTimezone(s.timezone || "Asia/Kolkata");
    setEditSkipSundays(Boolean(s.skipSundays));
    setEditHolidays((s.holidayDates || []).join(", "));
    setEditWarmupOverride(Boolean(s.warmupOverride));
  }

  async function saveSafetySettings(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSession) return;
    setSavingSettings(true);
    setError(null);
    try {
      const holidayDates = editHolidays
        .split(/[,\s]+/)
        .map((d) => d.trim())
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

      const res = await fetch(
        `/api/waha/sessions/${encodeURIComponent(editingSession.sessionName)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dailyCap: editDailyCap,
            connectedAt: editConnectedAt || undefined,
            sendWindowStart: editWindowStart,
            sendWindowEnd: editWindowEnd,
            timezone: editTimezone,
            skipSundays: editSkipSundays,
            holidayDates,
            warmupOverride: editWarmupOverride,
          }),
        }
      );
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error || "Failed to save session safety settings.");
        return;
      }
      setNotice(
        `Updated safety limits & sending window for "${editingSession.sessionName}".`
      );
      setEditingSession(null);
      await loadSessions();
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleMarkRestricted(e: React.FormEvent) {
    e.preventDefault();
    if (!restrictModalSession) return;
    const res = await fetch(
      `/api/waha/sessions/${encodeURIComponent(restrictModalSession.sessionName)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          markRestricted: true,
          restrictedUntil: restrictUntilDate,
        }),
      }
    );
    if (res.ok) {
      setNotice(
        `Session "${restrictModalSession.sessionName}" marked Restricted until ${restrictUntilDate}. All campaign sends blocked.`
      );
      setRestrictModalSession(null);
      await loadSessions();
    }
  }

  async function handleClearRestriction(sessionName: string) {
    const res = await fetch(
      `/api/waha/sessions/${encodeURIComponent(sessionName)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearRestriction: true }),
      }
    );
    if (res.ok) {
      setNotice(
        `Restriction lifted on "${sessionName}". Reduced 7-day recovery warm-up schedule active.`
      );
      await loadSessions();
    }
  }

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCreating(true);
    try {
      const tz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : "Asia/Kolkata";
      const res = await fetch("/api/waha/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newSessionName.trim() || "default",
          timezone: tz,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create session.");
        return;
      }
      setNotice(`Session "${data.session?.name || newSessionName}" created.`);
      await loadSessions();
    } catch {
      setError("Network error creating session.");
    } finally {
      setCreating(false);
    }
  }

  async function handleSessionAction(
    sessionName: string,
    action: "start" | "stop" | "restart" | "logout"
  ) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/waha/sessions/${encodeURIComponent(sessionName)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `Failed to ${action} session.`);
        return;
      }
      setNotice(`Action "${action}" executed on "${sessionName}".`);
      await loadSessions();
    } catch {
      setError(`Network error running ${action}.`);
    }
  }

  async function handleDeleteSession(sessionName: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/waha/sessions/${encodeURIComponent(sessionName)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to delete session.");
        return;
      }
      setNotice(`Deleted session "${sessionName}".`);
      await loadSessions();
    } catch {
      setError("Failed to delete session.");
    }
  }

  async function handleRequestPairingCode() {
    if (!qrSession || !pairingPhone.trim()) return;
    setQrError(null);
    setPairingCode(null);
    try {
      const res = await fetch(
        `/api/waha/sessions/${encodeURIComponent(qrSession)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "request-code",
            phoneNumber: pairingPhone,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setQrError(data.error || "Failed to request pairing code.");
        return;
      }
      setPairingCode(data.code || JSON.stringify(data));
    } catch {
      setQrError("Error requesting pairing code.");
    }
  }

  async function handleCheckNumber(e: React.FormEvent) {
    e.preventDefault();
    if (!checkPhone.trim()) return;
    setChecking(true);
    setCheckResult(null);
    try {
      const res = await fetch("/api/waha/check-number", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session: checkSession, phone: checkPhone }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCheckResult(`Error: ${data.error || "Check failed"}`);
      } else if (data.numberExists) {
        setCheckResult(`Registered on WhatsApp (${data.chatId || checkPhone})`);
      } else {
        setCheckResult("Not registered on WhatsApp.");
      }
    } catch {
      setCheckResult("Network error checking number.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
        <div>
          <h1 className="text-lg font-bold text-neutral-900 dark:text-white">
            WAHA WhatsApp Numbers, Warm-up &amp; Daily Caps
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Connected to{" "}
            <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-neutral-700 dark:bg-[#111111] dark:text-[#0dbd7f]">
              {baseUrl || "Configured WAHA URL"}
            </code>{" "}
            · Automatic warm-up ramp-up &amp; sending windows enforced server-side
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadSessions}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200 dark:hover:bg-[#222222]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          <Link
            href="/dashboard/settings"
            className="inline-flex items-center rounded-xl bg-[#0dbd7f] px-3.5 py-2 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
          >
            VPS Credentials
          </Link>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
          <div>
            <p className="font-semibold">{error}</p>
            <p className="mt-0.5 text-xs opacity-80">
              Note: Free WAHA Core supports only the{" "}
              <code className="font-mono font-bold">default</code> session name.
              WAHA Plus supports unlimited named sessions.
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#0dbd7f]/35 bg-[#0dbd7f]/10 p-4 text-sm text-neutral-900 dark:text-[#0dbd7f]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0dbd7f]" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleCreateSession}
          className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]"
        >
          <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
            Add / Start WAHA Session
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            New sessions default to a safe 30/day cap and 10:00–19:00 sending window.
          </p>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={newSessionName}
              onChange={(e) => setNewSessionName(e.target.value)}
              placeholder="Session name (e.g. default or sales-1)"
              className="flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-4 py-2 text-sm font-bold text-neutral-950 hover:bg-[#0aa870] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {creating ? "Creating..." : "Create"}
            </button>
          </div>
        </form>

        <form
          onSubmit={handleCheckNumber}
          className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]"
        >
          <h2 className="text-sm font-bold text-neutral-900 dark:text-white">
            Check WhatsApp Number Exists
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            Verify if a target number is registered on WhatsApp via WAHA
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              type="text"
              value={checkPhone}
              onChange={(e) => setCheckPhone(e.target.value)}
              placeholder="e.g. 919876543210"
              className="min-w-40 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
            <button
              type="submit"
              disabled={checking || sessions.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-4 py-2 text-sm font-bold text-neutral-950 hover:bg-[#0aa870] disabled:opacity-50"
            >
              <Search className="h-4 w-4" />
              {checking ? "Checking..." : "Check"}
            </button>
          </div>
          {checkResult && (
            <p className="mt-2 text-xs font-medium text-neutral-700 dark:text-[#0dbd7f]">
              {checkResult}
            </p>
          )}
        </form>
      </div>

      {sessions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-10 text-center dark:border-[#2e2e2e] dark:bg-[#181818]">
          <Smartphone className="mx-auto h-10 w-10 text-neutral-400" />
          <h3 className="mt-3 text-sm font-bold text-neutral-900 dark:text-white">
            No WAHA Sessions Found
          </h3>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Create the <code className="font-mono">default</code> session above
            to link your WhatsApp account via QR code.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sessions.map((s) => {
            const phoneDisplay = s.me?.id
              ? s.me.id.replace("@c.us", "")
              : s.phoneNumber || "Not linked yet";
            const w = s.warmup;
            const capPct =
              w.effectiveCap > 0
                ? Math.min(100, Math.round((s.sentToday / w.effectiveCap) * 100))
                : 100;

            return (
              <div
                key={s.sessionName}
                className="flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                          {s.sessionName}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            w.isRestricted
                              ? "bg-rose-500/20 text-rose-600 dark:text-rose-300"
                              : s.wahaStatus === "WORKING"
                                ? "bg-[#0dbd7f]/15 text-[#0dbd7f]"
                                : s.wahaStatus === "SCAN_QR_CODE"
                                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                  : s.wahaStatus === "FAILED"
                                    ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                    : "bg-neutral-100 text-neutral-700 dark:bg-[#222222] dark:text-neutral-300"
                          }`}
                        >
                          {w.isRestricted ? "RESTRICTED" : s.wahaStatus}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            w.stage === "MATURE"
                              ? "bg-[#0dbd7f]/15 text-[#0dbd7f]"
                              : w.stage === "WARMING"
                                ? "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                                : "bg-sky-500/15 text-sky-600 dark:text-sky-300"
                          }`}
                        >
                          <Flame className="h-3 w-3" />
                          {w.label} · Day {w.dayNumber}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-neutral-600 dark:text-neutral-400">
                        {phoneDisplay}
                        {s.me?.pushName ? ` · ${s.me.pushName}` : ""}
                      </p>
                    </div>
                    {s.engine?.engine && (
                      <span className="rounded-lg bg-neutral-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-neutral-600 dark:bg-[#222222] dark:text-neutral-300">
                        {s.engine.engine}
                      </span>
                    )}
                  </div>

                  {w.isRestricted && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
                      <span>
                        Restricted until{" "}
                        {s.restrictedUntil
                          ? new Date(s.restrictedUntil).toLocaleDateString()
                          : "manual lift"}
                        . Sending blocked.
                      </span>
                      <button
                        type="button"
                        onClick={() => handleClearRestriction(s.sessionName)}
                        className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-500"
                      >
                        End Restriction
                      </button>
                    </div>
                  )}

                  {w.inRecovery && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      Recovery Mode active (50% reduced daily cap until{" "}
                      {s.recoveryUntil
                        ? new Date(s.recoveryUntil).toLocaleDateString()
                        : ""}
                      )
                    </div>
                  )}

                  {/* Daily Cap Progress & Weekly Health */}
                  <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs dark:border-[#262626] dark:bg-[#111111]">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                        Today: {s.sentToday} / {w.effectiveCap} msgs
                        {w.isOverridden && (
                          <span className="ml-1.5 text-[10px] text-amber-500">
                            (Override)
                          </span>
                        )}
                      </span>
                      <span className="text-[11px] text-neutral-500">
                        Max cap: {s.dailyCap}
                        {s.dailyCap > 100 && (
                          <span className="ml-1 font-bold text-amber-500">
                            (&gt;100 risky)
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-[#242424]">
                      <div
                        className={`h-full rounded-full ${
                          capPct >= 90 ? "bg-amber-500" : "bg-[#0dbd7f]"
                        }`}
                        style={{ width: `${capPct}%` }}
                      />
                    </div>
                    <div className="mt-2.5 grid grid-cols-3 gap-2 text-[11px] text-neutral-600 dark:text-neutral-400">
                      <div>
                        <span className="block text-[10px] text-neutral-400">
                          7d Sent
                        </span>
                        <strong className="text-neutral-900 dark:text-white">
                          {s.sentThisWeek}
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-neutral-400">
                          7d Fail Rate
                        </span>
                        <strong
                          className={
                            s.failureRatePct >= 15
                              ? "text-rose-500"
                              : "text-neutral-900 dark:text-white"
                          }
                        >
                          {s.failureRatePct}%
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] text-neutral-400">
                          7d Reply Rate
                        </span>
                        <strong className="text-[#0dbd7f]">
                          {s.replyRatePct}%
                        </strong>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between border-t border-neutral-200 pt-2 text-[11px] text-neutral-500 dark:border-[#242424] dark:text-neutral-400">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3 text-[#0dbd7f]" />
                        {s.sendWindowStart}–{s.sendWindowEnd} ({s.timezone})
                        {s.skipSundays ? " · No Sun" : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => openSafetyEditor(s)}
                        className="font-bold text-[#0dbd7f] hover:underline"
                      >
                        Edit Limits &amp; Window
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-neutral-100 pt-4 dark:border-[#242424]">
                  {(s.wahaStatus === "SCAN_QR_CODE" ||
                    s.wahaStatus === "STARTING") && (
                    <button
                      type="button"
                      onClick={() => {
                        setPairingCode(null);
                        setQrSession(s.sessionName);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Scan QR / Link
                    </button>
                  )}

                  {s.wahaStatus === "STOPPED" || s.wahaStatus === "FAILED" ? (
                    <button
                      type="button"
                      onClick={() => handleSessionAction(s.sessionName, "start")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSessionAction(s.sessionName, "stop")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:text-neutral-200 dark:hover:bg-[#222222]"
                    >
                      <Square className="h-3.5 w-3.5" />
                      Stop
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      handleSessionAction(s.sessionName, "restart")
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:text-neutral-200 dark:hover:bg-[#222222]"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Restart
                  </button>

                  {!w.isRestricted && (
                    <button
                      type="button"
                      onClick={() => setRestrictModalSession(s)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-500/20 dark:text-rose-300"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Mark Restricted
                    </button>
                  )}

                  {s.wahaStatus === "WORKING" && (
                    <button
                      type="button"
                      onClick={() =>
                        handleSessionAction(s.sessionName, "logout")
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Logout
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDeleteSession(s.sessionName)}
                    className="ml-auto inline-flex items-center gap-1 rounded-xl border border-rose-500/30 px-2.5 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Safety Limits & Window Editor Modal */}
      {editingSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={saveSafetySettings}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#2a2a2a] dark:bg-[#181818]"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#0dbd7f]" />
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  Safety Limits — {editingSession.sessionName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingSession(null)}
                className="rounded-lg p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Daily Send Cap (default 30)
                </label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={editDailyCap}
                  onChange={(e) => setEditDailyCap(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
                {editDailyCap > 100 && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-500">
                    <AlertTriangle className="h-3 w-3" />
                    Warning: Caps above 100/day increase WhatsApp restriction risk.
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  First Connected Date (Warm-up Age)
                </label>
                <input
                  type="date"
                  value={editConnectedAt}
                  onChange={(e) => setEditConnectedAt(e.target.value)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Sending Window Start
                </label>
                <input
                  type="time"
                  value={editWindowStart}
                  onChange={(e) => setEditWindowStart(e.target.value)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Sending Window End
                </label>
                <input
                  type="time"
                  value={editWindowEnd}
                  onChange={(e) => setEditWindowEnd(e.target.value)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Time Zone
                </label>
                <select
                  value={editTimezone}
                  onChange={(e) => setEditTimezone(e.target.value)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                >
                  {!COMMON_TIMEZONES.includes(editTimezone) && (
                    <option value={editTimezone}>{editTimezone}</option>
                  )}
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Custom Holidays (YYYY-MM-DD, comma separated)
                </label>
                <input
                  type="text"
                  value={editHolidays}
                  onChange={(e) => setEditHolidays(e.target.value)}
                  placeholder="2026-12-25, 2027-01-01"
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-mono text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs dark:border-[#262626] dark:bg-[#111111]">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Skip Sundays automatically
                </span>
                <input
                  type="checkbox"
                  checked={editSkipSundays}
                  onChange={(e) => setEditSkipSundays(e.target.checked)}
                  className="h-4 w-4 accent-[#0dbd7f]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="font-medium text-neutral-700 dark:text-neutral-300">
                  Override automatic warm-up ramp-up cap
                </span>
                <input
                  type="checkbox"
                  checked={editWarmupOverride}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setOverrideConfirmOpen(true);
                    } else {
                      setEditWarmupOverride(false);
                    }
                  }}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <p className="text-[11px] text-neutral-500">
                Ramp-up schedule: Days 1–3 = 0, Days 4–7 = 20, Week 2 = 40, Week 3 = 60, Week 4+ = Daily Cap.
              </p>
            </div>

            {overrideConfirmOpen && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                <p className="font-bold">
                  Confirm Warm-up Override Risk Warning
                </p>
                <p className="mt-1">
                  Bypassing the gradual warm-up ramp-up on a new WhatsApp number
                  significantly raises the risk of an immediate ban or restriction.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditWarmupOverride(true);
                      setOverrideConfirmOpen(false);
                    }}
                    className="rounded-lg bg-amber-500 px-3 py-1 font-bold text-neutral-950"
                  >
                    I Understand, Enable Override
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverrideConfirmOpen(false)}
                    className="rounded-lg border border-neutral-300 px-3 py-1 font-semibold dark:border-[#2e2e2e]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSession(null)}
                className="rounded-xl border border-neutral-300 px-4 py-2 text-xs font-semibold text-neutral-700 dark:border-[#2e2e2e] dark:text-neutral-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-4 py-2 text-xs font-bold text-neutral-950 hover:bg-[#0aa870] disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {savingSettings ? "Saving..." : "Save Settings"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mark Restricted Modal */}
      {restrictModalSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleMarkRestricted}
            className="w-full max-w-md space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#2a2a2a] dark:bg-[#181818]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-rose-600 dark:text-rose-400">
                Restriction Recovery Mode
              </h3>
              <button
                type="button"
                onClick={() => setRestrictModalSession(null)}
                className="text-neutral-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-neutral-600 dark:text-neutral-300">
              Marking <strong>{restrictModalSession.sessionName}</strong> as
              Restricted immediately pauses active campaigns and blocks all
              campaign sends until the end date. Afterward, a reduced 7-day
              recovery warm-up schedule begins automatically.
            </p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Restricted Until Date
              </label>
              <input
                type="date"
                required
                value={restrictUntilDate}
                onChange={(e) => setRestrictUntilDate(e.target.value)}
                className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestrictModalSession(null)}
                className="rounded-xl border border-neutral-300 px-3 py-1.5 text-xs font-semibold dark:border-[#2e2e2e]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-500"
              >
                Mark Restricted
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QR Code Modal */}
      {qrSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#2a2a2a] dark:bg-[#181818]">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  Link WhatsApp — {qrSession}
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Open WhatsApp &gt; Linked Devices &gt; Link a Device
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQrSession(null);
                  setQrDataUrl(null);
                }}
                className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-[#242424] dark:hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex min-h-64 items-center justify-center rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-[#262626] dark:bg-[#111111]">
              {qrDataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qrDataUrl}
                  alt="WAHA WhatsApp QR Code"
                  className="h-56 w-56 rounded-lg bg-white p-2 shadow-xs"
                />
              ) : (
                <p className="text-center text-xs text-neutral-500 dark:text-neutral-400">
                  {qrError || "Loading QR code..."}
                </p>
              )}
            </div>

            <div className="mt-4 border-t border-neutral-100 pt-4 dark:border-[#242424]">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                <KeyRound className="h-3.5 w-3.5 text-[#0dbd7f]" />
                Or Link via Phone Pairing Code
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={pairingPhone}
                  onChange={(e) => setPairingPhone(e.target.value)}
                  placeholder="919876543210 (with country code)"
                  className="flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-1.5 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
                <button
                  type="button"
                  onClick={handleRequestPairingCode}
                  className="rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
                >
                  Get Code
                </button>
              </div>
              {pairingCode && (
                <div className="mt-2 rounded-xl border border-[#0dbd7f]/35 bg-[#0dbd7f]/10 p-2.5 text-center font-mono text-base font-bold tracking-widest text-[#0dbd7f]">
                  {pairingCode}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
