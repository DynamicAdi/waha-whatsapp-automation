"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  PlugZap,
  Save,
  Server,
  ShieldAlert,
} from "lucide-react";

export default function SettingsPage() {
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiKeyMasked, setApiKeyMasked] = useState("");
  const [defaultCountryCode, setDefaultCountryCode] = useState("");
  const [configSource, setConfigSource] = useState("env");

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [accountMsg, setAccountMsg] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const [cfgRes, meRes] = await Promise.all([
        fetch("/api/waha/config"),
        fetch("/api/auth/me"),
      ]);
      if (cfgRes.ok) {
        const data = await cfgRes.json();
        setBaseUrl(data.config?.baseUrl || "");
        setApiKeyMasked(data.config?.apiKeyMasked || "");
        setDefaultCountryCode(data.config?.defaultCountryCode || "");
        setConfigSource(data.config?.source || "env");
      }
      if (meRes.ok) {
        const me = await meRes.json();
        setName(me.user?.name || "");
      }
    }
    void load();
  }, []);

  async function handleSaveWaha(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/waha/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl,
          apiKey,
          defaultCountryCode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to save settings.");
        return;
      }
      setApiKey("");
      setApiKeyMasked(data.config?.apiKeyMasked || "");
      setConfigSource("database");
      setMessage("WAHA server credentials saved to PostgreSQL.");
    } catch {
      setError("Network error saving settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/waha/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl, apiKey }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Unable to connect to WAHA.");
        return;
      }
      setMessage(
        `Connection succeeded! Found ${data.sessionCount} WAHA session(s).`
      );
    } catch {
      setError("Network error testing WAHA connection.");
    } finally {
      setTesting(false);
    }
  }

  async function handleUpdateAccount(e: React.FormEvent) {
    e.preventDefault();
    setAccountMsg(null);
    setError(null);
    const res = await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to update account.");
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setAccountMsg("Account credentials updated.");
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {error && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-500" />
          <span>{error}</span>
        </div>
      )}

      {message && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#0dbd7f]/35 bg-[#0dbd7f]/10 px-4 py-3 text-sm text-neutral-900 dark:text-[#0dbd7f]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0dbd7f]" />
          <span>{message}</span>
        </div>
      )}

      <form
        onSubmit={handleSaveWaha}
        className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs dark:border-[#242424] dark:bg-[#181818]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-neutral-900 dark:text-white">
                VPS WAHA API Credentials
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Active source:{" "}
                <span className="font-semibold text-neutral-700 dark:text-[#0dbd7f]">
                  {configSource === "database"
                    ? "Saved in PostgreSQL"
                    : "Environment (.env)"}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200 dark:hover:bg-[#222222]"
          >
            <PlugZap className="h-3.5 w-3.5 text-[#0dbd7f]" />
            {testing ? "Testing..." : "Test Connection"}
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              WAHA Server Base URL
            </label>
            <input
              type="url"
              required
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://waha:3000 or https://waha.your-vps.com"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
            <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
              When deployed with the included Docker Compose on your VPS, use{" "}
              <code className="font-mono text-[#0dbd7f]">http://waha:3000</code>{" "}
              (internal Docker network) or your public WAHA URL.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              WAHA API Key (<code className="font-mono">X-Api-Key</code>)
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                apiKeyMasked
                  ? `Saved (${apiKeyMasked}) — leave blank to keep`
                  : "Enter WAHA_API_KEY"
              }
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Default Country Code
            </label>
            <input
              type="text"
              value={defaultCountryCode}
              onChange={(e) =>
                setDefaultCountryCode(e.target.value.replace(/\D/g, ""))
              }
              placeholder="e.g. 91 or 1"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-4 py-2 text-sm font-bold text-neutral-950 hover:bg-[#0aa870] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save Credentials"}
          </button>
        </div>
      </form>

      <form
        onSubmit={handleUpdateAccount}
        className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs dark:border-[#242424] dark:bg-[#181818]"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-neutral-900 dark:text-white">
              JWT Account Security
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Update your admin display name or password
            </p>
          </div>
        </div>

        {accountMsg && (
          <div className="rounded-xl border border-[#0dbd7f]/35 bg-[#0dbd7f]/10 px-3 py-2 text-xs font-semibold text-[#0dbd7f]">
            {accountMsg}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Current Password
            </label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Required to change password"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              New Password
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min 6 characters"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-4 py-2 text-sm font-bold text-neutral-950 hover:bg-[#0aa870]"
          >
            Update Account
          </button>
        </div>
      </form>
    </div>
  );
}
