import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { normalizeEmail } from "@/lib/email";
import {
  createSmtpTransporter,
  getUserSmtpConfig,
  sendDeliverableEmail,
  type SmtpCredentials,
} from "@/lib/mailer";

function maskSecret(secret: string): string {
  if (!secret) return "";
  if (secret.length <= 6) return "••••••";
  return `${secret.slice(0, 2)}••••••${secret.slice(-2)}`;
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const creds = await getUserSmtpConfig(user.userId);
  return NextResponse.json({
    config: {
      host: creds.host,
      port: creds.port,
      secure: creds.secure,
      username: creds.username,
      hasPassword: Boolean(creds.password),
      passwordMasked: maskSecret(creds.password),
      fromName: creds.fromName,
      fromEmail: creds.fromEmail,
      replyTo: creds.replyTo,
      unsubscribeEmail: creds.unsubscribeEmail,
      unsubscribeUrl: creds.unsubscribeUrl,
      dkimDomain: creds.dkimDomain,
      dkimSelector: creds.dkimSelector,
      hasDkimKey: Boolean(creds.dkimPrivateKey),
      configured: creds.configured,
    },
  });
}

export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const host = typeof body.host === "string" ? body.host.trim() : "";
    const port = Math.max(1, Math.min(65535, Number(body.port ?? 587) || 587));
    const secure = body.secure === true;
    const username =
      typeof body.username === "string" ? body.username.trim() : "";
    const passwordInput =
      typeof body.password === "string" ? body.password : "";
    const fromName =
      typeof body.fromName === "string" ? body.fromName.trim() : "";
    const fromEmail =
      typeof body.fromEmail === "string"
        ? normalizeEmail(body.fromEmail) || ""
        : "";
    const replyTo =
      typeof body.replyTo === "string" && body.replyTo.trim()
        ? normalizeEmail(body.replyTo) || ""
        : "";
    const unsubscribeEmail =
      typeof body.unsubscribeEmail === "string" && body.unsubscribeEmail.trim()
        ? normalizeEmail(body.unsubscribeEmail) || ""
        : "";
    const unsubscribeUrl =
      typeof body.unsubscribeUrl === "string" ? body.unsubscribeUrl.trim() : "";
    const dkimDomain =
      typeof body.dkimDomain === "string" ? body.dkimDomain.trim() : "";
    const dkimSelector =
      typeof body.dkimSelector === "string" ? body.dkimSelector.trim() : "";
    const dkimKeyInput =
      typeof body.dkimPrivateKey === "string" ? body.dkimPrivateKey.trim() : "";

    if (!host || !fromEmail) {
      return NextResponse.json(
        { error: "SMTP Host and a valid From Email are required." },
        { status: 400 }
      );
    }

    const existing = await prisma.smtpConfig.findUnique({
      where: { userId: user.userId },
    });

    const resolvedPassword = passwordInput || existing?.password || "";
    const resolvedDkimKey = dkimKeyInput || existing?.dkimPrivateKey || "";

    const saved = await prisma.smtpConfig.upsert({
      where: { userId: user.userId },
      update: {
        host,
        port,
        secure,
        username,
        password: resolvedPassword,
        fromName,
        fromEmail,
        replyTo,
        unsubscribeEmail,
        unsubscribeUrl,
        dkimDomain,
        dkimSelector,
        dkimPrivateKey: resolvedDkimKey,
      },
      create: {
        userId: user.userId,
        host,
        port,
        secure,
        username,
        password: resolvedPassword,
        fromName,
        fromEmail,
        replyTo,
        unsubscribeEmail,
        unsubscribeUrl,
        dkimDomain,
        dkimSelector,
        dkimPrivateKey: resolvedDkimKey,
      },
    });

    return NextResponse.json({
      config: {
        host: saved.host,
        port: saved.port,
        secure: saved.secure,
        username: saved.username,
        hasPassword: Boolean(saved.password),
        passwordMasked: maskSecret(saved.password),
        fromName: saved.fromName,
        fromEmail: saved.fromEmail,
        replyTo: saved.replyTo,
        unsubscribeEmail: saved.unsubscribeEmail,
        unsubscribeUrl: saved.unsubscribeUrl,
        dkimDomain: saved.dkimDomain,
        dkimSelector: saved.dkimSelector,
        hasDkimKey: Boolean(saved.dkimPrivateKey),
        configured: true,
      },
    });
  } catch (err) {
    console.error("[PUT /api/smtp/config]", err);
    return NextResponse.json(
      { error: "Failed to save SMTP configuration." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const saved = await getUserSmtpConfig(user.userId);

    const creds: SmtpCredentials = {
      host:
        typeof body.host === "string" && body.host.trim()
          ? body.host.trim()
          : saved.host,
      port:
        body.port !== undefined
          ? Math.max(1, Math.min(65535, Number(body.port) || 587))
          : saved.port,
      secure: typeof body.secure === "boolean" ? body.secure : saved.secure,
      username:
        typeof body.username === "string" && body.username.trim()
          ? body.username.trim()
          : saved.username,
      password:
        typeof body.password === "string" && body.password
          ? body.password
          : saved.password,
      fromName:
        typeof body.fromName === "string" && body.fromName.trim()
          ? body.fromName.trim()
          : saved.fromName,
      fromEmail:
        typeof body.fromEmail === "string" && body.fromEmail.trim()
          ? normalizeEmail(body.fromEmail) || saved.fromEmail
          : saved.fromEmail,
      replyTo:
        typeof body.replyTo === "string" ? body.replyTo.trim() : saved.replyTo,
      unsubscribeEmail:
        typeof body.unsubscribeEmail === "string"
          ? body.unsubscribeEmail.trim()
          : saved.unsubscribeEmail,
      unsubscribeUrl:
        typeof body.unsubscribeUrl === "string"
          ? body.unsubscribeUrl.trim()
          : saved.unsubscribeUrl,
      dkimDomain:
        typeof body.dkimDomain === "string"
          ? body.dkimDomain.trim()
          : saved.dkimDomain,
      dkimSelector:
        typeof body.dkimSelector === "string"
          ? body.dkimSelector.trim()
          : saved.dkimSelector,
      dkimPrivateKey:
        typeof body.dkimPrivateKey === "string" && body.dkimPrivateKey.trim()
          ? body.dkimPrivateKey.trim()
          : saved.dkimPrivateKey,
      configured: true,
    };

    const transporter = createSmtpTransporter(creds, false);
    await transporter.verify();

    const testRecipient =
      typeof body.testRecipient === "string"
        ? normalizeEmail(body.testRecipient)
        : null;

    if (testRecipient) {
      const sent = await sendDeliverableEmail(transporter, creds, {
        toEmail: testRecipient,
        subject: "SMTP Deliverability Test — WAHA Pulse",
        bodyText:
          "Hello,\n\nYour SMTP relay is authenticated and sending properly via Nodemailer with TLS, aligned From/Reply-To headers, and List-Unsubscribe support.\n\nBest regards,\nWAHA Pulse",
        contentType: "MIXED",
        includeUnsubscribe: true,
      });
      return NextResponse.json({
        ok: true,
        message: `SMTP verified and test email sent to ${testRecipient} (${sent.messageId || "queued"}).`,
      });
    }

    return NextResponse.json({
      ok: true,
      message: `SMTP connection verified (${creds.host}:${creds.port}).`,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "SMTP verification failed. Check host, port, TLS, and credentials.",
      },
      { status: 400 }
    );
  }
}

export async function DELETE() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await prisma.smtpConfig.deleteMany({
    where: { userId: user.userId },
  });

  return NextResponse.json({ ok: true });
}
