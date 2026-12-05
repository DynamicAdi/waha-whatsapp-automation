import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getUserWahaCredentials,
  pingWaha,
  sanitizeBaseUrl,
  WahaApiError,
} from "@/lib/waha";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const creds = await getUserWahaCredentials(user.userId);
  return NextResponse.json({
    config: {
      baseUrl: creds.baseUrl,
      hasApiKey: Boolean(creds.apiKey),
      apiKeyMasked: creds.apiKey
        ? `${creds.apiKey.slice(0, 4)}••••••••${creds.apiKey.slice(-4)}`
        : "",
      defaultCountryCode: creds.defaultCountryCode,
      source: creds.source,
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

    if (!baseUrl || (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://"))) {
      return NextResponse.json(
        { error: "Please provide a valid http:// or https:// WAHA Base URL." },
        { status: 400 }
      );
    }

    const existing = await prisma.wahaConfig.findUnique({
      where: { userId: user.userId },
    });

    // Keep existing API key if user leaves apiKey blank while editing URL
    const resolvedApiKey =
      apiKeyInput ||
      existing?.apiKey ||
      process.env.WAHA_API_KEY ||
      "";

    const saved = await prisma.wahaConfig.upsert({
      where: { userId: user.userId },
      update: {
        name,
        baseUrl,
        apiKey: resolvedApiKey,
        defaultCountryCode,
      },
      create: {
        userId: user.userId,
        name,
        baseUrl,
        apiKey: resolvedApiKey,
        defaultCountryCode,
      },
    });

    return NextResponse.json({
      config: {
        baseUrl: saved.baseUrl,
        hasApiKey: Boolean(saved.apiKey),
        apiKeyMasked: saved.apiKey
          ? `${saved.apiKey.slice(0, 4)}••••••••${saved.apiKey.slice(-4)}`
          : "",
        defaultCountryCode: saved.defaultCountryCode,
        source: "database",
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
