"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  Mail,
  PlugZap,
  Save,
  Send,
  Server,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";

export default function SettingsPage() {
  // WAHA Config State
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiKeyMasked, setApiKeyMasked] = useState("");
  const [defaultCountryCode, setDefaultCountryCode] = useState("");
  const [configSource, setConfigSource] = useState("env");
  const [optOutKeywords, setOptOutKeywords] = useState(
    "STOP,UNSUBSCRIBE,NOT INTERESTED"
  );
  const [optOutReplyMessage, setOptOutReplyMessage] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [webhookSecretMasked, setWebhookSecretMasked] = useState("");
  const [alertEmail, setAlertEmail] = useState("");
  const [telegramBotToken, setTelegramBotToken] = useState("");
  const [telegramBotTokenMasked, setTelegramBotTokenMasked] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [cloudApiToken, setCloudApiToken] = useState("");
  const [cloudApiTokenMasked, setCloudApiTokenMasked] = useState("");
  const [cloudApiPhoneNumberId, setCloudApiPhoneNumberId] = useState("");
  const [cloudApiVersion, setCloudApiVersion] = useState("v21.0");
  const [webhookUrlPreview, setWebhookUrlPreview] = useState(
    "http://host.docker.internal:3080/api/waha/webhook"
  );

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  // SMTP Config State
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpSecure, setSmtpSecure] = useState(false);
  const [smtpUsername, setSmtpUsername] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [smtpPasswordMasked, setSmtpPasswordMasked] = useState("");
  const [fromName, setFromName] = useState("");
  const [fromEmail, setFromEmail] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [unsubscribeEmail, setUnsubscribeEmail] = useState("");
  const [unsubscribeUrl, setUnsubscribeUrl] = useState("");
  const [dkimDomain, setDkimDomain] = useState("");
  const [dkimSelector, setDkimSelector] = useState("");
  const [dkimPrivateKey, setDkimPrivateKey] = useState("");
  const [hasDkimKey, setHasDkimKey] = useState(false);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState("");
  const [savingSmtp, setSavingSmtp] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);

  // Shared Feedback
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Account Password State
  const [name, setName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [accountMsg, setAccountMsg] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const [cfgRes, smtpRes, meRes] = await Promise.all([
        fetch("/api/waha/config"),
        fetch("/api/smtp/config"),
        fetch("/api/auth/me"),
      ]);
      if (cfgRes.ok) {
        const data = await cfgRes.json();
        setBaseUrl(data.config?.baseUrl || "");
        setApiKeyMasked(data.config?.apiKeyMasked || "");
        setDefaultCountryCode(data.config?.defaultCountryCode || "");
        setConfigSource(data.config?.source || "env");
        setOptOutKeywords(
          data.config?.optOutKeywords || "STOP,UNSUBSCRIBE,NOT INTERESTED"
        );
        setOptOutReplyMessage(data.config?.optOutReplyMessage || "");
        setWebhookSecretMasked(data.config?.webhookSecretMasked || "");
        setAlertEmail(data.config?.alertEmail || "");
        setTelegramBotTokenMasked(data.config?.telegramBotTokenMasked || "");
        setTelegramChatId(data.config?.telegramChatId || "");
        setCloudApiTokenMasked(data.config?.cloudApiTokenMasked || "");
        setCloudApiPhoneNumberId(data.config?.cloudApiPhoneNumberId || "");
        setCloudApiVersion(data.config?.cloudApiVersion || "v21.0");
      }
      if (typeof window !== "undefined") {
        setWebhookUrlPreview(`${window.location.origin}/api/waha/webhook`);
      }
      if (smtpRes.ok) {
        const s = await smtpRes.json();
        const cfg = s.config || {};
        setSmtpHost(cfg.host || "");
        setSmtpPort(cfg.port || 587);
        setSmtpSecure(Boolean(cfg.secure));
        setSmtpUsername(cfg.username || "");
        setSmtpPasswordMasked(cfg.passwordMasked || "");
        setFromName(cfg.fromName || "");
        setFromEmail(cfg.fromEmail || "");
        setReplyTo(cfg.replyTo || "");
        setUnsubscribeEmail(cfg.unsubscribeEmail || "");
        setUnsubscribeUrl(cfg.unsubscribeUrl || "");
        setDkimDomain(cfg.dkimDomain || "");
        setDkimSelector(cfg.dkimSelector || "");
        setHasDkimKey(Boolean(cfg.hasDkimKey));
        setSmtpConfigured(Boolean(cfg.configured));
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
          optOutKeywords,
          optOutReplyMessage,
          webhookSecret,
          alertEmail,
          telegramBotToken,
          telegramChatId,
          cloudApiToken,
          cloudApiPhoneNumberId,
          cloudApiVersion,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to save WAHA settings.");
        return;
      }
      setApiKey("");
      setWebhookSecret("");
      setTelegramBotToken("");
      setCloudApiToken("");
      setApiKeyMasked(data.config?.apiKeyMasked || "");
      setWebhookSecretMasked(data.config?.webhookSecretMasked || "");
      setTelegramBotTokenMasked(data.config?.telegramBotTokenMasked || "");
      setCloudApiTokenMasked(data.config?.cloudApiTokenMasked || "");
      setConfigSource("database");
      setMessage("WAHA, webhook, opt-out & alert settings saved to PostgreSQL.");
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
        `WAHA connection succeeded! Found ${data.sessionCount} session(s).`
      );
    } catch {
      setError("Network error testing WAHA connection.");
    } finally {
      setTesting(false);
    }
  }

  async function handleSaveSmtp(e: React.FormEvent) {
    e.preventDefault();
    setSavingSmtp(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/smtp/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: smtpHost,
          port: smtpPort,
          secure: smtpSecure,
          username: smtpUsername,
          password: smtpPassword,
          fromName,
          fromEmail,
          replyTo,
          unsubscribeEmail,
          unsubscribeUrl,
          dkimDomain,
          dkimSelector,
          dkimPrivateKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to save SMTP configuration.");
        return;
      }
      setSmtpPassword("");
      setDkimPrivateKey("");
      setSmtpPasswordMasked(data.config?.passwordMasked || "");
      setHasDkimKey(Boolean(data.config?.hasDkimKey));
      setSmtpConfigured(true);
      setMessage("SMTP & anti-spam configuration saved to PostgreSQL.");
    } catch {
      setError("Network error saving SMTP settings.");
    } finally {
      setSavingSmtp(false);
    }
  }

  async function handleTestSmtp(sendSample: boolean) {
    setTestingSmtp(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/smtp/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          host: smtpHost,
          port: smtpPort,
          secure: smtpSecure,
          username: smtpUsername,
          password: smtpPassword,
          fromName,
          fromEmail,
          replyTo,
          unsubscribeEmail,
          unsubscribeUrl,
          dkimDomain,
          dkimSelector,
          dkimPrivateKey,
          testRecipient: sendSample ? testEmailTo : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "SMTP verification failed.");
        return;
      }
      setMessage(data.message || "SMTP connection verified.");
    } catch {
      setError("Network error testing SMTP.");
    } finally {
      setTestingSmtp(false);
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

      {/* 1. WAHA VPS Credentials */}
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

          <div className="sm:col-span-2 rounded-xl border border-neutral-200 bg-neutral-50 p-4 space-y-3 dark:border-[#262626] dark:bg-[#111111]">
            <p className="text-xs font-bold text-neutral-800 dark:text-white">
              WAHA Webhook, Opt-Out Keywords &amp; Session Health Alerts
            </p>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Set <code className="font-mono text-[#0dbd7f]">WHATSAPP_HOOK_URL={webhookUrlPreview}</code> and{" "}
              <code className="font-mono text-[#0dbd7f]">WHATSAPP_HOOK_EVENTS=message.any,message.ack,session.status</code> in WAHA Docker to enable opt-outs, reply detection, and delivery receipts.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Opt-Out Keywords (comma-separated)
                </label>
                <input
                  type="text"
                  value={optOutKeywords}
                  onChange={(e) => setOptOutKeywords(e.target.value)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Optional Auto-Reply on Opt-Out
                </label>
                <input
                  type="text"
                  value={optOutReplyMessage}
                  onChange={(e) => setOptOutReplyMessage(e.target.value)}
                  placeholder="Leave blank for silent opt-out"
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Webhook Secret (optional, header X-Webhook-Secret)
                </label>
                <input
                  type="password"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder={
                    webhookSecretMasked
                      ? `Saved (${webhookSecretMasked})`
                      : "Optional shared secret"
                  }
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Alert Email (when session disconnects / auto-stops)
                </label>
                <input
                  type="email"
                  value={alertEmail}
                  onChange={(e) => setAlertEmail(e.target.value)}
                  placeholder="alerts@yourdomain.com"
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Telegram Bot Token (optional alerts)
                </label>
                <input
                  type="password"
                  value={telegramBotToken}
                  onChange={(e) => setTelegramBotToken(e.target.value)}
                  placeholder={
                    telegramBotTokenMasked
                      ? `Saved (${telegramBotTokenMasked})`
                      : "123456:ABC-DEF..."
                  }
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Telegram Chat ID
                </label>
                <input
                  type="text"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                  placeholder="-1001234567890"
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
              </div>
            </div>
          </div>

          <div className="sm:col-span-2 rounded-xl border border-neutral-200 bg-neutral-50 p-4 space-y-3 dark:border-[#262626] dark:bg-[#111111]">
            <p className="text-xs font-bold text-neutral-800 dark:text-white">
              Official WhatsApp Cloud API (Optional — for Cold / Marketing Scale)
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Graph API Access Token
                </label>
                <input
                  type="password"
                  value={cloudApiToken}
                  onChange={(e) => setCloudApiToken(e.target.value)}
                  placeholder={
                    cloudApiTokenMasked
                      ? `Saved (${cloudApiTokenMasked})`
                      : "EAAG..."
                  }
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Phone Number ID
                </label>
                <input
                  type="text"
                  value={cloudApiPhoneNumberId}
                  onChange={(e) => setCloudApiPhoneNumberId(e.target.value)}
                  placeholder="10523..."
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Graph API Version
                </label>
                <input
                  type="text"
                  value={cloudApiVersion}
                  onChange={(e) => setCloudApiVersion(e.target.value)}
                  placeholder="v21.0"
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-4 py-2 text-sm font-bold text-neutral-950 hover:bg-[#0aa870] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save WAHA Credentials"}
          </button>
        </div>
      </form>

      {/* 2. SMTP & Anti-Spam Email Settings */}
      <form
        onSubmit={handleSaveSmtp}
        className="space-y-5 rounded-2xl border border-neutral-200 bg-white p-6 shadow-xs dark:border-[#242424] dark:bg-[#181818]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-neutral-900 dark:text-white">
                SMTP &amp; Anti-Spam Email Configuration (Nodemailer)
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Status:{" "}
                <span
                  className={`font-semibold ${
                    smtpConfigured
                      ? "text-[#0dbd7f]"
                      : "text-amber-500"
                  }`}
                >
                  {smtpConfigured
                    ? "Saved in PostgreSQL"
                    : "Not Configured — Enter your SMTP credentials below"}
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {smtpConfigured && (
              <button
                type="button"
                onClick={async () => {
                  setError(null);
                  setMessage(null);
                  const res = await fetch("/api/smtp/config", {
                    method: "DELETE",
                  });
                  if (res.ok) {
                    setSmtpHost("");
                    setSmtpPort(587);
                    setSmtpSecure(false);
                    setSmtpUsername("");
                    setSmtpPassword("");
                    setSmtpPasswordMasked("");
                    setFromEmail("");
                    setReplyTo("");
                    setUnsubscribeEmail("");
                    setUnsubscribeUrl("");
                    setDkimDomain("");
                    setDkimSelector("");
                    setDkimPrivateKey("");
                    setHasDkimKey(false);
                    setSmtpConfigured(false);
                    setMessage("Cleared saved SMTP configuration.");
                  }
                }}
                className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-500/20"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => handleTestSmtp(false)}
              disabled={testingSmtp}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200 dark:hover:bg-[#222222]"
            >
              <PlugZap className="h-3.5 w-3.5 text-[#0dbd7f]" />
              {testingSmtp ? "Verifying..." : "Verify SMTP"}
            </button>
          </div>
        </div>

        {/* Quick SMTP Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
            Quick Fill:
          </span>
          {[
            { label: "Resend", host: "smtp.resend.com", port: 465, secure: true, user: "resend" },
            { label: "Gmail", host: "smtp.gmail.com", port: 465, secure: true, user: "" },
            { label: "Amazon SES", host: "email-smtp.us-east-1.amazonaws.com", port: 587, secure: false, user: "" },
            { label: "Mailgun", host: "smtp.mailgun.org", port: 587, secure: false, user: "" },
            { label: "Brevo", host: "smtp-relay.brevo.com", port: 587, secure: false, user: "" },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setSmtpHost(preset.host);
                setSmtpPort(preset.port);
                setSmtpSecure(preset.secure);
                if (preset.user) setSmtpUsername(preset.user);
              }}
              className="rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-300"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              SMTP Host
            </label>
            <input
              type="text"
              required
              value={smtpHost}
              onChange={(e) => setSmtpHost(e.target.value)}
              placeholder="smtp.resend.com, email-smtp.us-east-1.amazonaws.com, smtp.gmail.com"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Port &amp; TLS
            </label>
            <div className="flex gap-2">
              <input
                type="number"
                value={smtpPort}
                onChange={(e) => {
                  const p = Number(e.target.value) || 587;
                  setSmtpPort(p);
                  if (p === 465) setSmtpSecure(true);
                  if (p === 587) setSmtpSecure(false);
                }}
                className="w-24 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
              />
              <button
                type="button"
                onClick={() => setSmtpSecure((prev) => !prev)}
                className={`flex-1 rounded-xl border px-2 py-2 text-xs font-bold transition ${
                  smtpSecure
                    ? "border-[#0dbd7f] bg-[#0dbd7f]/15 text-[#0dbd7f]"
                    : "border-neutral-300 bg-neutral-50 text-neutral-700 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-300"
                }`}
              >
                {smtpSecure ? "SSL (465)" : "STARTTLS"}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              SMTP Username
            </label>
            <input
              type="text"
              value={smtpUsername}
              onChange={(e) => setSmtpUsername(e.target.value)}
              placeholder="resend / SMTP user / email"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              SMTP Password / App Password
            </label>
            <input
              type="password"
              value={smtpPassword}
              onChange={(e) => setSmtpPassword(e.target.value)}
              placeholder={
                smtpPasswordMasked
                  ? `Saved (${smtpPasswordMasked}) — leave blank to keep`
                  : "Enter SMTP password or API key"
              }
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              From Name
            </label>
            <input
              type="text"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              placeholder="Priya at Acme"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              From Email (Verified Domain)
            </label>
            <input
              type="email"
              required
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
              placeholder="hello@yourdomain.com"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Reply-To Email
            </label>
            <input
              type="email"
              value={replyTo}
              onChange={(e) => setReplyTo(e.target.value)}
              placeholder="Same as From Email if blank"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              List-Unsubscribe Email
            </label>
            <input
              type="email"
              value={unsubscribeEmail}
              onChange={(e) => setUnsubscribeEmail(e.target.value)}
              placeholder="unsubscribe@yourdomain.com"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              List-Unsubscribe URL (RFC 8058 One-Click)
            </label>
            <input
              type="url"
              value={unsubscribeUrl}
              onChange={(e) => setUnsubscribeUrl(e.target.value)}
              placeholder="https://yourdomain.com/unsubscribe (optional)"
              className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
            />
          </div>
        </div>

        {/* Optional Custom DKIM */}
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-[#262626] dark:bg-[#111111]">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-neutral-800 dark:text-white">
            <ShieldCheck className="h-4 w-4 text-[#0dbd7f]" />
            Optional DKIM Signing in Nodemailer{" "}
            {hasDkimKey && (
              <span className="rounded bg-[#0dbd7f]/15 px-1.5 py-0.5 text-[10px] text-[#0dbd7f]">
                Key Saved
              </span>
            )}
          </p>
          <p className="mb-3 text-[11px] text-neutral-500 dark:text-neutral-400">
            Leave blank if your SMTP provider (SES, Postmark, Resend, Mailgun, Google Workspace) already signs DKIM automatically.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={dkimDomain}
              onChange={(e) => setDkimDomain(e.target.value)}
              placeholder="DKIM Domain (e.g. yourdomain.com)"
              className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
            />
            <input
              type="text"
              value={dkimSelector}
              onChange={(e) => setDkimSelector(e.target.value)}
              placeholder="DKIM Selector (e.g. default or s1)"
              className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
            />
            <textarea
              rows={2}
              value={dkimPrivateKey}
              onChange={(e) => setDkimPrivateKey(e.target.value)}
              placeholder={
                hasDkimKey
                  ? "DKIM private key saved — paste new PEM to replace"
                  : "-----BEGIN RSA PRIVATE KEY----- ..."
              }
              className="rounded-xl border border-neutral-300 bg-white p-2.5 font-mono text-[11px] text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100 sm:col-span-2"
            />
          </div>
        </div>

        {/* Send Test Email */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-[#262626] dark:bg-[#111111]">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <input
              type="email"
              value={testEmailTo}
              onChange={(e) => setTestEmailTo(e.target.value)}
              placeholder="your-inbox@gmail.com (send test email)"
              className="min-w-52 flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-1.5 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
            />
            <button
              type="button"
              onClick={() => handleTestSmtp(true)}
              disabled={testingSmtp || !testEmailTo.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0dbd7f]/40 bg-[#0dbd7f]/10 px-3 py-1.5 text-xs font-semibold text-[#0dbd7f] hover:bg-[#0dbd7f]/20 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Send Test Email
            </button>
          </div>
          <button
            type="submit"
            disabled={savingSmtp}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-4 py-2 text-sm font-bold text-neutral-950 hover:bg-[#0aa870] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingSmtp ? "Saving..." : "Save SMTP Settings"}
          </button>
        </div>

        {/* Inbox Placement DNS Guide */}
        <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 text-xs text-neutral-600 dark:border-[#262626] dark:bg-[#111111] dark:text-neutral-400">
          <p className="font-bold text-neutral-800 dark:text-neutral-200">
            Inbox Placement Checklist (Prevent Spam Folder Drops)
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>
              <strong>SPF + DKIM + DMARC:</strong> Publish SPF, DKIM, and at least{" "}
              <code className="font-mono text-[#0dbd7f]">v=DMARC1; p=none;</code>{" "}
              TXT records on your sending domain matching your From Email.
            </li>
            <li>
              <strong>Use a Dedicated Relay (Recommended):</strong> Amazon SES,
              Resend, Postmark, Mailgun, or Brevo give clean IP reputation vs.
              raw VPS port 25.
            </li>
            <li>
              <strong>Warm-up Pacing:</strong> Start at 20–50 emails/day with{" "}
              <strong>Warm-up Safe</strong> delays, MX verification enabled, and
              rotated subject/body variants.
            </li>
          </ul>
        </div>
      </form>

      {/* 3. Account Security */}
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
