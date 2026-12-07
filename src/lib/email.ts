/**
 * Email address validation, manual list parsing, template interpolation,
 * rich HTML -> plain-text fallback, clean HTML wrapper, and spam-risk analyzer.
 */

export interface EmailContactInput {
  email: string;
  name?: string | null;
  variables?: Record<string, string> | null;
  source?: "CSV" | "MANUAL";
}

const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

export function normalizeEmail(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned.length > 254) return null;
  if (!EMAIL_REGEX.test(cleaned)) return null;
  return cleaned;
}

export function parseManualEmails(input: string): {
  valid: EmailContactInput[];
  invalid: string[];
} {
  const valid: EmailContactInput[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    const pipeParts = line.split("|").map((p) => p.trim());
    if (pipeParts.length >= 2) {
      const email = normalizeEmail(pipeParts[0]);
      if (email) {
        if (!seen.has(email)) {
          seen.add(email);
          valid.push({
            email,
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
    if (commaParts.length === 2 && !commaParts[1].includes("@")) {
      const email = normalizeEmail(commaParts[0]);
      if (email) {
        if (!seen.has(email)) {
          seen.add(email);
          valid.push({
            email,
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
      const email = normalizeEmail(token);
      if (email) {
        if (!seen.has(email)) {
          seen.add(email);
          valid.push({ email, name: null, source: "MANUAL" });
        }
      } else {
        invalid.push(token);
      }
    }
  }

  return { valid, invalid };
}

export function interpolateEmailTemplate(
  template: string,
  recipient: {
    email: string;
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

  lookup["email"] = recipient.email;
  lookup["name"] = recipient.name?.trim() || lookup["name"] || "there";

  return template.replace(
    /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g,
    (_, key: string) => {
      const val = lookup[key.toLowerCase()];
      return val !== undefined ? val : "";
    }
  );
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h1|h2|h3|h4|blockquote|tr)>/gi, "\n\n")
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isHtmlString(str: string): boolean {
  return /<(p|div|br|strong|b|em|i|u|ul|ol|li|a|span|h[1-6]|blockquote)\b[^>]*>/i.test(
    str
  );
}

/**
 * Wraps rich HTML or plain text into a minimal, high-deliverability email HTML document.
 */
export function buildCleanEmailHtml(
  content: string,
  unsubscribeFooter?: string
): string {
  const innerHtml = isHtmlString(content)
    ? content
    : content
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
        .map(
          (p) =>
            `<p style="margin:0 0 14px 0;">${escapeHtml(p).replace(/\n/g, "<br />")}</p>`
        )
        .join("");

  const footer = unsubscribeFooter
    ? `<p style="margin-top:24px;padding-top:12px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">${escapeHtml(unsubscribeFooter)}</p>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background-color:#ffffff;">
  <div style="max-width:600px;margin:0 auto;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#111827;">
    ${innerHtml}
    ${footer}
  </div>
</body>
</html>`;
}

const SPAM_PHRASES = [
  "100% free",
  "act now",
  "buy now",
  "click here",
  "earn money",
  "free money",
  "guaranteed",
  "limited time offer",
  "make money fast",
  "no obligation",
  "risk free",
  "urgent",
  "winner",
];

export function analyzeEmailSpamRisk(
  subjects: string[],
  bodies: string[]
): { score: "GOOD" | "FAIR" | "RISKY"; warnings: string[] } {
  const warnings: string[] = [];
  const allSubjects = subjects.join(" ").trim();
  const plainBodies = bodies.map((b) => stripHtmlTags(b)).join(" ").trim();
  const combined = `${allSubjects} ${plainBodies}`.toLowerCase();

  if (subjects.some((s) => s.length > 6 && s === s.toUpperCase())) {
    warnings.push("Avoid ALL-CAPS subject lines — major spam filter trigger.");
  }
  if (/!{2,}/.test(allSubjects) || /!{3,}/.test(plainBodies)) {
    warnings.push("Avoid multiple exclamation marks (!! / !!!).");
  }
  const matchedPhrases = SPAM_PHRASES.filter((p) => combined.includes(p));
  if (matchedPhrases.length > 0) {
    warnings.push(
      `Avoid promotional spam phrases: ${matchedPhrases.slice(0, 3).join(", ")}.`
    );
  }
  if (/(bit\.ly|tinyurl\.com|goo\.gl|t\.co|rb\.gy)/i.test(combined)) {
    warnings.push(
      "URL shorteners (bit.ly, tinyurl) frequently trigger spam filters. Use your full domain."
    );
  }
  if (subjects.filter((s) => s.trim()).length < 2) {
    warnings.push(
      "Add at least 2 subject variants for better rotation diversity."
    );
  }
  if (!/\{\{\s*name\s*\}\}/i.test(plainBodies)) {
    warnings.push(
      "Consider personalizing with {{name}} to avoid identical bulk fingerprints."
    );
  }

  const score =
    warnings.length === 0 ? "GOOD" : warnings.length <= 2 ? "FAIR" : "RISKY";
  return { score, warnings };
}
