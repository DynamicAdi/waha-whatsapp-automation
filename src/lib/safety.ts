/**
 * Shared WhatsApp anti-restriction safety rules, delay presets, warm-up tracking,
 * time-window scheduling, content checks, and pre-send risk scoring.
 * Pure TypeScript (safe for both client and server).
 */

export interface DelayPreset {
  id: "ultra_safe" | "balanced" | "fast";
  label: string;
  minDelaySec: number;
  maxDelaySec: number;
  batchSize: number;
  batchPauseSec: number;
  batchPauseMaxSec: number;
  description: string;
  warning?: string;
}

export const DELAY_PRESETS: readonly DelayPreset[] = [
  {
    id: "ultra_safe",
    label: "Ultra Safe",
    minDelaySec: 45,
    maxDelaySec: 120,
    batchSize: 10,
    batchPauseSec: 300,
    batchPauseMaxSec: 600,
    description: "45–120s, break 5–10m every 10 msgs",
  },
  {
    id: "balanced",
    label: "Balanced",
    minDelaySec: 30,
    maxDelaySec: 75,
    batchSize: 15,
    batchPauseSec: 180,
    batchPauseMaxSec: 300,
    description: "30–75s, break 3–5m every 15 msgs",
  },
  {
    id: "fast",
    label: "Fast",
    minDelaySec: 15,
    maxDelaySec: 40,
    batchSize: 25,
    batchPauseSec: 120,
    batchPauseMaxSec: 180,
    description: "15–40s, break 2–3m every 25 msgs",
    warning:
      "Fast preset increases restriction risk for cold outreach. Blocked for numbers under 28 days old.",
  },
] as const;

export const FAST_PRESET_MIN_AGE_DAYS = 28;
export const DEFAULT_DAILY_CAP = 30;
export const HIGH_DAILY_CAP_WARNING = 100;

export type SkipMode =
  | "OFF"
  | "THIS_CAMPAIGN"
  | "LAST_7_DAYS"
  | "LAST_30_DAYS"
  | "EVER";

export const SKIP_MODE_OPTIONS: Array<{ value: SkipMode; label: string }> = [
  { value: "OFF", label: "Off" },
  { value: "THIS_CAMPAIGN", label: "This campaign" },
  { value: "LAST_7_DAYS", label: "Last 7 days" },
  { value: "LAST_30_DAYS", label: "Last 30 days" },
  { value: "EVER", label: "Ever" },
];

export type WarmupStage = "NEW" | "WARMING" | "MATURE";

export interface WarmupInfo {
  stage: WarmupStage;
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

export function getSessionWarmupInfo(input: {
  connectedAt?: string | Date | null;
  dailyCap?: number | null;
  warmupOverride?: boolean | null;
  status?: string | null;
  restrictedUntil?: string | Date | null;
  recoveryUntil?: string | Date | null;
  now?: Date;
}): WarmupInfo {
  const now = input.now ?? new Date();
  const configuredCap = Math.max(
    0,
    input.dailyCap ?? DEFAULT_DAILY_CAP
  );
  const restrictedUntil = input.restrictedUntil
    ? new Date(input.restrictedUntil)
    : null;
  const recoveryUntil = input.recoveryUntil
    ? new Date(input.recoveryUntil)
    : null;

  const isRestricted =
    input.status === "RESTRICTED" &&
    (!restrictedUntil || restrictedUntil.getTime() > now.getTime());

  const inRecovery =
    !isRestricted &&
    Boolean(recoveryUntil && recoveryUntil.getTime() > now.getTime());

  const connectedAt = input.connectedAt ? new Date(input.connectedAt) : null;
  const ageDays = connectedAt
    ? Math.max(0, (now.getTime() - connectedAt.getTime()) / (24 * 3600 * 1000))
    : 0;
  const dayNumber = Math.floor(ageDays) + 1;

  let stage: WarmupStage = "NEW";
  let label = "New (<7 days)";
  if (ageDays >= 28) {
    stage = "MATURE";
    label = "Mature (28+ days)";
  } else if (ageDays >= 7) {
    stage = "WARMING";
    label = "Warming (7–28 days)";
  }

  let recommendedCap: number;
  if (dayNumber <= 3) {
    recommendedCap = 0;
  } else if (dayNumber <= 7) {
    recommendedCap = Math.min(20, configuredCap);
  } else if (dayNumber <= 14) {
    recommendedCap = Math.min(40, configuredCap);
  } else if (dayNumber <= 21) {
    recommendedCap = Math.min(60, configuredCap);
  } else {
    recommendedCap = configuredCap;
  }

  if (inRecovery) {
    recommendedCap = Math.min(recommendedCap, Math.max(10, Math.floor(configuredCap * 0.5)));
  }

  const isOverridden = Boolean(input.warmupOverride);
  let effectiveCap = isOverridden ? configuredCap : recommendedCap;
  if (isRestricted) {
    effectiveCap = 0;
  }

  return {
    stage,
    label,
    ageDays: Math.floor(ageDays),
    dayNumber,
    recommendedCap,
    effectiveCap,
    isOverridden,
    isRestricted,
    inRecovery,
    fastAllowed: ageDays >= FAST_PRESET_MIN_AGE_DAYS && !isRestricted && !inRecovery,
  };
}

/**
 * Parses "HH:MM" into minutes since midnight [0..1439].
 */
export function parseTimeHHMM(hhmm: string, fallbackMinutes: number): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!match) return fallbackMinutes;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return fallbackMinutes;
  return h * 60 + m;
}

export function getLocalTimeParts(
  date: Date,
  timeZone: string
): { dateStr: string; weekday: number; minutesOfDay: number } {
  let tz = timeZone || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    tz = "UTC";
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const hour = Number(map.hour ?? 0) % 24;
  const minute = Number(map.minute ?? 0);
  const dateStr = `${map.year}-${map.month}-${map.day}`;

  return {
    dateStr,
    weekday: weekdayMap[map.weekday ?? "Mon"] ?? 1,
    minutesOfDay: hour * 60 + minute,
  };
}

export function isWithinSendWindow(
  startStr: string,
  endStr: string,
  timeZone: string,
  options: {
    skipSundays?: boolean;
    holidayDates?: string[];
    now?: Date;
  } = {}
): boolean {
  const now = options.now ?? new Date();
  const local = getLocalTimeParts(now, timeZone);

  if (options.skipSundays && local.weekday === 0) {
    return false;
  }
  if (
    Array.isArray(options.holidayDates) &&
    options.holidayDates.includes(local.dateStr)
  ) {
    return false;
  }

  const startMin = parseTimeHHMM(startStr, 10 * 60);
  const endMin = parseTimeHHMM(endStr, 19 * 60);

  if (startMin === endMin) return true;
  if (startMin < endMin) {
    return local.minutesOfDay >= startMin && local.minutesOfDay < endMin;
  }
  // Overnight window (e.g., 22:00 to 06:00)
  return local.minutesOfDay >= startMin || local.minutesOfDay < endMin;
}

/**
 * Finds the next UTC Date when the send window is open (searches up to 14 days ahead).
 */
export function getNextSendWindowStart(
  startStr: string,
  endStr: string,
  timeZone: string,
  options: {
    skipSundays?: boolean;
    holidayDates?: string[];
    after?: Date;
    forceNextDay?: boolean;
  } = {}
): Date {
  const base = new Date((options.after ?? new Date()).getTime() + 60_000);
  base.setUTCSeconds(0, 0);

  const startParts = getLocalTimeParts(base, timeZone);
  // Step in 15-minute increments for up to 14 days, then refine to exact minute
  const maxSteps = 14 * 24 * 4;
  let candidate: Date | null = null;

  for (let step = 0; step < maxSteps; step++) {
    const t = new Date(base.getTime() + step * 15 * 60_000);
    const local = getLocalTimeParts(t, timeZone);
    if (options.forceNextDay && local.dateStr === startParts.dateStr) {
      continue;
    }
    if (
      isWithinSendWindow(startStr, endStr, timeZone, {
        skipSundays: options.skipSundays,
        holidayDates: options.holidayDates,
        now: t,
      })
    ) {
      // Backtrack up to 14 minutes to find exact opening minute
      let exact = t;
      for (let m = 1; m <= 14; m++) {
        const prev = new Date(t.getTime() - m * 60_000);
        const prevLocal = getLocalTimeParts(prev, timeZone);
        if (options.forceNextDay && prevLocal.dateStr === startParts.dateStr) {
          break;
        }
        if (
          isWithinSendWindow(startStr, endStr, timeZone, {
            skipSundays: options.skipSundays,
            holidayDates: options.holidayDates,
            now: prev,
          })
        ) {
          exact = prev;
        } else {
          break;
        }
      }
      candidate = exact;
      break;
    }
  }

  return candidate ?? new Date(base.getTime() + 24 * 3600 * 1000);
}

/**
 * Returns the UTC timestamp corresponding to midnight (00:00) of the current local day in `timeZone`.
 */
export function getStartOfLocalDay(timeZone: string, now = new Date()): Date {
  const currentLocal = getLocalTimeParts(now, timeZone);
  // Subtract minutesOfDay to get near midnight, then adjust by +/- a few minutes for DST safety
  const approx = new Date(
    now.getTime() - currentLocal.minutesOfDay * 60_000
  );
  approx.setUTCSeconds(0, 0);
  return approx;
}

/**
 * Infers a rough IANA timezone from an international phone number's country code.
 */
export function inferTimezoneFromPhone(phoneDigits: string): string | null {
  const digits = phoneDigits.replace(/\D/g, "");
  if (digits.startsWith("91")) return "Asia/Kolkata";
  if (digits.startsWith("971")) return "Asia/Dubai";
  if (digits.startsWith("966")) return "Asia/Riyadh";
  if (digits.startsWith("65")) return "Asia/Singapore";
  if (digits.startsWith("60")) return "Asia/Kuala_Lumpur";
  if (digits.startsWith("61")) return "Australia/Sydney";
  if (digits.startsWith("64")) return "Pacific/Auckland";
  if (digits.startsWith("81")) return "Asia/Tokyo";
  if (digits.startsWith("44")) return "Europe/London";
  if (digits.startsWith("49")) return "Europe/Berlin";
  if (digits.startsWith("33")) return "Europe/Paris";
  if (digits.startsWith("34")) return "Europe/Madrid";
  if (digits.startsWith("39")) return "Europe/Rome";
  if (digits.startsWith("55")) return "America/Sao_Paulo";
  if (digits.startsWith("52")) return "America/Mexico_City";
  if (digits.startsWith("1")) return "America/New_York";
  if (digits.startsWith("27")) return "Africa/Johannesburg";
  if (digits.startsWith("234")) return "Africa/Lagos";
  return null;
}

/**
 * Skewed random delay between min and max seconds (bell/skewed toward middle-upper)
 * plus occasional longer random pauses (~12% chance of 1.4x–2.1x delay).
 */
export function skewedRandomDelaySec(
  minSec: number,
  maxSec: number
): { delaySec: number; isExtendedPause: boolean } {
  const low = Math.max(0, Math.min(minSec, maxSec));
  const high = Math.max(low, Math.max(minSec, maxSec));
  if (high === low) return { delaySec: low, isExtendedPause: false };

  // Skewed distribution using max-biased triangular average
  const u1 = Math.random();
  const u2 = Math.random();
  const skewed = 0.65 * ((u1 + u2) / 2) + 0.35 * Math.max(u1, u2);
  let delaySec = Math.round(low + skewed * (high - low));

  // Occasional longer human-like distraction pause (~12% of messages)
  const isExtendedPause = Math.random() < 0.12 && delaySec > 0;
  if (isExtendedPause) {
    const multiplier = 1.4 + Math.random() * 0.7;
    delaySec = Math.round(delaySec * multiplier);
  }

  return { delaySec, isExtendedPause };
}

/**
 * Computes human-like typing duration scaled by message length.
 */
export function computeTypingDurationMs(text: string): number {
  const len = text.trim().length;
  const base = Math.min(10500, Math.max(1400, len * 45));
  const jitter = Math.round((Math.random() - 0.3) * 1200);
  return Math.max(1200, Math.min(12000, base + jitter));
}

const URL_REGEX =
  /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|io|co|in|ai|app|me|dev|xyz|info|biz)(?:\/\S*)?/i;

export function containsUrl(text: string): boolean {
  return URL_REGEX.test(text);
}

export function hasExcessiveCaps(text: string): boolean {
  const letters = text.replace(/[^a-zA-Z]/g, "");
  if (letters.length < 8) return false;
  const upper = letters.replace(/[^A-Z]/g, "").length;
  if (upper / letters.length > 0.35) return true;
  // Or 2+ consecutive ALL-CAPS words of >=4 chars
  const capsWords = text.match(/\b[A-Z]{4,}\b/g) || [];
  return capsWords.length >= 2;
}

export function hasManyExclamations(text: string): boolean {
  const count = (text.match(/!/g) || []).length;
  return count >= 3;
}

function wordSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/\{\{[^}]+\}\}|\{[^}]+\}/g, " ")
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2)
  );
}

export function jaccardSimilarity(a: string, b: string): number {
  const setA = wordSet(a);
  const setB = wordSet(b);
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export interface VariantAnalysis {
  hasLinks: boolean;
  linkIndices: number[];
  capsIndices: number[];
  exclamationIndices: number[];
  tooSimilar: boolean;
  maxSimilarityPct: number;
  singleVariant: boolean;
  warnings: string[];
}

export function analyzeMessageVariants(messages: string[]): VariantAnalysis {
  const clean = messages.map((m) => m.trim()).filter(Boolean);
  const linkIndices: number[] = [];
  const capsIndices: number[] = [];
  const exclamationIndices: number[] = [];

  clean.forEach((msg, idx) => {
    if (containsUrl(msg)) linkIndices.push(idx + 1);
    if (hasExcessiveCaps(msg)) capsIndices.push(idx + 1);
    if (hasManyExclamations(msg)) exclamationIndices.push(idx + 1);
  });

  let maxSim = 0;
  let minSim = 1;
  for (let i = 0; i < clean.length; i++) {
    for (let j = i + 1; j < clean.length; j++) {
      const sim = jaccardSimilarity(clean[i], clean[j]);
      if (sim > maxSim) maxSim = sim;
      if (sim < minSim) minSim = sim;
    }
  }

  const singleVariant = clean.length === 1;
  const tooSimilar = clean.length >= 2 && minSim >= 0.75;
  const warnings: string[] = [];

  if (singleVariant) {
    warnings.push(
      "Only 1 message variant configured. Add 2–4 varied templates + {spintax|options} to reduce pattern detection."
    );
  }
  if (tooSimilar) {
    warnings.push(
      `All message variants are very similar (${Math.round(minSim * 100)}%+ word overlap). Vary phrasing and openings.`
    );
  }
  if (linkIndices.length > 0) {
    warnings.push(
      `Variant(s) #${linkIndices.join(", #")} contain URLs/links. Cold messages with links carry higher restriction risk.`
    );
  }
  if (capsIndices.length > 0) {
    warnings.push(
      `Variant(s) #${capsIndices.join(", #")} use ALL CAPS, which triggers spam filters.`
    );
  }
  if (exclamationIndices.length > 0) {
    warnings.push(
      `Variant(s) #${exclamationIndices.join(", #")} have 3+ exclamation marks (!). Tone down punctuation.`
    );
  }

  return {
    hasLinks: linkIndices.length > 0,
    linkIndices,
    capsIndices,
    exclamationIndices,
    tooSimilar,
    maxSimilarityPct: Math.round(maxSim * 100),
    singleVariant,
    warnings,
  };
}

export function matchesOptOutKeyword(
  incomingText: string,
  keywordsCsv: string
): boolean {
  const normalized = incomingText.trim().toLowerCase();
  if (!normalized) return false;

  const keywords = keywordsCsv
    .split(",")
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);

  for (const kw of keywords) {
    if (normalized === kw) return true;
    // Match whole phrase or at word boundary for short messages
    if (normalized.length <= 60) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`\\b${escaped}\\b`, "i").test(normalized)) {
        return true;
      }
    }
  }
  return false;
}

export interface RiskCheckItem {
  id: string;
  label: string;
  status: "pass" | "warn" | "block";
  detail: string;
}

export interface PreSendRiskReport {
  score: number;
  level: "SAFE" | "CAUTION" | "HIGH_RISK";
  canLaunch: boolean;
  estimatedDays: number;
  checks: RiskCheckItem[];
  blockers: RiskCheckItem[];
  warnings: RiskCheckItem[];
}

export function evaluatePreSendRisk(input: {
  sessionName: string;
  sessionStatus: string;
  warmup: WarmupInfo;
  sentToday: number;
  recipientCount: number;
  previouslyMessagedCount: number;
  dncOverlapCount: number;
  verifyNumber: boolean;
  blockLinksFirst: boolean;
  allowLinksAfterReply: boolean;
  linkPreview: boolean;
  presetId: string;
  minDelaySec: number;
  messages: string[];
  provider?: string;
}): PreSendRiskReport {
  const checks: RiskCheckItem[] = [];
  let score = 100;

  // 1. Session status
  if (input.provider === "CLOUD_API") {
    checks.push({
      id: "session_status",
      label: "Messaging Provider",
      status: "pass",
      detail: "Official WhatsApp Cloud API selected.",
    });
  } else if (input.warmup.isRestricted) {
    score -= 35;
    checks.push({
      id: "session_status",
      label: "Session Status",
      status: "warn",
      detail: `Session "${input.sessionName}" is marked in Restriction Recovery Mode. Launching carries high risk.`,
    });
  } else if (input.sessionStatus !== "WORKING") {
    score -= 25;
    checks.push({
      id: "session_status",
      label: "Session Status",
      status: "warn",
      detail: `Session "${input.sessionName}" is ${input.sessionStatus} (expected WORKING). Sending may pause if WAHA is not connected.`,
    });
  } else {
    checks.push({
      id: "session_status",
      label: "Session Status",
      status: "pass",
      detail: `Session "${input.sessionName}" is connected and WORKING.`,
    });
  }

  // 2. Number age & warm-up status
  if (input.provider !== "CLOUD_API") {
    if (input.warmup.effectiveCap <= 0 && !input.warmup.isRestricted) {
      score -= 20;
      checks.push({
        id: "warmup_age",
        label: "Number Age & Warm-up",
        status: "warn",
        detail: `Number is Day ${input.warmup.dayNumber} (${input.warmup.label}). Recommended Days 1–3 limit is 0; if launched anyway, your session daily cap (${input.warmup.isOverridden ? input.warmup.effectiveCap : "configured cap"}) will apply.`,
      });
    } else if (input.warmup.stage === "NEW" || input.warmup.stage === "WARMING") {
      score -= 10;
      checks.push({
        id: "warmup_age",
        label: "Number Age & Warm-up",
        status: "warn",
        detail: `${input.warmup.label} · Effective daily cap: ${input.warmup.effectiveCap} msgs/day (${input.sentToday} sent today).`,
      });
    } else {
      checks.push({
        id: "warmup_age",
        label: "Number Age & Warm-up",
        status: "pass",
        detail: `${input.warmup.label} · Effective daily cap: ${input.warmup.effectiveCap} msgs/day (${input.sentToday} sent today).`,
      });
    }
  }

  // 3. Daily cap vs list size
  const effectiveCap = Math.max(0, input.warmup.effectiveCap);
  const netRecipients = Math.max(
    0,
    input.recipientCount - input.dncOverlapCount - input.previouslyMessagedCount
  );
  const remainingToday = Math.max(0, effectiveCap - input.sentToday);
  const estimatedDays =
    input.provider === "CLOUD_API"
      ? 1
      : effectiveCap > 0
        ? Math.max(
            1,
            Math.ceil(Math.max(0, netRecipients - remainingToday) / effectiveCap) +
              (remainingToday > 0 || netRecipients === 0 ? 1 : 0)
          )
        : 0;

  if (input.provider !== "CLOUD_API" && effectiveCap > 100) {
    score -= 15;
    checks.push({
      id: "daily_cap",
      label: "Daily Cap vs List Size",
      status: "warn",
      detail: `Daily cap is ${effectiveCap}/day (>100 carries higher ban risk). ${netRecipients} net contacts (~${estimatedDays} day(s)).`,
    });
  } else if (input.provider !== "CLOUD_API" && netRecipients > remainingToday && effectiveCap > 0) {
    checks.push({
      id: "daily_cap",
      label: "Daily Cap vs List Size",
      status: "warn",
      detail: `${netRecipients} contacts exceed today's remaining cap (${remainingToday}). Campaign will auto-pause and spread across ~${estimatedDays} days.`,
    });
  } else {
    checks.push({
      id: "daily_cap",
      label: "Daily Cap vs List Size",
      status: "pass",
      detail: `${netRecipients} net contacts fit within ${effectiveCap}/day cap (~${estimatedDays} day).`,
    });
  }

  // 4. Verify number enabled
  if (!input.verifyNumber) {
    score -= 12;
    checks.push({
      id: "verify_number",
      label: "Verify WhatsApp Registration",
      status: "warn",
      detail: "Verify Number Exists is OFF. Sending to unregistered numbers increases failure rates.",
    });
  } else {
    checks.push({
      id: "verify_number",
      label: "Verify WhatsApp Registration",
      status: "pass",
      detail: "Unregistered numbers will be skipped before sending (excluded from daily cap).",
    });
  }

  // 5. Message content (links, CAPS, variants, similarity)
  const analysis = analyzeMessageVariants(input.messages);
  if (analysis.hasLinks && input.blockLinksFirst && !input.allowLinksAfterReply) {
    score -= 20;
    checks.push({
      id: "message_links",
      label: "Message Links & Content",
      status: "warn",
      detail: `Variant(s) #${analysis.linkIndices.join(", #")} contain URLs while "Block links in first message" is ON (messages with URLs will be skipped unless you uncheck that option).`,
    });
  } else if (analysis.warnings.length > 0) {
    score -= Math.min(20, analysis.warnings.length * 7);
    checks.push({
      id: "message_content",
      label: "Message Variants & Tone",
      status: "warn",
      detail: analysis.warnings[0],
    });
  } else {
    checks.push({
      id: "message_content",
      label: "Message Variants & Tone",
      status: "pass",
      detail: `${input.messages.length} distinct variants with no spam triggers detected.`,
    });
  }

  if (input.linkPreview) {
    score -= 5;
    checks.push({
      id: "link_preview",
      label: "URL Link Preview",
      status: "warn",
      detail: "Link Preview is ON. Recommended OFF for cold outreach.",
    });
  }

  // 6. Delay preset suitable for number age
  if (
    input.provider !== "CLOUD_API" &&
    (input.presetId === "fast" || input.minDelaySec < 30) &&
    !input.warmup.fastAllowed
  ) {
    score -= 20;
    checks.push({
      id: "delay_preset",
      label: "Delay Preset vs Number Age",
      status: "warn",
      detail: `Fast / <30s delay is risky for numbers under ${FAST_PRESET_MIN_AGE_DAYS} days old (current: ${input.warmup.ageDays}d). Balanced or Ultra Safe is recommended.`,
    });
  } else if (input.presetId === "fast" || input.minDelaySec < 30) {
    score -= 12;
    checks.push({
      id: "delay_preset",
      label: "Delay Preset vs Number Age",
      status: "warn",
      detail: `Fast sending (${input.minDelaySec}s+ min delay) carries elevated restriction risk.`,
    });
  } else {
    checks.push({
      id: "delay_preset",
      label: "Delay Preset vs Number Age",
      status: "pass",
      detail: `Safe pacing (${input.minDelaySec}s+ min delay) matches session age (${input.warmup.ageDays}d).`,
    });
  }

  // 7. Previously messaged & Do Not Contact
  if (input.dncOverlapCount > 0 || input.previouslyMessagedCount > 0) {
    checks.push({
      id: "overlap",
      label: "Duplicate & Opt-Out Protection",
      status: "pass",
      detail: `Will auto-skip ${input.dncOverlapCount} Do-Not-Contact & ${input.previouslyMessagedCount} previously messaged contacts.`,
    });
  } else {
    checks.push({
      id: "overlap",
      label: "Duplicate & Opt-Out Protection",
      status: "pass",
      detail: "0 opted-out or duplicate contacts in this batch.",
    });
  }

  const clampedScore = Math.max(0, Math.min(100, score));
  const blockers: RiskCheckItem[] = [];
  const warnings = checks.filter((c) => c.status === "warn" || c.status === "block");

  return {
    score: clampedScore,
    level:
      clampedScore < 50
        ? "HIGH_RISK"
        : warnings.length > 0 || clampedScore < 80
          ? "CAUTION"
          : "SAFE",
    canLaunch: true,
    estimatedDays,
    checks,
    blockers,
    warnings,
  };
}
