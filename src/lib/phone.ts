/**
 * Phone number normalization, chatId formatting, and message template interpolation.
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

  // Strip leading 00 international exit prefix if provided
  if (digits.startsWith("00") && digits.length > 10) {
    digits = digits.slice(2);
  }

  const cc = cleanCountryCode(defaultCountryCode);
  if (!hasExplicitPlus && cc) {
    // Strip leading trunk '0' (e.g. 09876543210 -> 9876543210) before prepending country code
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

export function toChatId(phoneDigits: string): string {
  const clean = phoneDigits.replace(/\D/g, "");
  return `${clean}@c.us`;
}

/**
 * Replaces {{name}}, {{phone}}, and any custom {{column}} tokens from CSV variables.
 */
export function interpolateMessage(
  template: string,
  recipient: {
    phone: string;
    name?: string | null;
    variables?: Record<string, unknown> | null;
  }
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

  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_, key: string) => {
    const val = lookup[key.toLowerCase()];
    return val !== undefined ? val : "";
  });
}

/**
 * Parses manual multiline / comma-separated phone entries.
 * Supports formats like:
 *   +919876543210
 *   919876543210, John Doe
 *   919876543210 | Alice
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
    // If line has comma without name (e.g. "1234567890, 9876543210"), split if second part looks like a phone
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
      // Treat as "phone, name"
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

    // Otherwise treat each comma/semicolon token as a standalone number
    const tokens = line.split(/[,;]+/).map((t) => t.trim()).filter(Boolean);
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
