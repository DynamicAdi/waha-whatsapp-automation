import crypto from "node:crypto";
import dns from "node:dns/promises";
import nodemailer, { type Transporter } from "nodemailer";
import { prisma } from "@/lib/db";
import { buildCleanEmailHtml } from "@/lib/email";

export interface SmtpCredentials {
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  unsubscribeEmail: string;
  unsubscribeUrl: string;
  dkimDomain: string;
  dkimSelector: string;
  dkimPrivateKey: string;
  configured: boolean;
}

export async function getUserSmtpConfig(
  userId: string
): Promise<SmtpCredentials> {
  const saved = await prisma.smtpConfig.findUnique({
    where: { userId },
  });

  if (saved && saved.host.trim() && saved.fromEmail.trim()) {
    return {
      host: saved.host.trim(),
      port: saved.port || 587,
      secure: saved.secure,
      username: saved.username.trim(),
      password: saved.password,
      fromName: saved.fromName.trim(),
      fromEmail: saved.fromEmail.trim(),
      replyTo: saved.replyTo.trim(),
      unsubscribeEmail: saved.unsubscribeEmail.trim(),
      unsubscribeUrl: saved.unsubscribeUrl.trim(),
      dkimDomain: saved.dkimDomain.trim(),
      dkimSelector: saved.dkimSelector.trim(),
      dkimPrivateKey: saved.dkimPrivateKey.trim(),
      configured: true,
    };
  }

  return {
    host: "",
    port: 587,
    secure: false,
    username: "",
    password: "",
    fromName: "WAHA Pulse",
    fromEmail: "",
    replyTo: "",
    unsubscribeEmail: "",
    unsubscribeUrl: "",
    dkimDomain: "",
    dkimSelector: "",
    dkimPrivateKey: "",
    configured: false,
  };
}

export function createSmtpTransporter(
  creds: SmtpCredentials,
  pooled = false
): Transporter {
  if (!creds.host || !creds.fromEmail) {
    throw new Error("SMTP Host and From Email must be configured first.");
  }

  const dkim =
    creds.dkimDomain && creds.dkimSelector && creds.dkimPrivateKey
      ? {
          domainName: creds.dkimDomain,
          keySelector: creds.dkimSelector,
          privateKey: creds.dkimPrivateKey.replace(/\\n/g, "\n"),
        }
      : undefined;

  if (pooled) {
    return nodemailer.createTransport({
      pool: true,
      maxConnections: 1,
      maxMessages: 50,
      host: creds.host,
      port: creds.port,
      secure: creds.secure,
      auth: creds.username
        ? {
            user: creds.username,
            pass: creds.password,
          }
        : undefined,
      tls: {
        minVersion: "TLSv1.2",
      },
      dkim,
    });
  }

  return nodemailer.createTransport({
    host: creds.host,
    port: creds.port,
    secure: creds.secure,
    auth: creds.username
      ? {
          user: creds.username,
          pass: creds.password,
        }
      : undefined,
    tls: {
      minVersion: "TLSv1.2",
    },
    dkim,
  });
}

export async function verifyDomainMx(
  email: string,
  cache?: Map<string, boolean>
): Promise<boolean> {
  const domain = email.split("@")[1]?.toLowerCase().trim();
  if (!domain) return false;
  if (cache?.has(domain)) {
    return cache.get(domain) ?? false;
  }

  try {
    const records = await dns.resolveMx(domain);
    const hasMx = Array.isArray(records) && records.length > 0;
    cache?.set(domain, hasMx);
    return hasMx;
  } catch {
    cache?.set(domain, false);
    return false;
  }
}

export async function sendDeliverableEmail(
  transporter: Transporter,
  creds: SmtpCredentials,
  params: {
    toEmail: string;
    toName?: string | null;
    subject: string;
    bodyText: string;
    contentType: "TEXT" | "HTML" | "MIXED";
    includeUnsubscribe: boolean;
  }
): Promise<{ messageId?: string }> {
  const fromDomain = creds.fromEmail.split("@")[1] || "localhost";
  const fromHeader = creds.fromName
    ? `"${creds.fromName.replace(/"/g, "")}" <${creds.fromEmail}>`
    : creds.fromEmail;
  const toHeader = params.toName
    ? `"${params.toName.replace(/"/g, "")}" <${params.toEmail}>`
    : params.toEmail;

  const headers: Record<string, string> = {
    "X-Mailer": "WAHA-Pulse-Mailer",
  };

  let unsubscribeFooter: string | undefined;
  if (params.includeUnsubscribe) {
    const unsubTargets: string[] = [];
    const mailtoTarget = creds.unsubscribeEmail || creds.replyTo || creds.fromEmail;
    if (mailtoTarget) {
      unsubTargets.push(`<mailto:${mailtoTarget}?subject=unsubscribe>`);
    }
    if (creds.unsubscribeUrl) {
      unsubTargets.push(`<${creds.unsubscribeUrl}>`);
      headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    }
    if (unsubTargets.length > 0) {
      headers["List-Unsubscribe"] = unsubTargets.join(", ");
    }
    unsubscribeFooter = creds.unsubscribeUrl
      ? `If you prefer not to receive these updates, unsubscribe here: ${creds.unsubscribeUrl}`
      : `If you prefer not to receive these emails, simply reply with "unsubscribe" or email ${mailtoTarget}.`;
  }

  const fullPlainText = unsubscribeFooter
    ? `${params.bodyText.trim()}\n\n--\n${unsubscribeFooter}`
    : params.bodyText.trim();

  const html =
    params.contentType === "TEXT"
      ? undefined
      : params.contentType === "HTML" && /<[a-z][\s\S]*>/i.test(params.bodyText)
        ? params.bodyText
        : buildCleanEmailHtml(params.bodyText, unsubscribeFooter);

  const info = await transporter.sendMail({
    from: fromHeader,
    to: toHeader,
    replyTo: creds.replyTo || creds.fromEmail,
    subject: params.subject,
    text: fullPlainText,
    html,
    messageId: `<${crypto.randomUUID()}@${fromDomain}>`,
    headers,
  });

  return {
    messageId: typeof info.messageId === "string" ? info.messageId : undefined,
  };
}
