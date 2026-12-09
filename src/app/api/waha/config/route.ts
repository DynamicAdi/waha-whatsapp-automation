import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getUserWahaCredentials,
  pingWaha,
  sanitizeBaseUrl,
  WahaApiError,
} from "@/lib/waha";

function maskSecret(val: string): string {
  if (!val) return "";
  if (val.length <= 8) return "••••••••";
  return `${val.slice(0, 4)}••••••••${val.slice(-4)}`;
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const creds = await getUserWahaCredentials(user.userId);
  const saved = await prisma.wahaConfig.findUnique({
    where: { userId: user.userId },
  });

  return NextResponse.json({
    config: {
      baseUrl: creds.baseUrl,
      hasApiKey: Boolean(creds.apiKey),
      apiKeyMasked: maskSecret(creds.apiKey),
      defaultCountryCode: creds.defaultCountryCode,
      source: creds.source,
      optOutKeywords:
        saved?.optOutKeywords ?? "STOP,UNSUBSCRIBE,NOT INTERESTED",
      optOutReplyMessage: saved?.optOutReplyMessage ?? "",
      hasWebhookSecret: Boolean(saved?.webhookSecret),
      webhookSecretMasked: maskSecret(saved?.webhookSecret ?? ""),
      alertEmail: saved?.alertEmail ?? "",
      hasTelegramToken: Boolean(saved?.telegramBotToken),
      telegramBotTokenMasked: maskSecret(saved?.telegramBotToken ?? ""),
      telegramChatId: saved?.telegramChatId ?? "",
      hasCloudApiToken: Boolean(saved?.cloudApiToken),
      cloudApiTokenMasked: maskSecret(saved?.cloudApiToken ?? ""),
      cloudApiPhoneNumberId: saved?.cloudApiPhoneNumberId ?? "",
      cloudApiVersion: saved?.cloudApiVersion ?? "v21.0",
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
    const baseUrl =
      typeof body.baseUrl === "string" ? sanitizeBaseUrl(body.baseUrl) : "";
    const apiKeyInput = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    const defaultCountryCode =
      typeof body.defaultCountryCode === "string"
        ? body.defaultCountryCode.replace(/\D/g, "")
        : "";
    const name =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim()
        : "Primary VPS WAHA";

    if (
      !baseUrl ||
      (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://"))
    ) {
      return NextResponse.json(
        { error: "Please provide a valid http:// or https:// WAHA Base URL." },
        { status: 400 }
      );
    }

    const existing = await prisma.wahaConfig.findUnique({
      where: { userId: user.userId },
    });

    const resolvedApiKey =
      apiKeyInput || existing?.apiKey || process.env.WAHA_API_KEY || "";

    const optOutKeywords =
      typeof body.optOutKeywords === "string" && body.optOutKeywords.trim()
        ? body.optOutKeywords.trim()
        : existing?.optOutKeywords ?? "STOP,UNSUBSCRIBE,NOT INTERESTED";

    const optOutReplyMessage =
      typeof body.optOutReplyMessage === "string"
        ? body.optOutReplyMessage.trim()
        : existing?.optOutReplyMessage ?? "";

    const webhookSecret =
      typeof body.webhookSecret === "string" && body.webhookSecret.trim()
        ? body.webhookSecret.trim()
        : existing?.webhookSecret ?? "";

    const alertEmail =
      typeof body.alertEmail === "string"
        ? body.alertEmail.trim()
        : existing?.alertEmail ?? "";

    const telegramBotToken =
      typeof body.telegramBotToken === "string" && body.telegramBotToken.trim()
        ? body.telegramBotToken.trim()
        : existing?.telegramBotToken ?? "";

    const telegramChatId =
      typeof body.telegramChatId === "string"
        ? body.telegramChatId.trim()
        : existing?.telegramChatId ?? "";

    const cloudApiToken =
      typeof body.cloudApiToken === "string" && body.cloudApiToken.trim()
        ? body.cloudApiToken.trim()
        : existing?.cloudApiToken ?? "";

    const cloudApiPhoneNumberId =
      typeof body.cloudApiPhoneNumberId === "string"
        ? body.cloudApiPhoneNumberId.trim()
        : existing?.cloudApiPhoneNumberId ?? "";

    const cloudApiVersion =
      typeof body.cloudApiVersion === "string" && body.cloudApiVersion.trim()
        ? body.cloudApiVersion.trim()
        : existing?.cloudApiVersion ?? "v21.0";

    const saved = await prisma.wahaConfig.upsert({
      where: { userId: user.userId },
      update: {
        name,
        baseUrl,
        apiKey: resolvedApiKey,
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
      },
      create: {
        userId: user.userId,
        name,
        baseUrl,
        apiKey: resolvedApiKey,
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
      },
    });

    await recordAuditLog({
      userId: user.userId,
      action: "SETTING_CHANGE",
      entityType: "WahaConfig",
      entityId: saved.id,
      details: { baseUrl, optOutKeywords },
    });

    return NextResponse.json({
      config: {
        baseUrl: saved.baseUrl,
        hasApiKey: Boolean(saved.apiKey),
        apiKeyMasked: maskSecret(saved.apiKey),
        defaultCountryCode: saved.defaultCountryCode,
        source: "database",
        optOutKeywords: saved.optOutKeywords,
        optOutReplyMessage: saved.optOutReplyMessage,
        hasWebhookSecret: Boolean(saved.webhookSecret),
        webhookSecretMasked: maskSecret(saved.webhookSecret),
        alertEmail: saved.alertEmail,
        hasTelegramToken: Boolean(saved.telegramBotToken),
        telegramBotTokenMasked: maskSecret(saved.telegramBotToken),
        telegramChatId: saved.telegramChatId,
        hasCloudApiToken: Boolean(saved.cloudApiToken),
        cloudApiTokenMasked: maskSecret(saved.cloudApiToken),
        cloudApiPhoneNumberId: saved.cloudApiPhoneNumberId,
        cloudApiVersion: saved.cloudApiVersion,
      },
    });
  } catch (err) {
    console.error("[PUT /api/waha/config]", err);
    return NextResponse.json(
      { error: "Failed to save WAHA configuration." },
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
    const saved = await getUserWahaCredentials(user.userId);
    const baseUrl =
      typeof body.baseUrl === "string" && body.baseUrl.trim()
        ? sanitizeBaseUrl(body.baseUrl)
        : saved.baseUrl;
    const apiKey =
      typeof body.apiKey === "string" && body.apiKey.trim()
        ? body.apiKey.trim()
        : saved.apiKey;

    const result = await pingWaha({ baseUrl, apiKey });
    return NextResponse.json(result);
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    const message =
      err instanceof Error ? err.message : "Failed to connect to WAHA.";
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
