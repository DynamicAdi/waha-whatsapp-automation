/**
 * Phone number normalization, international format validation, chatId formatting,
 * spintax resolution, and message template interpolation.
 */

export interface ContactInput {
  phone: string;
  name?: string | null;
  variables?: Record<string, string> | null;
  source?: "CSV" | "MANUAL";
}

export function cleanCountryCode(code?: string | null): string {
  if (!code) return "";
  return code.replace(/\D/g, "");
}

/**
 * Checks whether a raw phone string is explicitly written in international format
 * (starts with '+' or '00', followed by valid 7..15 digit count).
 */
export function isExplicitInternationalPhone(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const compact = trimmed.replace(/[\s().-]/g, "");
  if (compact.startsWith("+")) {
    const digits = compact.slice(1);
    return /^\d{7,15}$/.test(digits);
  }
  if (compact.startsWith("00")) {
    const digits = compact.slice(2);
    return /^\d{7,15}$/.test(digits);
  }
  return false;
}

/**
 * Normalizes a phone string into digits-only format suitable for WhatsApp `chatId`.
 * Returns null if the resulting digit count is outside valid E.164 bounds (7..15).
 */
export function normalizePhone(
  raw: string,
  defaultCountryCode?: string | null
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hasExplicitPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");

  if (digits.startsWith("00") && digits.length > 10) {
    digits = digits.slice(2);
  }

  const cc = cleanCountryCode(defaultCountryCode);
  if (!hasExplicitPlus && cc) {
    if (digits.startsWith("0") && digits.length >= 10) {
      digits = digits.slice(1);
    }
    if (digits.length <= 10 && !digits.startsWith(cc)) {
      digits = `${cc}${digits}`;
    }
  }

  if (digits.length < 7 || digits.length > 15) {
    return null;
  }
  return digits;
}

/**
 * Applies an editable international prefix (e.g. "+91") to a phone string
 * when it lacks an explicit "+" prefix.
 */
export function applyInternationalPrefix(
  raw: string,
  prefix = "+91"
): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  if (trimmed.startsWith("+")) return trimmed;

  let digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("00") && digits.length > 10) {
    return `+${digits.slice(2)}`;
  }

  const cc = cleanCountryCode(prefix) || "91";
  if (digits.startsWith("0") && digits.length >= 10) {
    digits = digits.slice(1);
  }
  if (digits.length <= 10) {
    return `+${cc}${digits}`;
  }
  return `+${digits}`;
}

export function toChatId(phoneDigits: string): string {
  const clean = phoneDigits.replace(/\D/g, "");
  return `${clean}@c.us`;
}

/**
 * Resolves single-brace spintax like {Hi|Hello|Hey} while leaving {{variables}} untouched.
 * Single-brace tokens containing '|' are resolved as spintax.
 */
export function resolveSpintax(text: string): string {
  return text.replace(/(?<!\{)\{([^{}]+)\}(?!\})/g, (full, inner: string) => {
    if (!inner.includes("|")) {
      return full;
    }
    const options = inner.split("|").map((opt) => opt.trim());
    if (options.length === 0) return "";
    return options[Math.floor(Math.random() * options.length)] ?? "";
  });
}

/**
 * Replaces {{name}}, {{phone}}, {{company}}, {{custom1}}, {{custom2}} and any custom {{column}}
 * as well as single-brace {name}, {company}, {custom1}, {custom2}, {phone} tokens from CSV variables,
 * then resolves any {option1|option2} spintax.
 */
export function interpolateMessage(
  template: string,
  recipient: {
    phone: string;
    name?: string | null;
    variables?: Record<string, unknown> | null;
  },
  options: { deterministicPreview?: boolean } = {}
): string {
  const lookup: Record<string, string> = {};

  if (recipient.variables && typeof recipient.variables === "object") {
    for (const [k, v] of Object.entries(recipient.variables)) {
      if (v !== undefined && v !== null) {
        lookup[k.trim().toLowerCase()] = String(v);
      }
    }
  }

  lookup["phone"] = recipient.phone;
  lookup["number"] = recipient.phone;
  lookup["name"] = recipient.name?.trim() || lookup["name"] || "";
  if (lookup["company"] === undefined) lookup["company"] = "";
  if (lookup["custom1"] === undefined) lookup["custom1"] = "";
  if (lookup["custom2"] === undefined) lookup["custom2"] = "";

  // 1. Replace double-brace variables: {{name}}, {{company}}, {{custom1}}, etc.
  let replaced = template.replace(
    /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g,
    (_, key: string) => {
      const val = lookup[key.toLowerCase()];
      return val !== undefined ? val : "";
    }
  );

  // 2. Replace single-brace variable tokens without '|': {name}, {company}, {custom1}, {custom2}
  replaced = replaced.replace(
    /(?<!\{)\{\s*([a-zA-Z0-9_.-]+)\s*\}(?!\})/g,
    (full, key: string) => {
      const val = lookup[key.toLowerCase()];
      return val !== undefined ? val : full;
    }
  );

  if (options.deterministicPreview) {
    return replaced.replace(/(?<!\{)\{([^{}]+)\}(?!\})/g, (full, inner: string) => {
      if (!inner.includes("|")) return full;
      const choices = inner.split("|").map((o) => o.trim());
      return choices[0] ?? "";
    });
  }

  return resolveSpintax(replaced);
}

/**
 * Parses manual multiline / comma-separated phone entries.
 */
export function parseManualNumbers(
  input: string,
  defaultCountryCode?: string | null
): { valid: ContactInput[]; invalid: string[] } {
  const valid: ContactInput[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    const pipeParts = line.split("|").map((p) => p.trim());
    if (pipeParts.length >= 2) {
      const normalized = normalizePhone(pipeParts[0], defaultCountryCode);
      if (normalized) {
        if (!seen.has(normalized)) {
          seen.add(normalized);
          valid.push({
            phone: normalized,
            name: pipeParts[1] || null,
            source: "MANUAL",
          });
        }
      } else {
        invalid.push(line);
      }
      continue;
    }

    const commaParts = line.split(",").map((p) => p.trim());
    if (commaParts.length === 2 && !/^\+?\d[\d\s()-]{6,}$/.test(commaParts[1])) {
      const normalized = normalizePhone(commaParts[0], defaultCountryCode);
      if (normalized) {
        if (!seen.has(normalized)) {
          seen.add(normalized);
          valid.push({
            phone: normalized,
            name: commaParts[1] || null,
            source: "MANUAL",
          });
        }
      } else {
        invalid.push(line);
      }
      continue;
    }

    const tokens = line
      .split(/[,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    for (const token of tokens) {
      const normalized = normalizePhone(token, defaultCountryCode);
      if (normalized) {
        if (!seen.has(normalized)) {
          seen.add(normalized);
          valid.push({ phone: normalized, name: null, source: "MANUAL" });
        }
      } else {
        invalid.push(token);
      }
    }
  }

  return { valid, invalid };
}
