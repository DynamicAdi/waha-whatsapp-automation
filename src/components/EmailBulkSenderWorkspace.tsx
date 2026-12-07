"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Papa from "papaparse";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  ListPlus,
  Mail,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserPlus,
  X,
} from "lucide-react";
import AttachmentPicker, {
  EMPTY_ATTACHMENT,
  type AttachmentValue,
} from "@/components/AttachmentPicker";
import RichTextEditor from "@/components/RichTextEditor";
import {
  analyzeEmailSpamRisk,
  interpolateEmailTemplate,
  normalizeEmail,
  parseManualEmails,
  stripHtmlTags,
} from "@/lib/email";

interface SmtpStatus {
  host: string;
  port: number;
  secure: boolean;
  fromName: string;
  fromEmail: string;
  hasPassword: boolean;
  hasDkimKey: boolean;
  dkimSelector?: string;
  unsubscribeEmail: string;
  unsubscribeUrl: string;
}

interface QueuedEmailRecipient {
  email: string;
  name?: string | null;
  variables?: Record<string, string>;
  source: "CSV" | "MANUAL";
}

interface SavedContactList {
  id: string;
  name: string;
  channel: string;
  sourceType: string;
  fileName?: string | null;
  totalContacts: number;
  createdAt: string;
}

interface ActiveEmailCampaign {
  id: string;
  name: string;
  status: "DRAFT" | "RUNNING" | "PAUSED" | "COMPLETED" | "CANCELLED" | "FAILED";
  totalCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  liveState?: {
    active: boolean;
    action: string;
    currentEmail?: string;
    nextSendAt?: number;
    delaySeconds?: number;
  } | null;
}

const EMAIL_DELAY_PRESETS = [
  {
    id: "warmup_safe",
    label: "Warm-up Safe",
    minDelaySec: 20,
    maxDelaySec: 45,
    batchSize: 15,
    batchPauseSec: 120,
  },
  {
    id: "balanced",
    label: "Balanced",
    minDelaySec: 10,
    maxDelaySec: 25,
    batchSize: 25,
    batchPauseSec: 90,
  },
  {
    id: "fast",
    label: "Fast",
    minDelaySec: 4,
    maxDelaySec: 10,
    batchSize: 40,
    batchPauseSec: 45,
  },
] as const;

function guessEmailColumn(headers: string[]): string {
  const candidates = ["email", "e-mail", "mail", "email_address", "recipient"];
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const c of candidates) {
    const idx = lower.findIndex((h) => h === c || h.includes(c));
    if (idx !== -1) return headers[idx];
  }
  return headers[0] || "";
}

function guessNameColumn(headers: string[]): string {
  const candidates = ["name", "full_name", "fullname", "first_name", "customer"];
  const lower = headers.map((h) => h.toLowerCase().trim());
  for (const c of candidates) {
    const idx = lower.findIndex((h) => h === c || h.includes(c));
    if (idx !== -1) return headers[idx];
  }
  return "";
}

export default function EmailBulkSenderWorkspace() {
  const searchParams = useSearchParams();
  const initialListId = searchParams.get("listId");

  const [smtpConfig, setSmtpConfig] = useState<SmtpStatus | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);

  const [audienceTab, setAudienceTab] = useState<"csv" | "manual" | "saved">("csv");
  const [recipients, setRecipients] = useState<QueuedEmailRecipient[]>([]);
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRawRows, setCsvRawRows] = useState<Record<string, string>[]>([]);
  const [emailCol, setEmailCol] = useState("");
  const [nameCol, setNameCol] = useState("");
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [savedLists, setSavedLists] = useState<SavedContactList[]>([]);

  const [quickEmail, setQuickEmail] = useState("");
  const [quickName, setQuickName] = useState("");
  const [bulkManualText, setBulkManualText] = useState("");
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);

  const [campaignName, setCampaignName] = useState(
    () => `Email Outreach ${new Date().toLocaleDateString()}`
  );
  const [subjects, setSubjects] = useState<string[]>([
    "Quick question for {{name}}",
    "Following up with you, {{name}}",
  ]);
  const [bodies, setBodies] = useState<string[]>([
    "<p>Hi <strong>{{name}}</strong>,</p><p>Hope your week is going well. I wanted to reach out personally with a quick update tailored for {{company}}.</p><p>Happy to share more details if helpful—just reply to this email.</p>",
    "<p>Hello {{name}},</p><p>Reaching out briefly to share our latest update. Let me know if you'd like to connect this week.</p><p>Best regards,</p>",
  ]);
  const [activeBodyIndex, setActiveBodyIndex] = useState(0);
  const [rotationMode, setRotationMode] = useState<"ROUND_ROBIN" | "RANDOM">(
    "ROUND_ROBIN"
  );
  const [contentType, setContentType] = useState<"MIXED" | "TEXT">("MIXED");

  const [minDelaySec, setMinDelaySec] = useState(20);
  const [maxDelaySec, setMaxDelaySec] = useState(45);
  const [batchSize, setBatchSize] = useState(15);
  const [batchPauseSec, setBatchPauseSec] = useState(120);
  const [verifyMx, setVerifyMx] = useState(true);
  const [includeUnsubscribe, setIncludeUnsubscribe] = useState(true);
  const [attachment, setAttachment] =
    useState<AttachmentValue>(EMPTY_ATTACHMENT);

  const [launching, setLaunching] = useState(false);
  const [savingList, setSavingList] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [activeCampaign, setActiveCampaign] =
    useState<ActiveEmailCampaign | null>(null);
  const [countdownSec, setCountdownSec] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const activePresetId = useMemo(() => {
    const found = EMAIL_DELAY_PRESETS.find(
      (p) =>
        p.minDelaySec === minDelaySec &&
        p.maxDelaySec === maxDelaySec &&
        p.batchSize === batchSize &&
        p.batchPauseSec === batchPauseSec
    );
    return found?.id ?? "custom";
  }, [minDelaySec, maxDelaySec, batchSize, batchPauseSec]);

  const spamReport = useMemo(
    () => analyzeEmailSpamRisk(subjects, bodies),
    [subjects, bodies]
  );

  function downloadDemoCsv() {
    const csvContent = [
      "email,name,company",
      "priya@acme-example.com,Priya Sharma,Acme Labs",
      "marcus@northstar-example.com,Marcus Lee,Northstar Co",
      "elena@beacon-example.com,Elena Vance,Beacon Studio",
    ].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "demo-email-contacts.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const loadInitialData = useCallback(async () => {
    try {
      const [smtpRes, listsRes, campsRes] = await Promise.all([
        fetch("/api/smtp/config"),
        fetch("/api/contacts?channel=EMAIL"),
        fetch("/api/email-campaigns"),
      ]);

      if (smtpRes.ok) {
        const data = await smtpRes.json();
        setSmtpConfig(data.config ?? null);
      }

      if (listsRes.ok) {
        const listsData = await listsRes.json();
        setSavedLists(listsData.contactLists || []);
      }

      if (campsRes.ok) {
        const campsData = await campsRes.json();
        const campaigns: ActiveEmailCampaign[] = campsData.campaigns || [];
        const runningOrPaused = campaigns.find(
          (c) => c.status === "RUNNING" || c.status === "PAUSED"
        );
        if (runningOrPaused) {
          const detailRes = await fetch(
            `/api/email-campaigns/${runningOrPaused.id}`
          );
          if (detailRes.ok) {
            const detailData = await detailRes.json();
            setActiveCampaign(detailData.campaign);
          }
        }
      }
    } catch {
      setErrorBanner("Network error loading email workspace.");
    } finally {
      setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadInitialData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadInitialData]);

  const loadSavedList = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/contacts/${id}`);
      if (!res.ok) return;
      const data = await res.json();
      const list = data.contactList;
      if (!list) return;
      const loaded: QueuedEmailRecipient[] = (list.contacts || [])
        .filter((c: { email?: string | null }) => Boolean(c.email))
        .map(
          (c: {
            email: string;
            name?: string | null;
            variables?: Record<string, string> | null;
            source?: string;
          }) => ({
            email: c.email,
            name: c.name,
            variables:
              c.variables && typeof c.variables === "object" ? c.variables : {},
            source: c.source === "MANUAL" ? "MANUAL" : "CSV",
          })
        );
      setRecipients(loaded);
      setSelectedListId(list.id);
      setCsvFileName(list.fileName || list.name);
      if (Array.isArray(list.rawCsvHeader)) {
        setCsvHeaders(list.rawCsvHeader);
      }
      setSuccessBanner(`Loaded ${loaded.length} emails from "${list.name}".`);
    } catch {
      setErrorBanner("Failed to load selected email list.");
    }
  }, []);

  useEffect(() => {
    if (!initialListId) return;
    const t = setTimeout(() => {
      void loadSavedList(initialListId);
    }, 0);
    return () => clearTimeout(t);
  }, [initialListId, loadSavedList]);

  const activeCampaignId = activeCampaign?.id;
  const activeCampaignStatus = activeCampaign?.status;
  const activeNextSendAt = activeCampaign?.liveState?.nextSendAt;

  useEffect(() => {
    if (!activeCampaignId || activeCampaignStatus !== "RUNNING") {
      return;
    }
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/email-campaigns/${activeCampaignId}`);
        if (res.ok) {
          const data = await res.json();
          setActiveCampaign(data.campaign);
        }
      } catch {
        // ignore transient poll error
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [activeCampaignId, activeCampaignStatus]);

  useEffect(() => {
    if (!activeNextSendAt || activeCampaignStatus !== "RUNNING") {
      return;
    }
    const tick = () => {
      const diff = Math.max(
        0,
        Math.ceil((activeNextSendAt - Date.now()) / 1000)
      );
      setCountdownSec(diff);
    };
    const initTimer = setTimeout(tick, 0);
    const timer = setInterval(tick, 500);
    return () => {
      clearTimeout(initTimer);
      clearInterval(timer);
    };
  }, [activeNextSendAt, activeCampaignStatus]);

  const applyCsvMapping = useCallback(
    (rows: Record<string, string>[], eCol: string, nCol: string) => {
      if (!eCol || rows.length === 0) return;
      setRecipients((prev) => {
        const manualOnly = prev.filter((r) => r.source === "MANUAL");
        const seen = new Set(manualOnly.map((r) => r.email));
        const csvMapped: QueuedEmailRecipient[] = [];

        for (const row of rows) {
          const rawEmail = String(row[eCol] ?? "");
          const normalized = normalizeEmail(rawEmail);
          if (!normalized || seen.has(normalized)) continue;
          seen.add(normalized);

          const vars: Record<string, string> = {};
          for (const [k, v] of Object.entries(row)) {
            if (v !== undefined && v !== null && String(v).trim() !== "") {
              vars[k.trim()] = String(v).trim();
            }
          }

          csvMapped.push({
            email: normalized,
            name: nCol && row[nCol] ? String(row[nCol]).trim() : null,
            variables: vars,
            source: "CSV",
          });
        }
        return [...csvMapped, ...manualOnly];
      });
    },
    []
  );

  function handleCsvFile(file: File) {
    setErrorBanner(null);
    setSuccessBanner(null);
    setSelectedListId(null);

    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const headers = results.meta.fields || [];
        const rows = results.data || [];
        if (headers.length === 0 || rows.length === 0) {
          setErrorBanner("CSV file appears empty or has no header row.");
          return;
        }
        const guessedEmail = guessEmailColumn(headers);
        const guessedName = guessNameColumn(headers);
        setCsvFileName(file.name);
        setCsvHeaders(headers);
        setCsvRawRows(rows);
        setEmailCol(guessedEmail);
        setNameCol(guessedName);
        applyCsvMapping(rows, guessedEmail, guessedName);
      },
      error: (err) => {
        setErrorBanner(`CSV parse error: ${err.message}`);
      },
    });
  }

  function handleAddQuickManual() {
    setManualFeedback(null);
    const normalized = normalizeEmail(quickEmail);
    if (!normalized) {
      setManualFeedback("Enter a valid email address.");
      return;
    }
    setSelectedListId(null);
    setRecipients((prev) => {
      if (prev.some((r) => r.email === normalized)) {
        setManualFeedback(`Email ${normalized} is already in the queue.`);
        return prev;
      }
      return [
        ...prev,
        {
          email: normalized,
          name: quickName.trim() || null,
          source: "MANUAL",
        },
      ];
    });
    setQuickEmail("");
    setQuickName("");
  }

  function handleAddBulkManual() {
    setManualFeedback(null);
    const { valid, invalid } = parseManualEmails(bulkManualText);
    if (valid.length === 0) {
      setManualFeedback(
        invalid.length > 0
          ? `No valid emails found (${invalid.length} invalid lines).`
          : "Paste one or more email addresses first."
      );
      return;
    }
    setSelectedListId(null);
    let addedCount = 0;
    setRecipients((prev) => {
      const existing = new Set(prev.map((r) => r.email));
      const additions: QueuedEmailRecipient[] = [];
      for (const item of valid) {
        if (!existing.has(item.email)) {
          existing.add(item.email);
          additions.push({
            email: item.email,
            name: item.name,
            source: "MANUAL",
          });
          addedCount++;
        }
      }
      return [...prev, ...additions];
    });
    setBulkManualText("");
    setManualFeedback(
      `Added ${addedCount} unique emails.${
        invalid.length > 0 ? ` Skipped ${invalid.length} invalid entries.` : ""
      }`
    );
  }

  function removeRecipient(email: string) {
    setSelectedListId(null);
    setRecipients((prev) => prev.filter((r) => r.email !== email));
  }

  async function handleSaveAudienceOnly() {
    if (recipients.length === 0) {
      setErrorBanner("Add email contacts before saving a list.");
      return;
    }
    setSavingList(true);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const hasCsv = recipients.some((r) => r.source === "CSV");
      const hasManual = recipients.some((r) => r.source === "MANUAL");
      const sourceType =
        hasCsv && hasManual ? "MIXED" : hasCsv ? "CSV" : "MANUAL";

      const res = await fetch("/api/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "EMAIL",
          name: csvFileName
            ? csvFileName.replace(/\.csv$/i, "")
            : `Email List ${new Date().toLocaleDateString()}`,
          sourceType,
          fileName: csvFileName,
          rawCsvHeader: csvHeaders,
          contacts: recipients,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error || "Failed to save email list.");
        return;
      }
      setSavedLists((prev) => [data.contactList, ...prev]);
      setSelectedListId(data.contactList.id);
      setSuccessBanner(
        `Saved "${data.contactList.name}" (${data.contactList.totalContacts} emails) to PostgreSQL.`
      );
    } catch {
      setErrorBanner("Failed to save email list.");
    } finally {
      setSavingList(false);
    }
  }

  async function handleLaunchCampaign(startNow: boolean) {
    setErrorBanner(null);
    setSuccessBanner(null);

    const cleanSubjects = subjects.map((s) => s.trim()).filter(Boolean);
    const cleanBodies = bodies
      .map((b) => b.trim())
      .filter((b) => stripHtmlTags(b).trim().length > 0);
    if (cleanSubjects.length === 0 || cleanBodies.length === 0) {
      setErrorBanner("Add at least one subject line and one email body.");
      return;
    }
    if (recipients.length === 0) {
      setErrorBanner("Add at least one email recipient via CSV or Manual entry.");
      return;
    }
    if (startNow && (!smtpConfig?.host || !smtpConfig?.fromEmail)) {
      setErrorBanner(
        "Configure your SMTP Host and From Email in VPS Settings before launching."
      );
      return;
    }

    const hasAttachment =
      attachment.enabled &&
      Boolean(
        attachment.source === "UPLOAD"
          ? attachment.data.trim()
          : attachment.url.trim()
      );
    if (attachment.enabled && !hasAttachment) {
      setErrorBanner(
        "Upload a file, enter an Attachment URL, or disable the attachment."
      );
      return;
    }

    setLaunching(true);
    try {
      const res = await fetch("/api/email-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name:
            campaignName.trim() ||
            `Email Blast ${new Date().toLocaleTimeString()}`,
          contactListId: selectedListId,
          recipients: selectedListId ? undefined : recipients,
          csvFileName,
          rawCsvHeader: csvHeaders,
          subjects: cleanSubjects,
          bodies: cleanBodies,
          contentType,
          rotationMode,
          minDelaySec,
          maxDelaySec,
          batchSize,
          batchPauseSec,
          verifyMx,
          includeUnsubscribe,
          attachmentUrl:
            hasAttachment && attachment.source === "URL"
              ? attachment.url.trim()
              : null,
          attachmentData:
            hasAttachment && attachment.source === "UPLOAD"
              ? attachment.data
              : null,
          attachmentMimeType: hasAttachment
            ? attachment.mimeType || null
            : null,
          attachmentFilename: hasAttachment
            ? attachment.filename.trim() || null
            : null,
          startNow,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error || "Failed to create email campaign.");
        return;
      }

      const detailRes = await fetch(`/api/email-campaigns/${data.campaign.id}`);
      if (detailRes.ok) {
        const detailData = await detailRes.json();
        setActiveCampaign(detailData.campaign);
      } else {
        setActiveCampaign(data.campaign);
      }

      setSuccessBanner(
        startNow
          ? "Email campaign launched! Sending via Nodemailer with anti-spam throttling."
          : "Email campaign saved as draft in PostgreSQL."
      );
    } catch {
      setErrorBanner("Network error launching email campaign.");
    } finally {
      setLaunching(false);
    }
  }

  async function handleCampaignAction(
    action: "start" | "resume" | "pause" | "cancel" | "retry_failed"
  ) {
    if (!activeCampaign) return;
    try {
      const res = await fetch(`/api/email-campaigns/${activeCampaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error || `Failed to ${action} campaign.`);
        return;
      }
      if (data.campaign) {
        setActiveCampaign(data.campaign);
      }
    } catch {
      setErrorBanner(`Network error during ${action}.`);
    }
  }

  const availableTokens = useMemo(() => {
    const base = new Set(["name", "email"]);
    for (const h of csvHeaders) {
      if (h.trim()) base.add(h.trim());
    }
    return Array.from(base);
  }, [csvHeaders]);

  const previewRecipient = recipients[0] || {
    email: "alex@company.com",
    name: "Alex",
    variables: { company: "Acme Labs" },
  };

  const processedCount = activeCampaign
    ? activeCampaign.sentCount +
      activeCampaign.failedCount +
      activeCampaign.skippedCount
    : 0;
  const progressPct =
    activeCampaign && activeCampaign.totalCount > 0
      ? Math.round((processedCount / activeCampaign.totalCount) * 100)
      : 0;

  const smtpConfigured = Boolean(smtpConfig?.host && smtpConfig?.fromEmail);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Quick Overview Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            SMTP Relay Status
          </p>
          <p className="mt-1 text-lg font-bold text-neutral-900 dark:text-white">
            {loadingInit ? (
              "Checking..."
            ) : smtpConfigured ? (
              <span className="text-[#0dbd7f]">Configured</span>
            ) : (
              <span className="text-amber-500">Not Configured</span>
            )}
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Queued Emails
          </p>
          <p className="mt-1 text-2xl font-bold text-[#0dbd7f]">
            {recipients.length}
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Rotation Variants
          </p>
          <p className="mt-1 text-2xl font-bold text-[#0dbd7f]">
            {subjects.filter((s) => s.trim()).length}S /{" "}
            {bodies.filter((b) => stripHtmlTags(b).trim()).length}B
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Spam Risk Check
          </p>
          <p
            className={`mt-1 text-2xl font-bold ${
              spamReport.score === "GOOD"
                ? "text-[#0dbd7f]"
                : spamReport.score === "FAIR"
                  ? "text-amber-500"
                  : "text-rose-500"
            }`}
          >
            {spamReport.score}
          </p>
        </div>
      </div>

      {!loadingInit && !smtpConfigured && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
            <div>
              <p className="font-semibold">SMTP Credentials Required</p>
              <p className="text-xs opacity-80">
                Configure your SMTP host, port, username, password, and From Email
                before launching bulk email campaigns.
              </p>
            </div>
          </div>
          <Link
            href="/dashboard/settings"
            className="inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-neutral-950 hover:bg-amber-400"
          >
            Configure SMTP in Settings
          </Link>
        </div>
      )}

      {errorBanner && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-500" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-rose-400 hover:text-rose-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {successBanner && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#0dbd7f]/35 bg-[#0dbd7f]/10 px-4 py-3 text-sm text-neutral-900 dark:text-[#0dbd7f]">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0dbd7f]" />
            <span>{successBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="text-[#0dbd7f] hover:opacity-75"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Active Email Campaign Live Runner */}
      {activeCampaign && (
        <section className="rounded-2xl border border-[#0dbd7f]/35 bg-white p-5 shadow-xs dark:bg-[#181818]">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    activeCampaign.status === "RUNNING"
                      ? "bg-[#0dbd7f]/15 text-[#0dbd7f]"
                      : activeCampaign.status === "PAUSED"
                        ? "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                        : "bg-neutral-100 text-neutral-700 dark:bg-[#222222] dark:text-neutral-300"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      activeCampaign.status === "RUNNING"
                        ? "animate-pulse bg-[#0dbd7f]"
                        : "bg-current"
                    }`}
                  />
                  {activeCampaign.status}
                </span>
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  {activeCampaign.name}
                </h3>
              </div>

              {activeCampaign.status === "RUNNING" &&
                activeCampaign.liveState && (
                  <p className="mt-1.5 flex items-center gap-2 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    <Clock className="h-3.5 w-3.5 text-[#0dbd7f]" />
                    {activeCampaign.liveState.action === "SLEEPING" &&
                      `Anti-spam sleep: waiting ${countdownSec}s before next email...`}
                    {activeCampaign.liveState.action === "BATCH_COOLING" &&
                      `Batch cooling pause: waiting ${countdownSec}s...`}
                    {activeCampaign.liveState.action === "VERIFYING_MX" &&
                      `Checking MX records for ${activeCampaign.liveState.currentEmail}...`}
                    {activeCampaign.liveState.action === "SENDING" &&
                      `Sending via SMTP to ${activeCampaign.liveState.currentEmail}...`}
                    {activeCampaign.liveState.action === "IDLE" &&
                      "Preparing next recipient..."}
                  </p>
                )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeCampaign.status === "RUNNING" ? (
                <button
                  type="button"
                  onClick={() => handleCampaignAction("pause")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                >
                  <Pause className="h-3.5 w-3.5" />
                  Pause
                </button>
              ) : (
                (activeCampaign.status === "PAUSED" ||
                  activeCampaign.status === "DRAFT") && (
                  <button
                    type="button"
                    onClick={() => handleCampaignAction("resume")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {activeCampaign.status === "DRAFT" ? "Start" : "Resume"}
                  </button>
                )
              )}

              {(activeCampaign.status === "RUNNING" ||
                activeCampaign.status === "PAUSED") && (
                <button
                  type="button"
                  onClick={() => handleCampaignAction("cancel")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop
                </button>
              )}

              {activeCampaign.failedCount > 0 &&
                activeCampaign.status !== "RUNNING" && (
                  <button
                    type="button"
                    onClick={() => handleCampaignAction("retry_failed")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Failed ({activeCampaign.failedCount})
                  </button>
                )}

              <a
                href={`/api/email-campaigns/${activeCampaign.id}/export`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </a>

              <Link
                href={`/dashboard/history/email/${activeCampaign.id}`}
                className="inline-flex items-center rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
              >
                Full Logs
              </Link>
            </div>
          </div>

          <div className="mt-4">
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-neutral-600 dark:text-neutral-400">
              <span>
                Progress: {processedCount} / {activeCampaign.totalCount}
              </span>
              <span>{progressPct}%</span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-[#242424]">
              <div
                className="h-full rounded-full bg-[#0dbd7f] transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[#0dbd7f]/25 bg-[#0dbd7f]/10 px-3 py-2">
                <p className="text-[11px] font-medium text-[#0dbd7f]">Sent</p>
                <p className="text-lg font-bold text-neutral-950 dark:text-white">
                  {activeCampaign.sentCount}
                </p>
              </div>
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2">
                <p className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                  Failed
                </p>
                <p className="text-lg font-bold text-rose-950 dark:text-white">
                  {activeCampaign.failedCount}
                </p>
              </div>
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2">
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                  Skipped (Bad MX)
                </p>
                <p className="text-lg font-bold text-amber-950 dark:text-white">
                  {activeCampaign.skippedCount}
                </p>
              </div>
              <div className="rounded-xl border border-neutral-200 bg-neutral-100 px-3 py-2 dark:border-[#262626] dark:bg-[#111111]">
                <p className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                  Remaining
                </p>
                <p className="text-lg font-bold text-neutral-900 dark:text-white">
                  {Math.max(0, activeCampaign.totalCount - processedCount)}
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Main Composer Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {/* 1. SMTP Sender Identity */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
                  <Mail className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    1. SMTP Sender Identity (Nodemailer)
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Aligned From, Reply-To, DKIM &amp; pooled TLS transport
                  </p>
                </div>
              </div>
              <Link
                href="/dashboard/settings"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
              >
                Configure SMTP
              </Link>
            </div>

            {smtpConfigured ? (
              <div className="grid gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 text-xs dark:border-[#262626] dark:bg-[#111111] sm:grid-cols-3">
                <div>
                  <p className="text-neutral-400">Sender Identity</p>
                  <p className="mt-0.5 truncate font-semibold text-neutral-900 dark:text-white">
                    {smtpConfig?.fromName} &lt;{smtpConfig?.fromEmail}&gt;
                  </p>
                </div>
                <div>
                  <p className="text-neutral-400">SMTP Relay</p>
                  <p className="mt-0.5 truncate font-mono text-neutral-800 dark:text-neutral-200">
                    {smtpConfig?.host}:{smtpConfig?.port} (
                    {smtpConfig?.secure ? "SSL" : "STARTTLS"})
                  </p>
                </div>
                <div>
                  <p className="text-neutral-400">DKIM Signing</p>
                  <p className="mt-0.5 font-semibold text-[#0dbd7f]">
                    {smtpConfig?.hasDkimKey
                      ? `Enabled (${smtpConfig.dkimSelector})`
                      : "Relay-managed / Optional"}
                  </p>
                </div>
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-3 text-xs text-neutral-500 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-400">
                No SMTP configured yet. Click <strong>Configure SMTP</strong>{" "}
                above to add your SMTP host, credentials, and sender address.
              </p>
            )}
          </section>

          {/* 2. Audience (CSV + Manual + Saved) */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    2. Audience — CSV Upload &amp; Manual Emails
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Upload email CSV, add manual addresses, or reuse saved lists
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[#0dbd7f]/15 px-3 py-1 text-xs font-bold text-[#0dbd7f]">
                  {recipients.length} Queued
                </span>
                {recipients.length > 0 && (
                  <button
                    type="button"
                    onClick={handleSaveAudienceOnly}
                    disabled={savingList}
                    className="inline-flex items-center gap-1 rounded-xl border border-neutral-300 px-2.5 py-1 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 disabled:opacity-50 dark:border-[#2e2e2e] dark:text-neutral-200 dark:hover:bg-[#222222]"
                  >
                    <ListPlus className="h-3.5 w-3.5" />
                    {savingList ? "Saving..." : "Save to DB"}
                  </button>
                )}
              </div>
            </div>

            <div className="mb-4 flex rounded-xl border border-neutral-200 bg-neutral-100 p-1 dark:border-[#262626] dark:bg-[#111111]">
              <button
                type="button"
                onClick={() => setAudienceTab("csv")}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  audienceTab === "csv"
                    ? "bg-[#0dbd7f] text-neutral-950"
                    : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
                }`}
              >
                Upload CSV
              </button>
              <button
                type="button"
                onClick={() => setAudienceTab("manual")}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  audienceTab === "manual"
                    ? "bg-[#0dbd7f] text-neutral-950"
                    : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
                }`}
              >
                Manual Emails
              </button>
              <button
                type="button"
                onClick={() => setAudienceTab("saved")}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                  audienceTab === "saved"
                    ? "bg-[#0dbd7f] text-neutral-950"
                    : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-200"
                }`}
              >
                Saved Lists ({savedLists.length})
              </button>
            </div>

            {audienceTab === "csv" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 dark:border-[#262626] dark:bg-[#111111]">
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    Need a sample template? Download the demo CSV with{" "}
                    <code className="font-mono text-[#0dbd7f]">email, name, company</code>.
                  </p>
                  <button
                    type="button"
                    onClick={downloadDemoCsv}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0dbd7f]/40 bg-[#0dbd7f]/10 px-2.5 py-1 text-xs font-semibold text-[#0dbd7f] transition hover:bg-[#0dbd7f]/20"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download Demo CSV
                  </button>
                </div>

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) handleCsvFile(f);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-neutral-300 bg-neutral-50/70 px-4 py-6 text-center transition hover:border-[#0dbd7f] hover:bg-[#0dbd7f]/5 dark:border-[#2e2e2e] dark:bg-[#111111] dark:hover:border-[#0dbd7f]"
                >
                  <Upload className="mb-2 h-6 w-6 text-[#0dbd7f]" />
                  <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                    {csvFileName
                      ? `Loaded: ${csvFileName}`
                      : "Click to upload email CSV or drag and drop"}
                  </p>
                  <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                    Include an email column (e.g.{" "}
                    <code className="font-mono">email</code>,{" "}
                    <code className="font-mono">name</code>,{" "}
                    <code className="font-mono">company</code>)
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleCsvFile(f);
                    }}
                  />
                </div>

                {csvHeaders.length > 0 && (
                  <div className="grid gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-[#262626] dark:bg-[#111111] sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Email Column
                      </label>
                      <select
                        value={emailCol}
                        onChange={(e) => {
                          setEmailCol(e.target.value);
                          applyCsvMapping(csvRawRows, e.target.value, nameCol);
                        }}
                        className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                      >
                        {csvHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Name Column (optional)
                      </label>
                      <select
                        value={nameCol}
                        onChange={(e) => {
                          setNameCol(e.target.value);
                          applyCsvMapping(csvRawRows, emailCol, e.target.value);
                        }}
                        className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                      >
                        <option value="">-- None --</option>
                        {csvHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>
            )}

            {audienceTab === "manual" && (
              <div className="space-y-4">
                <div className="grid gap-2 sm:grid-cols-12">
                  <input
                    type="email"
                    value={quickEmail}
                    onChange={(e) => setQuickEmail(e.target.value)}
                    placeholder="Email e.g. priya@company.com"
                    className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100 dark:placeholder:text-neutral-500 sm:col-span-5"
                  />
                  <input
                    type="text"
                    value={quickName}
                    onChange={(e) => setQuickName(e.target.value)}
                    placeholder="Name (optional)"
                    className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100 dark:placeholder:text-neutral-500 sm:col-span-4"
                  />
                  <button
                    type="button"
                    onClick={handleAddQuickManual}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-2 text-sm font-bold text-neutral-950 hover:bg-[#0aa870] sm:col-span-3"
                  >
                    <UserPlus className="h-4 w-4" />
                    Add Email
                  </button>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                    Or Paste Multiple Emails (one per line, or{" "}
                    <code className="font-mono">email, name</code>)
                  </label>
                  <textarea
                    rows={4}
                    value={bulkManualText}
                    onChange={(e) => setBulkManualText(e.target.value)}
                    placeholder={"priya@acme.com, Priya\nmarcus@northstar.com | Marcus\nelena@beacon.com"}
                    className="w-full rounded-xl border border-neutral-300 bg-white p-3 font-mono text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100 dark:placeholder:text-neutral-500"
                  />
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-xs text-neutral-500 dark:text-neutral-400">
                      {manualFeedback || "Duplicates are automatically removed."}
                    </span>
                    <button
                      type="button"
                      onClick={handleAddBulkManual}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200 dark:hover:bg-[#222222]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Append to Queue
                    </button>
                  </div>
                </div>
              </div>
            )}

            {audienceTab === "saved" && (
              <div className="space-y-2">
                {savedLists.length === 0 ? (
                  <p className="rounded-xl bg-neutral-50 p-4 text-center text-xs text-neutral-500 dark:bg-[#111111] dark:text-neutral-400">
                    No saved email lists yet. Upload a CSV or save a manual list.
                  </p>
                ) : (
                  <div className="max-h-56 divide-y divide-neutral-100 overflow-y-auto rounded-xl border border-neutral-200 dark:divide-[#242424] dark:border-[#262626]">
                    {savedLists.map((list) => (
                      <div
                        key={list.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-neutral-50 dark:hover:bg-[#202020]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-neutral-800 dark:text-neutral-200">
                            {list.name}
                          </p>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400">
                            {list.totalContacts} emails · {list.sourceType}
                            {list.fileName ? ` · ${list.fileName}` : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => loadSavedList(list.id)}
                          className="shrink-0 rounded-lg bg-[#0dbd7f]/15 px-3 py-1 text-xs font-semibold text-[#0dbd7f] hover:bg-[#0dbd7f]/25"
                        >
                          Load List
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {recipients.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                    Email Queue Preview ({recipients.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setRecipients([]);
                      setSelectedListId(null);
                      setCsvFileName(null);
                      setCsvHeaders([]);
                      setCsvRawRows([]);
                    }}
                    className="text-xs font-medium text-rose-500 hover:text-rose-400"
                  >
                    Clear All
                  </button>
                </div>
                <div className="max-h-52 overflow-auto rounded-xl border border-neutral-200 dark:border-[#262626]">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-neutral-50 text-neutral-600 dark:bg-[#111111] dark:text-neutral-400">
                      <tr>
                        <th className="px-3 py-2 font-semibold">#</th>
                        <th className="px-3 py-2 font-semibold">Email</th>
                        <th className="px-3 py-2 font-semibold">Name</th>
                        <th className="px-3 py-2 font-semibold">Source</th>
                        <th className="px-3 py-2 text-right font-semibold">
                          Remove
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 dark:divide-[#242424]">
                      {recipients.slice(0, 100).map((r, idx) => (
                        <tr
                          key={r.email}
                          className="hover:bg-neutral-50 dark:hover:bg-[#202020]"
                        >
                          <td className="px-3 py-1.5 text-neutral-400">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-neutral-800 dark:text-neutral-200">
                            {r.email}
                          </td>
                          <td className="px-3 py-1.5 text-neutral-700 dark:text-neutral-300">
                            {r.name || "—"}
                          </td>
                          <td className="px-3 py-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                r.source === "CSV"
                                  ? "bg-[#0dbd7f]/15 text-[#0dbd7f]"
                                  : "bg-neutral-200 text-neutral-700 dark:bg-[#262626] dark:text-neutral-300"
                              }`}
                            >
                              {r.source}
                            </span>
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => removeRecipient(r.email)}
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
              </div>
            )}
          </section>

          {/* 3. Subject & Body Rotation + Spam Check */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
                  <Shuffle className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    3. Subject &amp; Email Body Rotation
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Rotate subjects &amp; copy to avoid identical bulk fingerprints
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-100 p-1 dark:border-[#262626] dark:bg-[#111111]">
                  <button
                    type="button"
                    onClick={() => setContentType("MIXED")}
                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                      contentType === "MIXED"
                        ? "bg-[#0dbd7f] text-neutral-950"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    Multipart (Best)
                  </button>
                  <button
                    type="button"
                    onClick={() => setContentType("TEXT")}
                    className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                      contentType === "TEXT"
                        ? "bg-[#0dbd7f] text-neutral-950"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    Plain Text
                  </button>
                </div>

                <div className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-100 p-1 dark:border-[#262626] dark:bg-[#111111]">
                  <button
                    type="button"
                    onClick={() => setRotationMode("ROUND_ROBIN")}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      rotationMode === "ROUND_ROBIN"
                        ? "bg-[#0dbd7f] text-neutral-950"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    Sequential
                  </button>
                  <button
                    type="button"
                    onClick={() => setRotationMode("RANDOM")}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      rotationMode === "RANDOM"
                        ? "bg-[#0dbd7f] text-neutral-950"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    Random
                  </button>
                </div>
              </div>
            </div>

            {/* Subject Rotation */}
            <div className="mb-5 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                  Subject Line Variants ({subjects.length})
                </label>
                <button
                  type="button"
                  onClick={() => setSubjects((prev) => [...prev, ""])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0dbd7f] hover:opacity-80"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Subject
                </button>
              </div>
              {subjects.map((sub, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    type="text"
                    value={sub}
                    onChange={(e) =>
                      setSubjects((prev) =>
                        prev.map((s, i) => (i === idx ? e.target.value : s))
                      )
                    }
                    placeholder={`Subject variant #${idx + 1} (e.g. Quick note for {{name}})`}
                    className="flex-1 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                  />
                  {subjects.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSubjects((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded-xl border border-neutral-200 px-2.5 text-rose-500 hover:bg-rose-500/10 dark:border-[#2e2e2e]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Body Variants (Rich Text Editor) */}
            <div className="space-y-3">
              {bodies.map((body, idx) => {
                const previewSubject = interpolateEmailTemplate(
                  subjects[idx % subjects.length] || "",
                  previewRecipient
                );
                const previewText = stripHtmlTags(
                  interpolateEmailTemplate(body, previewRecipient)
                );
                return (
                  <div
                    key={idx}
                    onFocus={() => setActiveBodyIndex(idx)}
                    className={`rounded-xl border p-3.5 transition ${
                      activeBodyIndex === idx
                        ? "border-[#0dbd7f]/70 bg-[#0dbd7f]/5"
                        : "border-neutral-200 bg-white dark:border-[#262626] dark:bg-[#111111]"
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
                        Body Variant #{idx + 1} (Rich Text)
                      </span>
                      {bodies.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setBodies((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs text-rose-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Remove
                        </button>
                      )}
                    </div>
                    <RichTextEditor
                      value={body}
                      onFocus={() => setActiveBodyIndex(idx)}
                      onChange={(html) =>
                        setBodies((prev) =>
                          prev.map((b, i) => (i === idx ? html : b))
                        )
                      }
                      availableTokens={availableTokens}
                      placeholder="Write a natural, conversational email... Use {{name}} for personalization"
                    />
                    <div className="mt-2 max-h-16 overflow-y-auto rounded-lg bg-neutral-50 px-2.5 py-1.5 text-[11px] text-neutral-600 dark:bg-[#181818] dark:text-neutral-400">
                      <span className="font-semibold text-[#0dbd7f]">
                        Preview ({previewSubject}):{" "}
                      </span>
                      <span className="whitespace-pre-wrap">
                        {previewText || "—"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setBodies((prev) => [...prev, ""]);
                setActiveBodyIndex(bodies.length);
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-dashed border-[#0dbd7f]/60 bg-[#0dbd7f]/10 px-3.5 py-2 text-xs font-semibold text-[#0dbd7f] hover:bg-[#0dbd7f]/20"
            >
              <Plus className="h-4 w-4" />
              Add Email Body Variant
            </button>

            <AttachmentPicker
              value={attachment}
              onChange={setAttachment}
              onError={(msg) => setErrorBanner(msg)}
              label="Attach File or Media to Email (Upload or URL)"
              hint="Sent as an email attachment via Nodemailer (supports local files up to 5 MB or public URLs)."
            />

            {/* Spam Deliverability Check */}
            <div className="mt-4 rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 dark:border-[#262626] dark:bg-[#111111]">
              <div className="flex items-center gap-2 text-xs font-bold text-neutral-800 dark:text-white">
                <ShieldCheck className="h-4 w-4 text-[#0dbd7f]" />
                Inbox Deliverability Check:{" "}
                <span
                  className={
                    spamReport.score === "GOOD"
                      ? "text-[#0dbd7f]"
                      : spamReport.score === "FAIR"
                        ? "text-amber-500"
                        : "text-rose-500"
                  }
                >
                  {spamReport.score}
                </span>
              </div>
              {spamReport.warnings.length === 0 ? (
                <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  Great! Copy looks natural, personalized, and free of common spam triggers.
                </p>
              ) : (
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-amber-700 dark:text-amber-300">
                  {spamReport.warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>

        {/* Right 4 Columns: Anti-Spam Throttling & Launch */}
        <div className="space-y-6 lg:col-span-4">
          <section className="sticky top-20 space-y-5 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Anti-Spam Throttling &amp; Launch
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Human-paced SMTP sending protects sender reputation
                </p>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Campaign Name
              </label>
              <input
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                  Delay Presets
                </p>
                {activePresetId === "custom" && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-300">
                    Custom
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {EMAIL_DELAY_PRESETS.map((preset) => {
                  const selected = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setMinDelaySec(preset.minDelaySec);
                        setMaxDelaySec(preset.maxDelaySec);
                        setBatchSize(preset.batchSize);
                        setBatchPauseSec(preset.batchPauseSec);
                      }}
                      className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-bold transition ${
                        selected
                          ? "border-[#0dbd7f] bg-[#0dbd7f] text-neutral-950"
                          : "border-neutral-200 bg-neutral-50 text-neutral-700 hover:border-[#0dbd7f]/60 hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-300 dark:hover:border-[#0dbd7f]/60 dark:hover:text-[#0dbd7f]"
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                  Min Sleep (sec)
                </label>
                <input
                  type="number"
                  min={0}
                  max={3600}
                  value={minDelaySec}
                  onChange={(e) => setMinDelaySec(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                  Max Sleep (sec)
                </label>
                <input
                  type="number"
                  min={0}
                  max={3600}
                  value={maxDelaySec}
                  onChange={(e) => setMaxDelaySec(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                  Cool Down Every
                </label>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={batchSize}
                  onChange={(e) => setBatchSize(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
                <span className="text-[10px] text-neutral-400">
                  emails (0 = off)
                </span>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                  Cool Pause (sec)
                </label>
                <input
                  type="number"
                  min={0}
                  max={7200}
                  value={batchPauseSec}
                  onChange={(e) => setBatchPauseSec(Number(e.target.value) || 0)}
                  className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                />
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-[#262626] dark:bg-[#111111]">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                <span>Verify Domain MX (Anti-Bounce)</span>
                <input
                  type="checkbox"
                  checked={verifyMx}
                  onChange={(e) => setVerifyMx(e.target.checked)}
                  className="h-4 w-4 rounded border-neutral-300 accent-[#0dbd7f]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                <span>Attach List-Unsubscribe Header</span>
                <input
                  type="checkbox"
                  checked={includeUnsubscribe}
                  onChange={(e) => setIncludeUnsubscribe(e.target.checked)}
                  className="h-4 w-4 rounded border-neutral-300 accent-[#0dbd7f]"
                />
              </label>
            </div>

            <div className="space-y-1 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-600 dark:border-[#262626] dark:bg-[#111111] dark:text-neutral-400">
              <div className="flex justify-between">
                <span>Recipients</span>
                <span className="font-bold text-neutral-900 dark:text-white">
                  {recipients.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Rotation</span>
                <span className="font-bold text-neutral-900 dark:text-white">
                  {subjects.filter((s) => s.trim()).length}S /{" "}
                  {bodies.filter((b) => b.trim()).length}B ({rotationMode})
                </span>
              </div>
              <div className="flex justify-between">
                <span>Est. Duration</span>
                <span className="font-bold text-neutral-900 dark:text-white">
                  ~
                  {Math.ceil(
                    (recipients.length * ((minDelaySec + maxDelaySec) / 2)) / 60
                  )}{" "}
                  min
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={launching || recipients.length === 0}
                onClick={() => handleLaunchCampaign(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0dbd7f] px-4 py-3 text-sm font-bold text-neutral-950 transition hover:bg-[#0aa870] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                {launching ? "Starting Campaign..." : "Launch Email Campaign"}
              </button>
              <button
                type="button"
                disabled={launching || recipients.length === 0}
                onClick={() => handleLaunchCampaign(false)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-2 text-xs font-semibold text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-300 dark:hover:bg-[#222222]"
              >
                Save as Draft
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
