"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  LogOut,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  RotateCw,
  Search,
  Smartphone,
  Square,
  Trash2,
  X,
} from "lucide-react";

interface WahaSession {
  name: string;
  status: string;
  me?: { id?: string; pushName?: string } | null;
  engine?: { engine?: string };
}

export default function SessionsPage() {
  const [sessions, setSessions] = useState<WahaSession[]>([]);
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

  const loadSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/waha/sessions");
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to connect to WAHA API.");
        setSessions([]);
      } else {
        setError(null);
        const list: WahaSession[] = Array.isArray(data.sessions)
          ? data.sessions
          : [];
        setSessions(list);
        setBaseUrl(data.baseUrl || "");
        if (list.length > 0) {
          const working = list.find((s) => s.status === "WORKING");
          setCheckSession(working?.name || list[0].name);
        }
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

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setCreating(true);
    try {
      const res = await fetch("/api/waha/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newSessionName.trim() || "default" }),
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
            WAHA WhatsApp Numbers &amp; Sessions
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Connected to{" "}
            <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-neutral-700 dark:bg-[#111111] dark:text-[#0dbd7f]">
              {baseUrl || "Configured WAHA URL"}
            </code>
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
            Use <code className="font-mono">default</code> for WAHA Core, or any
            custom alias on WAHA Plus.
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
              : "Not linked yet";
            return (
              <div
                key={s.name}
                className="flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                          {s.name}
                        </h3>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            s.status === "WORKING"
                              ? "bg-[#0dbd7f]/15 text-[#0dbd7f]"
                              : s.status === "SCAN_QR_CODE"
                                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                : s.status === "FAILED"
                                  ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                  : "bg-neutral-100 text-neutral-700 dark:bg-[#222222] dark:text-neutral-300"
                          }`}
                        >
                          {s.status}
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
                </div>

                <div className="mt-5 flex flex-wrap gap-2 border-t border-neutral-100 pt-4 dark:border-[#242424]">
                  {(s.status === "SCAN_QR_CODE" || s.status === "STARTING") && (
                    <button
                      type="button"
                      onClick={() => {
                        setPairingCode(null);
                        setQrSession(s.name);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Scan QR / Link
                    </button>
                  )}

                  {s.status === "STOPPED" || s.status === "FAILED" ? (
                    <button
                      type="button"
                      onClick={() => handleSessionAction(s.name, "start")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSessionAction(s.name, "stop")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:text-neutral-200 dark:hover:bg-[#222222]"
                    >
                      <Square className="h-3.5 w-3.5" />
                      Stop
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleSessionAction(s.name, "restart")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:text-neutral-200 dark:hover:bg-[#222222]"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    Restart
                  </button>

                  {s.status === "WORKING" && (
                    <button
                      type="button"
                      onClick={() => handleSessionAction(s.name, "logout")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Logout
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDeleteSession(s.name)}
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
