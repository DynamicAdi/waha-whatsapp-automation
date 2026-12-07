"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import Papa from "papaparse";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bold,
  Check,
  CheckCircle2,
  Clock,
  Code,
  Copy,
  Download,
  FileSpreadsheet,
  Italic,
  ListPlus,
  Pause,
  Play,
  Plus,
  Quote,
  RefreshCw,
  Send,
  ShieldAlert,
  Shuffle,
  Smartphone,
  Sparkles,
  Square,
  Strikethrough,
  Trash2,
  Upload,
  UserPlus,
  Wand2,
  X,
} from "lucide-react";
import AttachmentPicker, {
  EMPTY_ATTACHMENT,
  type AttachmentValue,
} from "@/components/AttachmentPicker";
import WhatsAppPreview from "@/components/WhatsAppPreview";
import {
  applyInternationalPrefix,
  interpolateMessage,
  isExplicitInternationalPhone,
  normalizePhone,
  parseManualNumbers,
} from "@/lib/phone";

interface WahaSession {
  name: string;
  status: string;
  me?: { id?: string; pushName?: string } | null;
}

interface QueuedRecipient {
  phone: string;
  name?: string | null;
  variables?: Record<string, string>;
  source: "CSV" | "MANUAL";
}

interface CsvValidationIssue {
  rowNumber: number;
  rawValue: string;
  suggestion: string;
  reason: string;
}

interface SavedContactList {
  id: string;
  name: string;
  sourceType: string;
  fileName?: string | null;
  totalContacts: number;
  createdAt: string;
}

interface ActiveCampaign {
  id: string;
  name: string;
  wahaSession: string;
  status: "DRAFT" | "RUNNING" | "PAUSED" | "COMPLETED" | "CANCELLED" | "FAILED";
  totalCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  liveState?: {
    active: boolean;
    action: string;
    currentPhone?: string;
    nextSendAt?: number;
    delaySeconds?: number;
  } | null;
}

const DELAY_PRESETS = [
  {
    id: "ultra_safe",
    label: "Ultra Safe",
    minDelaySec: 12,
    maxDelaySec: 28,
    batchSize: 20,
    batchPauseSec: 90,
  },
  {
    id: "balanced",
    label: "Balanced",
    minDelaySec: 8,
    maxDelaySec: 18,
    batchSize: 25,
    batchPauseSec: 60,
  },
  {
    id: "fast",
    label: "Fast",
    minDelaySec: 3,
    maxDelaySec: 7,
    batchSize: 40,
    batchPauseSec: 30,
  },
] as const;

function guessPhoneColumn(headers: string[]): string {
  const candidates = [
    "phone",
    "phone_number",
    "phonenumber",
    "whatsapp",
    "mobile",
    "number",
    "tel",
    "contact",
  ];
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

export default function BulkSenderWorkspace() {
  const searchParams = useSearchParams();
  const initialListId = searchParams.get("listId");

  const [sessions, setSessions] = useState<WahaSession[]>([]);
  const [selectedSession, setSelectedSession] = useState("default");
  const [defaultCountryCode, setDefaultCountryCode] = useState("");
  const [wahaError, setWahaError] = useState<string | null>(null);
  const [loadingSessions, setLoadingSessions] = useState(true);

  const [audienceTab, setAudienceTab] = useState<"csv" | "manual" | "saved">("csv");
  const [recipients, setRecipients] = useState<QueuedRecipient[]>([]);
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRawRows, setCsvRawRows] = useState<Record<string, string>[]>([]);
  const [phoneCol, setPhoneCol] = useState("");
  const [nameCol, setNameCol] = useState("");
  const [csvIssues, setCsvIssues] = useState<CsvValidationIssue[]>([]);
  const [csvFixPrefix, setCsvFixPrefix] = useState("+91");
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [savedLists, setSavedLists] = useState<SavedContactList[]>([]);

  // Manual Entry State (editable +91 prefix)
  const [manualPrefix, setManualPrefix] = useState("+91");
  const [quickPhone, setQuickPhone] = useState("");
  const [quickName, setQuickName] = useState("");
  const [bulkManualText, setBulkManualText] = useState("");
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);

  // Message Rotation & WhatsApp Markdown
  const [campaignName, setCampaignName] = useState(
    () => `Bulk Blast ${new Date().toLocaleDateString()}`
  );
  const [messages, setMessages] = useState<string[]>([
    "*Hi {{name}}*, {hope you are doing great|hope your week is going well}! Wanted to share a quick update with you.",
    "Hello {{name}}, reaching out with our _latest update_. Let us know if you have any questions!",
  ]);
  const [activeMsgIndex, setActiveMsgIndex] = useState(0);
  const [rotationMode, setRotationMode] = useState<"ROUND_ROBIN" | "RANDOM">(
    "ROUND_ROBIN"
  );
  const [mdActive, setMdActive] = useState({
    bold: false,
    italic: false,
    strike: false,
    code: false,
    quote: false,
  });
  const activeTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Useful WhatsApp Automation Extras
  const [attachment, setAttachment] =
    useState<AttachmentValue>(EMPTY_ATTACHMENT);
  const [linkPreview, setLinkPreview] = useState(true);
  const [skipPreviouslySentDays, setSkipPreviouslySentDays] = useState(0);

  // Single Test Send
  const [testPhone, setTestPhone] = useState("");
  const [sendingTest, setSendingTest] = useState(false);

  // Anti-Ban Delay & Safety Controls
  const [minDelaySec, setMinDelaySec] = useState(8);
  const [maxDelaySec, setMaxDelaySec] = useState(18);
  const [batchSize, setBatchSize] = useState(25);
  const [batchPauseSec, setBatchPauseSec] = useState(60);
  const [simulateTyping, setSimulateTyping] = useState(true);
  const [verifyNumber, setVerifyNumber] = useState(false);

  const [launching, setLaunching] = useState(false);
  const [savingList, setSavingList] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [activeCampaign, setActiveCampaign] = useState<ActiveCampaign | null>(null);
  const [countdownSec, setCountdownSec] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const activePresetId = useMemo(() => {
    const found = DELAY_PRESETS.find(
      (p) =>
        p.minDelaySec === minDelaySec &&
        p.maxDelaySec === maxDelaySec &&
        p.batchSize === batchSize &&
        p.batchPauseSec === batchPauseSec
    );
    return found?.id ?? "custom";
  }, [minDelaySec, maxDelaySec, batchSize, batchPauseSec]);

  function downloadDemoCsv() {
    const csvContent = [
      "phone,name,company",
      "+919876543210,Priya Sharma,Acme Labs",
      "+14155550199,Marcus Lee,Northstar Co",
      "+447700900123,Elena Vance,Beacon Studio",
    ].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "demo-contacts.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const loadInitialData = useCallback(async () => {
    try {
      const [sessRes, cfgRes, listsRes, campsRes] = await Promise.all([
        fetch("/api/waha/sessions"),
        fetch("/api/waha/config"),
        fetch("/api/contacts?channel=WHATSAPP"),
        fetch("/api/campaigns"),
      ]);

      if (cfgRes.ok) {
        const cfgData = await cfgRes.json();
        const cc = cfgData.config?.defaultCountryCode || "";
        setDefaultCountryCode(cc);
        if (cc) {
          setManualPrefix(`+${cc}`);
          setCsvFixPrefix(`+${cc}`);
        }
      }

      if (sessRes.ok) {
        const sessData = await sessRes.json();
        const list: WahaSession[] = Array.isArray(sessData.sessions)
          ? sessData.sessions
          : [];
        setSessions(list);
        setWahaError(null);
        const working = list.find((s) => s.status === "WORKING");
        if (working) {
          setSelectedSession(working.name);
        } else if (list.length > 0) {
          setSelectedSession(list[0].name);
        }
      } else {
        const errData = await sessRes.json().catch(() => ({}));
        setWahaError(errData.error || "Unable to reach WAHA API server.");
      }

      if (listsRes.ok) {
        const listsData = await listsRes.json();
        setSavedLists(listsData.contactLists || []);
      }

      if (campsRes.ok) {
        const campsData = await campsRes.json();
        const campaigns: ActiveCampaign[] = campsData.campaigns || [];
        const runningOrPaused = campaigns.find(
          (c) => c.status === "RUNNING" || c.status === "PAUSED"
        );
        if (runningOrPaused) {
          const detailRes = await fetch(`/api/campaigns/${runningOrPaused.id}`);
          if (detailRes.ok) {
            const detailData = await detailRes.json();
            setActiveCampaign(detailData.campaign);
          }
        }
      }
    } catch {
      setWahaError("Network error while connecting to backend.");
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadInitialData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadInitialData]);

  async function loadSavedList(id: string) {
    try {
      const res = await fetch(`/api/contacts/${id}`);
      if (!res.ok) return;
      const data = await res.json();
      const list = data.contactList;
      if (!list) return;
      const loaded: QueuedRecipient[] = (list.contacts || []).map(
        (c: {
          phone: string;
          name?: string | null;
          variables?: Record<string, string> | null;
          source?: string;
        }) => ({
          phone: c.phone,
          name: c.name,
          variables:
            c.variables && typeof c.variables === "object" ? c.variables : {},
          source: c.source === "MANUAL" ? "MANUAL" : "CSV",
        })
      );
      setRecipients(loaded);
      setSelectedListId(list.id);
      setCsvFileName(list.fileName || list.name);
      setCsvIssues([]);
      if (Array.isArray(list.rawCsvHeader)) {
        setCsvHeaders(list.rawCsvHeader);
      }
      setSuccessBanner(`Loaded ${loaded.length} contacts from "${list.name}".`);
    } catch {
      setErrorBanner("Failed to load selected contact list.");
    }
  }

  useEffect(() => {
    if (!initialListId) return;
    let active = true;
    fetch(`/api/contacts/${initialListId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.contactList) return;
        const list = data.contactList;
        const loaded: QueuedRecipient[] = (list.contacts || []).map(
          (c: {
            phone: string;
            name?: string | null;
            variables?: Record<string, string> | null;
            source?: string;
          }) => ({
            phone: c.phone,
            name: c.name,
            variables:
              c.variables && typeof c.variables === "object"
                ? c.variables
                : {},
            source: c.source === "MANUAL" ? "MANUAL" : "CSV",
          })
        );
        setRecipients(loaded);
        setSelectedListId(list.id);
        setCsvFileName(list.fileName || list.name);
        setCsvIssues([]);
        if (Array.isArray(list.rawCsvHeader)) {
          setCsvHeaders(list.rawCsvHeader);
        }
        setSuccessBanner(`Loaded ${loaded.length} contacts from "${list.name}".`);
      })
      .catch(() => {
        if (active) setErrorBanner("Failed to load selected contact list.");
      });
    return () => {
      active = false;
    };
  }, [initialListId]);

  const activeCampaignId = activeCampaign?.id;
  const activeCampaignStatus = activeCampaign?.status;
  const activeNextSendAt = activeCampaign?.liveState?.nextSendAt;

  useEffect(() => {
    if (!activeCampaignId || activeCampaignStatus !== "RUNNING") {
      return;
    }
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/campaigns/${activeCampaignId}`);
        if (res.ok) {
          const data = await res.json();
          setActiveCampaign(data.campaign);
        }
      } catch {
        // Ignore transient poll failure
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

  /**
   * Validates CSV rows for strict international format (+...).
   * Does NOT load any CSV rows into the queue if even one number lacks international format!
   */
  function validateAndLoadCsv(
    rows: Record<string, string>[],
    pCol: string,
    nCol: string,
    fileNameForDisplay: string
  ) {
      if (!pCol || rows.length === 0) return;
      const issues: CsvValidationIssue[] = [];
      const candidateMapped: QueuedRecipient[] = [];

      rows.forEach((row, idx) => {
        const rawPhone = String(row[pCol] ?? "").trim();
        if (!rawPhone) {
          issues.push({
            rowNumber: idx + 2,
            rawValue: "(empty)",
            suggestion: "Remove empty row or add +91...",
            reason: "Phone number cell is empty",
          });
          return;
        }

        if (!isExplicitInternationalPhone(rawPhone)) {
          const suggested = applyInternationalPrefix(rawPhone, csvFixPrefix);
          issues.push({
            rowNumber: idx + 2,
            rawValue: rawPhone,
            suggestion: suggested,
            reason:
              "Missing international format (+country code). Example: +919876543210",
          });
          return;
        }

        const normalized = normalizePhone(rawPhone, "");
        if (!normalized) {
          issues.push({
            rowNumber: idx + 2,
            rawValue: rawPhone,
            suggestion: applyInternationalPrefix(rawPhone, csvFixPrefix),
            reason: "Invalid digit length (expected 7–15 digits after +)",
          });
          return;
        }

        const vars: Record<string, string> = {};
        for (const [k, v] of Object.entries(row)) {
          if (v !== undefined && v !== null && String(v).trim() !== "") {
            vars[k.trim()] = String(v).trim();
          }
        }

        candidateMapped.push({
          phone: normalized,
          name: nCol && row[nCol] ? String(row[nCol]).trim() : null,
          variables: vars,
          source: "CSV",
        });
      });

      if (issues.length > 0) {
        setCsvIssues(issues);
        setCsvFileName(null);
        // Do NOT upload/queue CSV rows until resolved; keep only manual rows
        setRecipients((prev) => prev.filter((r) => r.source === "MANUAL"));
        setErrorBanner(
          `CSV upload blocked: ${issues.length} row(s) do not use international format (+country code). Resolve them below or apply +91.`
        );
        return;
      }

      setCsvIssues([]);
      setErrorBanner(null);
      setCsvFileName(fileNameForDisplay);
      setRecipients((prev) => {
        const manualOnly = prev.filter((r) => r.source === "MANUAL");
        const seen = new Set(manualOnly.map((r) => r.phone));
        const uniqueCsv: QueuedRecipient[] = [];
        for (const item of candidateMapped) {
          if (!seen.has(item.phone)) {
            seen.add(item.phone);
            uniqueCsv.push(item);
          }
        }
        return [...uniqueCsv, ...manualOnly];
      });
      setSuccessBanner(
        `CSV validated! Loaded ${candidateMapped.length} international numbers from "${fileNameForDisplay}".`
      );
  }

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
        const guessedPhone = guessPhoneColumn(headers);
        const guessedName = guessNameColumn(headers);
        setCsvHeaders(headers);
        setCsvRawRows(rows);
        setPhoneCol(guessedPhone);
        setNameCol(guessedName);
        validateAndLoadCsv(rows, guessedPhone, guessedName, file.name);
      },
      error: (err) => {
        setErrorBanner(`CSV parse error: ${err.message}`);
      },
    });
  }

  function handleResolveCsvWithPrefix() {
    if (!phoneCol || csvRawRows.length === 0) return;
    const fixedRows = csvRawRows.map((row) => {
      const raw = String(row[phoneCol] ?? "").trim();
      if (!raw || isExplicitInternationalPhone(raw)) return row;
      return {
        ...row,
        [phoneCol]: applyInternationalPrefix(raw, csvFixPrefix),
      };
    });
    setCsvRawRows(fixedRows);
    validateAndLoadCsv(
      fixedRows,
      phoneCol,
      nameCol,
      csvFileName || "resolved-contacts.csv"
    );
  }

  function handleAddQuickManual() {
    setManualFeedback(null);
    const trimmed = quickPhone.trim();
    if (!trimmed) {
      setManualFeedback("Enter a phone number first.");
      return;
    }

    const withPrefix = trimmed.startsWith("+")
      ? trimmed
      : manualPrefix.trim()
        ? applyInternationalPrefix(trimmed, manualPrefix)
        : trimmed;

    const normalized = normalizePhone(withPrefix, "");
    if (!normalized) {
      setManualFeedback(
        "Enter a valid 7-15 digit WhatsApp number (with country code)."
      );
      return;
    }
    setSelectedListId(null);
    setRecipients((prev) => {
      if (prev.some((r) => r.phone === normalized)) {
        setManualFeedback(`Number +${normalized} is already in the queue.`);
        return prev;
      }
      return [
        ...prev,
        {
          phone: normalized,
          name: quickName.trim() || null,
          source: "MANUAL",
        },
      ];
    });
    setQuickPhone("");
    setQuickName("");
  }

  function handleAddBulkManual() {
    setManualFeedback(null);
    const { valid, invalid } = parseManualNumbers(
      bulkManualText,
      manualPrefix.replace(/\D/g, "")
    );
    if (valid.length === 0) {
      setManualFeedback(
        invalid.length > 0
          ? `No valid numbers found (${invalid.length} invalid lines).`
          : "Paste one or more phone numbers first."
      );
      return;
    }
    setSelectedListId(null);
    let addedCount = 0;
    setRecipients((prev) => {
      const existing = new Set(prev.map((r) => r.phone));
      const additions: QueuedRecipient[] = [];
      for (const item of valid) {
        if (!existing.has(item.phone)) {
          existing.add(item.phone);
          additions.push({
            phone: item.phone,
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
      `Added ${addedCount} unique numbers.${
        invalid.length > 0 ? ` Skipped ${invalid.length} invalid entries.` : ""
      }`
    );
  }

  function removeRecipient(phone: string) {
    setSelectedListId(null);
    setRecipients((prev) => prev.filter((r) => r.phone !== phone));
  }

  const safeActiveIndex = Math.min(
    activeMsgIndex,
    Math.max(0, messages.length - 1)
  );
  const activeMessageText = messages[safeActiveIndex] ?? "";

  function syncWhatsAppMdState(el: HTMLTextAreaElement | null) {
    if (!el) return;
    const text = el.value;
    const pos = el.selectionStart ?? 0;
    const endPos = el.selectionEnd ?? pos;
    const lineStart = text.lastIndexOf("\n", pos - 1) + 1;
    const lineEndIdx = text.indexOf("\n", endPos);
    const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
    const currentLine = text.slice(lineStart, lineEnd);

    const isWrapped = (token: string) => {
      const len = token.length;
      if (pos !== endPos) {
        const sel = text.slice(pos, endPos);
        if (sel.startsWith(token) && sel.endsWith(token)) return true;
        if (
          pos >= len &&
          text.slice(pos - len, pos) === token &&
          text.slice(endPos, endPos + len) === token
        ) {
          return true;
        }
      }
      const before = currentLine.slice(0, pos - lineStart);
      const after = currentLine.slice(endPos - lineStart);
      const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const countBefore = (before.match(new RegExp(escaped, "g")) || []).length;
      const countAfter = (after.match(new RegExp(escaped, "g")) || []).length;
      return countBefore % 2 === 1 && countAfter >= 1;
    };

    setMdActive({
      bold: isWrapped("*"),
      italic: isWrapped("_"),
      strike: isWrapped("~"),
      code: isWrapped("```"),
      quote: currentLine.startsWith("> "),
    });
  }

  function applyMarkdownToVariant(
    idx: number,
    before: string,
    after: string,
    placeholder: string
  ) {
    const el = activeTextareaRef.current;
    const current = messages[idx] || "";
    if (!el) {
      setMessages((prev) =>
        prev.map((m, i) =>
          i === idx ? `${m}${before}${placeholder}${after}` : m
        )
      );
      return;
    }

    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const selected = current.slice(start, end) || placeholder;
    const updated =
      current.slice(0, start) + before + selected + after + current.slice(end);

    setMessages((prev) => prev.map((m, i) => (i === idx ? updated : m)));
    setTimeout(() => {
      el.focus();
      const cursorPos = start + before.length + selected.length + after.length;
      el.setSelectionRange(cursorPos, cursorPos);
      syncWhatsAppMdState(el);
    }, 0);
  }

  function insertVariableToken(token: string) {
    applyMarkdownToVariant(safeActiveIndex, "{{", "}}", token);
  }

  function duplicateActiveVariant() {
    const copyText = messages[safeActiveIndex] || "";
    const nextIdx = messages.length;
    setMessages((prev) => [...prev, copyText]);
    setActiveMsgIndex(nextIdx);
  }

  async function handleSaveAudienceOnly() {
    if (recipients.length === 0) {
      setErrorBanner("Add contacts before saving a list.");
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
          name: csvFileName
            ? csvFileName.replace(/\.csv$/i, "")
            : `Audience ${new Date().toLocaleDateString()}`,
          sourceType,
          fileName: csvFileName,
          rawCsvHeader: csvHeaders,
          defaultCountryCode,
          contacts: recipients,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error || "Failed to save contact list.");
        return;
      }
      setSavedLists((prev) => [data.contactList, ...prev]);
      setSelectedListId(data.contactList.id);
      setSuccessBanner(
        `Saved "${data.contactList.name}" (${data.contactList.totalContacts} contacts) to PostgreSQL.`
      );
    } catch {
      setErrorBanner("Failed to save contact list.");
    } finally {
      setSavingList(false);
    }
  }

  async function handleSendTestMessage() {
    setErrorBanner(null);
    setSuccessBanner(null);
    const firstMsg = messages.find((m) => m.trim()) || "";
    const hasAttachment =
      attachment.enabled &&
      Boolean(
        attachment.source === "UPLOAD"
          ? attachment.data.trim()
          : attachment.url.trim()
      );
    if (!firstMsg && !hasAttachment) {
      setErrorBanner("Write a message or attach media before sending a test.");
      return;
    }
    if (!testPhone.trim()) {
      setErrorBanner("Enter your WhatsApp phone number to receive the test.");
      return;
    }

    setSendingTest(true);
    try {
      const res = await fetch("/api/waha/send-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session: selectedSession,
          phone: testPhone,
          name: recipients[0]?.name || "Test User",
          variables: recipients[0]?.variables,
          text: firstMsg,
          mediaUrl:
            hasAttachment && attachment.source === "URL"
              ? attachment.url.trim()
              : null,
          mediaData:
            hasAttachment && attachment.source === "UPLOAD"
              ? attachment.data
              : null,
          mediaMimeType: hasAttachment ? attachment.mimeType || null : null,
          mediaType: hasAttachment ? attachment.mediaType : null,
          mediaFilename: hasAttachment
            ? attachment.filename.trim() || null
            : null,
          linkPreview,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error || "Failed to send test WhatsApp message.");
        return;
      }
      setSuccessBanner(
        `Test WhatsApp message sent via "${selectedSession}" to ${testPhone}!`
      );
    } catch {
      setErrorBanner("Network error sending test message.");
    } finally {
      setSendingTest(false);
    }
  }

  async function handleLaunchCampaign(startNow: boolean) {
    setErrorBanner(null);
    setSuccessBanner(null);

    if (csvIssues.length > 0) {
      setErrorBanner(
        "Resolve the CSV international format errors before launching."
      );
      return;
    }

    const cleanMessages = messages.map((m) => m.trim()).filter(Boolean);
    if (cleanMessages.length === 0) {
      setErrorBanner("Add at least one non-empty message template.");
      return;
    }
    if (recipients.length === 0) {
      setErrorBanner("Add at least one recipient via CSV or Manual entry.");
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
        "Upload a file, enter a Media URL, or disable the attachment."
      );
      return;
    }

    const activeSess = sessions.find((s) => s.name === selectedSession);
    if (startNow && activeSess && activeSess.status !== "WORKING") {
      setErrorBanner(
        `Session "${selectedSession}" is currently ${activeSess.status}. Scan QR code in WAHA Numbers first.`
      );
      return;
    }

    setLaunching(true);
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name:
            campaignName.trim() || `Campaign ${new Date().toLocaleTimeString()}`,
          wahaSession: selectedSession,
          contactListId: selectedListId,
          recipients: selectedListId ? undefined : recipients,
          csvFileName,
          rawCsvHeader: csvHeaders,
          defaultCountryCode,
          messages: cleanMessages,
          rotationMode,
          minDelaySec,
          maxDelaySec,
          batchSize,
          batchPauseSec,
          simulateTyping,
          verifyNumber,
          linkPreview,
          mediaUrl:
            hasAttachment && attachment.source === "URL"
              ? attachment.url.trim()
              : null,
          mediaData:
            hasAttachment && attachment.source === "UPLOAD"
              ? attachment.data
              : null,
          mediaMimeType: hasAttachment ? attachment.mimeType || null : null,
          mediaType: hasAttachment ? attachment.mediaType : null,
          mediaFilename: hasAttachment
            ? attachment.filename.trim() || null
            : null,
          skipPreviouslySentDays,
          startNow,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorBanner(data.error || "Failed to create campaign.");
        return;
      }

      const detailRes = await fetch(`/api/campaigns/${data.campaign.id}`);
      if (detailRes.ok) {
        const detailData = await detailRes.json();
        setActiveCampaign(detailData.campaign);
      } else {
        setActiveCampaign(data.campaign);
      }

      setSuccessBanner(
        startNow
          ? "Campaign launched! Messages are sending with anti-ban delays."
          : "Campaign saved as draft in PostgreSQL."
      );
    } catch {
      setErrorBanner("Network error while launching campaign.");
    } finally {
      setLaunching(false);
    }
  }

  async function handleCampaignAction(
    action: "start" | "resume" | "pause" | "cancel" | "retry_failed"
  ) {
    if (!activeCampaign) return;
    try {
      const res = await fetch(`/api/campaigns/${activeCampaign.id}`, {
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
    const base = new Set(["name", "phone"]);
    for (const h of csvHeaders) {
      if (h.trim()) base.add(h.trim());
    }
    return Array.from(base);
  }, [csvHeaders]);

  const previewRecipient = recipients[0] || {
    phone: "919876543210",
    name: "Alex",
    variables: {},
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

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Quick Overview Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Active WAHA Sessions
          </p>
          <p className="mt-1 text-2xl font-bold text-neutral-900 dark:text-white">
            {sessions.filter((s) => s.status === "WORKING").length}{" "}
            <span className="text-xs font-medium text-neutral-400">
              / {sessions.length} total
            </span>
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Queued Recipients
          </p>
          <p className="mt-1 text-2xl font-bold text-[#0dbd7f]">
            {recipients.length}
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Message Variants
          </p>
          <p className="mt-1 text-2xl font-bold text-[#0dbd7f]">
            {messages.filter((m) => m.trim()).length}{" "}
            <span className="text-xs font-medium text-neutral-400">
              ({rotationMode})
            </span>
          </p>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            Anti-Ban Delay
          </p>
          <p className="mt-1 text-2xl font-bold text-neutral-900 dark:text-white">
            {minDelaySec}–{maxDelaySec}s
          </p>
        </div>
      </div>

      {/* Top Status / Error Alerts */}
      {wahaError && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-200 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
            <div>
              <p className="font-semibold">WAHA API Connection Issue</p>
              <p className="text-xs opacity-80">{wahaError}</p>
            </div>
          </div>
          <Link
            href="/dashboard/settings"
            className="inline-flex shrink-0 items-center justify-center rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-neutral-950 hover:bg-amber-400"
          >
            Configure WAHA Credentials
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

      {/* Active Campaign Live Runner Card */}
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
                        : activeCampaign.status === "COMPLETED"
                          ? "bg-[#0dbd7f]/20 text-[#0dbd7f]"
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
                <span className="rounded-lg bg-neutral-100 px-2 py-0.5 font-mono text-xs text-neutral-600 dark:bg-[#222222] dark:text-neutral-300">
                  session: {activeCampaign.wahaSession}
                </span>
              </div>

              {activeCampaign.status === "RUNNING" &&
                activeCampaign.liveState && (
                  <p className="mt-1.5 flex items-center gap-2 text-xs font-medium text-neutral-600 dark:text-neutral-300">
                    <Clock className="h-3.5 w-3.5 text-[#0dbd7f]" />
                    {activeCampaign.liveState.action === "SLEEPING" &&
                      `Anti-ban sleep: waiting ${countdownSec}s before next send...`}
                    {activeCampaign.liveState.action === "BATCH_COOLING" &&
                      `Batch cooling pause: waiting ${countdownSec}s...`}
                    {activeCampaign.liveState.action === "TYPING" &&
                      `Simulating typing to ${activeCampaign.liveState.currentPhone}...`}
                    {activeCampaign.liveState.action === "VERIFYING" &&
                      `Checking WhatsApp registration for ${activeCampaign.liveState.currentPhone}...`}
                    {activeCampaign.liveState.action === "SENDING" &&
                      `Sending message to ${activeCampaign.liveState.currentPhone}...`}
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
                    className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200 dark:hover:bg-[#222222]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Failed ({activeCampaign.failedCount})
                  </button>
                )}

              <a
                href={`/api/campaigns/${activeCampaign.id}/export`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-200 dark:hover:bg-[#222222]"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </a>

              <Link
                href={`/dashboard/history/${activeCampaign.id}`}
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
                  Skipped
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
          {/* 1. WAHA Sender Session */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
                  <Smartphone className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    1. Sender WhatsApp Number (WAHA Session)
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Select an authenticated WAHA session or connect a new number
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={loadInitialData}
                  disabled={loadingSessions}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-[#2e2e2e] dark:text-neutral-300 dark:hover:bg-[#222222]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loadingSessions ? "animate-spin" : ""}`}
                  />
                  Refresh
                </button>
                <Link
                  href="/dashboard/sessions"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-1.5 text-xs font-bold text-neutral-950 hover:bg-[#0aa870]"
                >
                  Manage Numbers
                </Link>
              </div>
            </div>

            {sessions.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                    Active Session
                  </label>
                  <select
                    value={selectedSession}
                    onChange={(e) => setSelectedSession(e.target.value)}
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-[#0dbd7f] focus:outline-none focus:ring-2 focus:ring-[#0dbd7f]/20 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                  >
                    {sessions.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name} ({s.status})
                        {s.me?.id ? ` — ${s.me.id.replace("@c.us", "")}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                    Default Country Code (editable)
                  </label>
                  <input
                    type="text"
                    value={defaultCountryCode}
                    onChange={(e) =>
                      setDefaultCountryCode(e.target.value.replace(/\D/g, ""))
                    }
                    placeholder="e.g. 91 or 1 (optional)"
                    className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0dbd7f] focus:outline-none focus:ring-2 focus:ring-[#0dbd7f]/20 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100 dark:placeholder:text-neutral-500"
                  />
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-4 text-center text-xs text-neutral-600 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-400">
                No WAHA sessions found.{" "}
                <Link
                  href="/dashboard/sessions"
                  className="font-semibold text-[#0dbd7f] underline"
                >
                  Create &amp; scan QR code in WAHA Numbers
                </Link>{" "}
                or check{" "}
                <Link
                  href="/dashboard/settings"
                  className="font-semibold text-[#0dbd7f] underline"
                >
                  VPS Settings
                </Link>
                .
              </div>
            )}
          </section>

          {/* 2. Audience */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
                  <FileSpreadsheet className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    2. Audience — CSV Upload &amp; Manual Numbers
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    CSV numbers must use international format (e.g. +919876543210)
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
                Manual Numbers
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
                    Need a sample template? Numbers require{" "}
                    <code className="font-mono text-[#0dbd7f]">+country_code</code>{" "}
                    (e.g. <code className="font-mono">+919876543210</code>).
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
                      : "Click to upload CSV or drag and drop"}
                  </p>
                  <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                    Must include international format numbers (e.g.{" "}
                    <code className="font-mono">+919876543210</code>)
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleCsvFile(f);
                      e.target.value = "";
                    }}
                  />
                </div>

                {/* Blocking CSV International Format Error & +91 Suggestion Box */}
                {csvIssues.length > 0 && (
                  <div className="space-y-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs">
                    <div className="flex items-start gap-2.5 text-rose-700 dark:text-rose-200">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                      <div>
                        <p className="font-bold">
                          CSV Not Uploaded — {csvIssues.length} Number(s) Missing International Format
                        </p>
                        <p className="mt-0.5 opacity-90">
                          Every number in your CSV must include an international country code starting with{" "}
                          <code className="font-mono font-bold">+</code> (for example,{" "}
                          <code className="font-mono font-bold">+919876543210</code>).
                          Fix your CSV and re-upload, or apply{" "}
                          <code className="font-mono font-bold">{csvFixPrefix || "+91"}</code> below.
                        </p>
                      </div>
                    </div>

                    <div className="max-h-36 overflow-auto rounded-lg border border-rose-500/20 bg-white/80 dark:bg-[#111111]">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-rose-500/10 text-rose-700 dark:text-rose-300">
                          <tr>
                            <th className="px-2.5 py-1.5">CSV Row</th>
                            <th className="px-2.5 py-1.5">Found Value</th>
                            <th className="px-2.5 py-1.5">Suggested Fix</th>
                            <th className="px-2.5 py-1.5">Issue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-rose-500/10 text-neutral-700 dark:text-neutral-300">
                          {csvIssues.slice(0, 20).map((issue, idx) => (
                            <tr key={idx}>
                              <td className="px-2.5 py-1 font-mono">
                                #{issue.rowNumber}
                              </td>
                              <td className="px-2.5 py-1 font-mono text-rose-600 dark:text-rose-300">
                                {issue.rawValue}
                              </td>
                              <td className="px-2.5 py-1 font-mono font-semibold text-[#0dbd7f]">
                                {issue.suggestion}
                              </td>
                              <td className="px-2.5 py-1">{issue.reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {csvIssues.length > 20 && (
                        <p className="px-2.5 py-1 text-center text-[10px] text-neutral-500">
                          Showing first 20 of {csvIssues.length} unresolved rows.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-neutral-700 dark:text-neutral-200">
                          Suggestion Prefix:
                        </span>
                        <input
                          type="text"
                          value={csvFixPrefix}
                          onChange={(e) => setCsvFixPrefix(e.target.value)}
                          placeholder="+91"
                          className="w-20 rounded-lg border border-neutral-300 bg-white px-2.5 py-1 font-mono text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCsvIssues([]);
                            setCsvRawRows([]);
                            setCsvHeaders([]);
                          }}
                          className="rounded-lg border border-neutral-300 px-3 py-1.5 font-semibold text-neutral-700 hover:bg-neutral-100 dark:border-[#2e2e2e] dark:text-neutral-300 dark:hover:bg-[#222222]"
                        >
                          Discard CSV
                        </button>
                        <button
                          type="button"
                          onClick={handleResolveCsvWithPrefix}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0dbd7f] px-3 py-1.5 font-bold text-neutral-950 hover:bg-[#0aa870]"
                        >
                          <Wand2 className="h-3.5 w-3.5" />
                          Apply {csvFixPrefix || "+91"} &amp; Load CSV
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {csvHeaders.length > 0 && (
                  <div className="grid gap-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-[#262626] dark:bg-[#111111] sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                        Phone Number Column
                      </label>
                      <select
                        value={phoneCol}
                        onChange={(e) => {
                          setPhoneCol(e.target.value);
                          validateAndLoadCsv(
                            csvRawRows,
                            e.target.value,
                            nameCol,
                            csvFileName || "uploaded.csv"
                          );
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
                          validateAndLoadCsv(
                            csvRawRows,
                            phoneCol,
                            e.target.value,
                            csvFileName || "uploaded.csv"
                          );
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
                  <div className="sm:col-span-2">
                    <input
                      type="text"
                      value={manualPrefix}
                      onChange={(e) => setManualPrefix(e.target.value)}
                      placeholder="+91"
                      title="Editable country code prefix (e.g. +91, +1, +44)"
                      className="w-full rounded-xl border border-neutral-300 bg-white px-3 py-2 text-center font-mono text-sm font-semibold text-neutral-900 placeholder:text-neutral-400 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-[#0dbd7f]"
                    />
                  </div>
                  <input
                    type="text"
                    value={quickPhone}
                    onChange={(e) => setQuickPhone(e.target.value)}
                    placeholder="9876543210 or +14155550199"
                    className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100 dark:placeholder:text-neutral-500 sm:col-span-4"
                  />
                  <input
                    type="text"
                    value={quickName}
                    onChange={(e) => setQuickName(e.target.value)}
                    placeholder="Name (optional)"
                    className="rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-100 dark:placeholder:text-neutral-500 sm:col-span-3"
                  />
                  <button
                    type="button"
                    onClick={handleAddQuickManual}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0dbd7f] px-3 py-2 text-sm font-bold text-neutral-950 hover:bg-[#0aa870] sm:col-span-3"
                  >
                    <UserPlus className="h-4 w-4" />
                    Add Number
                  </button>
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Prefix <code className="font-mono text-[#0dbd7f]">{manualPrefix || "(none)"}</code> is editable — change it to any code, clear it, or type a full <code className="font-mono">+...</code> number to override.
                </p>

                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
                    Or Paste Multiple Numbers (one per line, or{" "}
                    <code className="font-mono">number, name</code>)
                  </label>
                  <textarea
                    rows={4}
                    value={bulkManualText}
                    onChange={(e) => setBulkManualText(e.target.value)}
                    placeholder={"+919876543210, Priya\n+14155550199, Marcus\n9811112222"}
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
                    No saved contact lists yet. Upload a CSV or save a manual list.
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
                            {list.totalContacts} contacts · {list.sourceType}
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
                    Recipient Queue Preview ({recipients.length})
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setRecipients([]);
                      setSelectedListId(null);
                      setCsvFileName(null);
                      setCsvHeaders([]);
                      setCsvRawRows([]);
                      setCsvIssues([]);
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
                        <th className="px-3 py-2 font-semibold">Phone</th>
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
                          key={r.phone}
                          className="hover:bg-neutral-50 dark:hover:bg-[#202020]"
                        >
                          <td className="px-3 py-1.5 text-neutral-400">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-1.5 font-mono text-neutral-800 dark:text-neutral-200">
                            +{r.phone}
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
                              onClick={() => removeRecipient(r.phone)}
                              className="text-neutral-400 hover:text-rose-500"
                            >
                              <Trash2 className="inline h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {recipients.length > 100 && (
                    <p className="border-t border-neutral-100 bg-neutral-50 px-3 py-1.5 text-center text-[11px] text-neutral-500 dark:border-[#242424] dark:bg-[#111111] dark:text-neutral-400">
                      Showing first 100 of {recipients.length} queued contacts.
                    </p>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* 3. Message Rotation + WhatsApp Markdown + Media Attachment */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
                  <Shuffle className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                    3. Message Rotation, Markdown &amp; Media
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Supports WhatsApp markdown (*bold*, _italic_, ~strike~), spintax {`{Hi|Hello}`}, &amp; attachments
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-100 p-1 dark:border-[#262626] dark:bg-[#111111]">
                <button
                  type="button"
                  onClick={() => setRotationMode("ROUND_ROBIN")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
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
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    rotationMode === "RANDOM"
                      ? "bg-[#0dbd7f] text-neutral-950"
                      : "text-neutral-600 dark:text-neutral-400"
                  }`}
                >
                  Random
                </button>
              </div>
            </div>

            {/* Compact Tabbed Variant Switcher */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-3 dark:border-[#242424]">
              <div className="flex flex-wrap items-center gap-1.5">
                {messages.map((m, idx) => {
                  const isSelected = safeActiveIndex === idx;
                  const empty = !m.trim();
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveMsgIndex(idx)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                        isSelected
                          ? "border-[#0dbd7f] bg-[#0dbd7f] text-neutral-950"
                          : "border-neutral-200 bg-neutral-50 text-neutral-600 hover:border-[#0dbd7f]/60 hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-300"
                      }`}
                    >
                      <span>#{idx + 1}</span>
                      {empty && (
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isSelected ? "bg-neutral-950/60" : "bg-amber-500"
                          }`}
                          title="Empty variant"
                        />
                      )}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setMessages((prev) => [...prev, ""]);
                    setActiveMsgIndex(messages.length);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#0dbd7f]/60 bg-[#0dbd7f]/10 px-2.5 py-1.5 text-xs font-semibold text-[#0dbd7f] hover:bg-[#0dbd7f]/20"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={duplicateActiveVariant}
                  title="Duplicate current variant"
                  className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#111111] dark:text-neutral-300"
                >
                  <Copy className="h-3 w-3" />
                  Duplicate
                </button>
                {messages.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = messages.filter(
                        (_, i) => i !== safeActiveIndex
                      );
                      setMessages(next);
                      setActiveMsgIndex(Math.max(0, safeActiveIndex - 1));
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                )}
              </div>
            </div>

            {/* Active Variant Editor + Side-by-Side Preview */}
            <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5 dark:border-[#262626] dark:bg-[#111111]">
              {/* Shared Markdown & Variable Bar */}
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      applyMarkdownToVariant(safeActiveIndex, "*", "*", "bold")
                    }
                    title="Bold (*text*)"
                    aria-pressed={mdActive.bold}
                    className={`rounded-md border p-1.5 transition ${
                      mdActive.bold
                        ? "border-[#0dbd7f] bg-[#0dbd7f] text-neutral-950"
                        : "border-neutral-200 bg-white text-neutral-600 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-300"
                    }`}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyMarkdownToVariant(safeActiveIndex, "_", "_", "italic")
                    }
                    title="Italic (_text_)"
                    aria-pressed={mdActive.italic}
                    className={`rounded-md border p-1.5 transition ${
                      mdActive.italic
                        ? "border-[#0dbd7f] bg-[#0dbd7f] text-neutral-950"
                        : "border-neutral-200 bg-white text-neutral-600 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-300"
                    }`}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyMarkdownToVariant(safeActiveIndex, "~", "~", "strike")
                    }
                    title="Strikethrough (~text~)"
                    aria-pressed={mdActive.strike}
                    className={`rounded-md border p-1.5 transition ${
                      mdActive.strike
                        ? "border-[#0dbd7f] bg-[#0dbd7f] text-neutral-950"
                        : "border-neutral-200 bg-white text-neutral-600 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-300"
                    }`}
                  >
                    <Strikethrough className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyMarkdownToVariant(
                        safeActiveIndex,
                        "```",
                        "```",
                        "code"
                      )
                    }
                    title="Monospace (```text```)"
                    aria-pressed={mdActive.code}
                    className={`rounded-md border p-1.5 transition ${
                      mdActive.code
                        ? "border-[#0dbd7f] bg-[#0dbd7f] text-neutral-950"
                        : "border-neutral-200 bg-white text-neutral-600 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-300"
                    }`}
                  >
                    <Code className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyMarkdownToVariant(safeActiveIndex, "> ", "", "quote")
                    }
                    title="Quote (> text)"
                    aria-pressed={mdActive.quote}
                    className={`rounded-md border p-1.5 transition ${
                      mdActive.quote
                        ? "border-[#0dbd7f] bg-[#0dbd7f] text-neutral-950"
                        : "border-neutral-200 bg-white text-neutral-600 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-300"
                    }`}
                  >
                    <Quote className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyMarkdownToVariant(
                        safeActiveIndex,
                        "{",
                        "|Hello|Hey}",
                        "Hi"
                      )
                    }
                    title="Insert Spintax {Hi|Hello}"
                    className="rounded-md border border-neutral-200 bg-white px-2 py-1 font-mono text-[10px] font-semibold text-neutral-600 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-300"
                  >
                    {`{a|b}`}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {availableTokens.map((tok) => (
                    <button
                      key={tok}
                      type="button"
                      onClick={() => insertVariableToken(tok)}
                      className="rounded-md border border-neutral-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-neutral-700 hover:border-[#0dbd7f] hover:text-[#0dbd7f] dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-300"
                    >
                      {`{{${tok}}}`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                <textarea
                  ref={activeTextareaRef}
                  rows={4}
                  value={activeMessageText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setMessages((prev) =>
                      prev.map((m, i) => (i === safeActiveIndex ? val : m))
                    );
                    syncWhatsAppMdState(e.currentTarget);
                  }}
                  onSelect={(e) => syncWhatsAppMdState(e.currentTarget)}
                  onKeyUp={(e) => syncWhatsAppMdState(e.currentTarget)}
                  onClick={(e) => syncWhatsAppMdState(e.currentTarget)}
                  placeholder="Type WhatsApp markdown... *bold*, _italic_, {Hi|Hello} {{name}}"
                  className="w-full rounded-xl border border-neutral-200 bg-white p-2.5 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-[#0dbd7f] focus:outline-none dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100 dark:placeholder:text-neutral-500"
                />
                <div className="rounded-lg border border-neutral-200 bg-white px-2.5 py-2 dark:border-[#262626] dark:bg-[#181818]">
                  <div className="mb-1 flex items-center justify-between text-[10px] text-neutral-400">
                    <span className="font-bold uppercase tracking-wider text-[#0dbd7f]">
                      Preview (#{safeActiveIndex + 1})
                    </span>
                    <span>
                      {activeMessageText.length} chars ·{" "}
                      {messages.filter((m) => m.trim()).length}/
                      {messages.length} ready
                    </span>
                  </div>
                  <div className="max-h-16 overflow-y-auto">
                    <WhatsAppPreview
                      text={interpolateMessage(
                        activeMessageText,
                        previewRecipient,
                        { deterministicPreview: true }
                      )}
                    />
                  </div>
                </div>
              </div>
            </div>

            <AttachmentPicker
              value={attachment}
              onChange={setAttachment}
              onError={setErrorBanner}
              label="Attach Media or Document (Upload or URL)"
              hint="Your rotated message variants will be sent as the caption for this attachment (supports local files up to 5 MB or public URLs)."
            />
          </section>
        </div>

        {/* Right 4 Columns */}
        <div className="space-y-6 lg:col-span-4">
          <section className="sticky top-20 space-y-5 rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-[#242424] dark:bg-[#181818]">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0dbd7f]/15 text-[#0dbd7f]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Anti-Ban Sleep &amp; Launch
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Randomized delays protect your WhatsApp number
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
                {DELAY_PRESETS.map((preset) => {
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
                  messages (0 = off)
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
                <span>Simulate Typing Indicator</span>
                <input
                  type="checkbox"
                  checked={simulateTyping}
                  onChange={(e) => setSimulateTyping(e.target.checked)}
                  className="h-4 w-4 rounded border-neutral-300 accent-[#0dbd7f]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                <span>Verify Number Exists First</span>
                <input
                  type="checkbox"
                  checked={verifyNumber}
                  onChange={(e) => setVerifyNumber(e.target.checked)}
                  className="h-4 w-4 rounded border-neutral-300 accent-[#0dbd7f]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                <span>Generate URL Link Preview</span>
                <input
                  type="checkbox"
                  checked={linkPreview}
                  onChange={(e) => setLinkPreview(e.target.checked)}
                  className="h-4 w-4 rounded border-neutral-300 accent-[#0dbd7f]"
                />
              </label>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                  Skip Already Messaged
                </span>
                <select
                  value={skipPreviouslySentDays}
                  onChange={(e) =>
                    setSkipPreviouslySentDays(Number(e.target.value) || 0)
                  }
                  className="rounded-lg border border-neutral-300 bg-white px-2 py-1 text-[11px] font-semibold text-neutral-800 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-200"
                >
                  <option value={0}>Off</option>
                  <option value={7}>Last 7 days</option>
                  <option value={30}>Last 30 days</option>
                  <option value={90}>Last 90 days</option>
                </select>
              </div>
            </div>

            {/* Single Test Send */}
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-[#262626] dark:bg-[#111111]">
              <p className="mb-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Send Single Test Message
              </p>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="+919876543210"
                  className="min-w-0 flex-1 rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 font-mono text-xs text-neutral-900 dark:border-[#2e2e2e] dark:bg-[#181818] dark:text-neutral-100"
                />
                <button
                  type="button"
                  disabled={sendingTest}
                  onClick={handleSendTestMessage}
                  className="rounded-lg border border-[#0dbd7f]/40 bg-[#0dbd7f]/15 px-2.5 py-1.5 text-xs font-bold text-[#0dbd7f] hover:bg-[#0dbd7f]/25 disabled:opacity-50"
                >
                  {sendingTest ? "..." : "Test"}
                </button>
              </div>
            </div>

            <div className="space-y-1 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-600 dark:border-[#262626] dark:bg-[#111111] dark:text-neutral-400">
              <div className="flex justify-between">
                <span>Recipients</span>
                <span className="font-bold text-neutral-900 dark:text-white">
                  {recipients.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Rotation Variants</span>
                <span className="font-bold text-neutral-900 dark:text-white">
                  {messages.filter((m) => m.trim()).length} ({rotationMode})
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
                disabled={launching || recipients.length === 0 || csvIssues.length > 0}
                onClick={() => handleLaunchCampaign(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0dbd7f] px-4 py-3 text-sm font-bold text-neutral-950 transition hover:bg-[#0aa870] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                {launching ? "Starting Campaign..." : "Launch Bulk Campaign"}
              </button>
              <button
                type="button"
                disabled={launching || recipients.length === 0 || csvIssues.length > 0}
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
