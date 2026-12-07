import { prisma } from "@/lib/db";

export interface WahaCredentials {
  baseUrl: string;
  apiKey: string;
  defaultCountryCode: string;
  source: "database" | "env";
}

export interface WahaSessionInfo {
  name: string;
  status: "STOPPED" | "STARTING" | "SCAN_QR_CODE" | "WORKING" | "FAILED" | string;
  config?: Record<string, unknown>;
  me?: {
    id?: string;
    pushName?: string;
  } | null;
  engine?: {
    engine?: string;
  };
}

export class WahaApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = "WahaApiError";
    this.status = status;
    this.details = details;
  }
}

export function sanitizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

export async function getUserWahaCredentials(
  userId: string
): Promise<WahaCredentials> {
  const saved = await prisma.wahaConfig.findUnique({
    where: { userId },
  });

  if (saved && saved.baseUrl.trim()) {
    return {
      baseUrl: sanitizeBaseUrl(saved.baseUrl),
      apiKey: saved.apiKey,
      defaultCountryCode: saved.defaultCountryCode || "",
      source: "database",
    };
  }

  return {
    baseUrl: sanitizeBaseUrl(
      process.env.WAHA_API_URL || "http://localhost:3001"
    ),
    apiKey: process.env.WAHA_API_KEY || "",
    defaultCountryCode: "",
    source: "env",
  };
}

async function wahaFetch<T>(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  path: string,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<T> {
  if (!creds.baseUrl) {
    throw new WahaApiError("WAHA Base URL is not configured.", 400);
  }

  const url = `${sanitizeBaseUrl(creds.baseUrl)}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = new Headers(init.headers);
  if (creds.apiKey) {
    headers.set("X-Api-Key", creds.apiKey);
  }
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  try {
    const res = await fetch(url, {
      ...init,
      headers,
      signal: controller.signal,
      cache: "no-store",
    });

    const contentType = res.headers.get("content-type") || "";
    let body: unknown = null;
    if (contentType.includes("application/json")) {
      body = await res.json().catch(() => null);
    } else {
      const text = await res.text().catch(() => "");
      body = text ? { message: text } : null;
    }

    if (!res.ok) {
      let errMsg = `WAHA returned HTTP ${res.status}`;
      if (body && typeof body === "object") {
        const record = body as Record<string, unknown>;
        const rawMsg = record.message ?? record.error;
        if (typeof rawMsg === "string" && rawMsg.trim()) {
          errMsg = rawMsg;
        }
      }
      throw new WahaApiError(errMsg, res.status, body);
    }

    return body as T;
  } catch (err) {
    if (err instanceof WahaApiError) {
      throw err;
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new WahaApiError(
        `Connection to WAHA timed out (${timeoutMs / 1000}s) at ${creds.baseUrl}`,
        504
      );
    }
    throw new WahaApiError(
      err instanceof Error
        ? `Unable to reach WAHA at ${creds.baseUrl}: ${err.message}`
        : `Unable to reach WAHA at ${creds.baseUrl}`,
      502
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function pingWaha(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">
): Promise<{ ok: boolean; sessionCount: number; sessions: WahaSessionInfo[] }> {
  const sessions = await wahaFetch<WahaSessionInfo[]>(
    creds,
    "/api/sessions?all=true"
  );
  return {
    ok: true,
    sessionCount: Array.isArray(sessions) ? sessions.length : 0,
    sessions: Array.isArray(sessions) ? sessions : [],
  };
}

export async function listSessions(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">
): Promise<WahaSessionInfo[]> {
  const data = await wahaFetch<WahaSessionInfo[]>(
    creds,
    "/api/sessions?all=true"
  );
  return Array.isArray(data) ? data : [];
}

export async function getSession(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string
): Promise<WahaSessionInfo> {
  return wahaFetch<WahaSessionInfo>(
    creds,
    `/api/sessions/${encodeURIComponent(session)}`
  );
}

export async function createSession(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  name: string,
  start = true
): Promise<WahaSessionInfo> {
  return wahaFetch<WahaSessionInfo>(creds, "/api/sessions", {
    method: "POST",
    body: JSON.stringify({
      name,
      start,
    }),
  });
}

export async function startSession(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string
): Promise<WahaSessionInfo> {
  return wahaFetch<WahaSessionInfo>(
    creds,
    `/api/sessions/${encodeURIComponent(session)}/start`,
    { method: "POST" }
  );
}

export async function stopSession(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string
): Promise<WahaSessionInfo> {
  return wahaFetch<WahaSessionInfo>(
    creds,
    `/api/sessions/${encodeURIComponent(session)}/stop`,
    { method: "POST" }
  );
}

export async function restartSession(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string
): Promise<WahaSessionInfo> {
  return wahaFetch<WahaSessionInfo>(
    creds,
    `/api/sessions/${encodeURIComponent(session)}/restart`,
    { method: "POST" }
  );
}

export async function logoutSession(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string
): Promise<unknown> {
  return wahaFetch<unknown>(
    creds,
    `/api/sessions/${encodeURIComponent(session)}/logout`,
    { method: "POST" }
  );
}

export async function deleteSession(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string
): Promise<unknown> {
  return wahaFetch<unknown>(
    creds,
    `/api/sessions/${encodeURIComponent(session)}`,
    { method: "DELETE" }
  );
}

export async function getQrCode(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string
): Promise<{ mimetype: string; data: string; dataUrl: string }> {
  const res = await wahaFetch<{ mimetype?: string; data?: string }>(
    creds,
    `/api/${encodeURIComponent(session)}/auth/qr`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
    }
  );
  const mimetype = res.mimetype || "image/png";
  const data = res.data || "";
  return {
    mimetype,
    data,
    dataUrl: data ? `data:${mimetype};base64,${data}` : "",
  };
}

export async function requestPairingCode(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string,
  phoneNumber: string
): Promise<{ code?: string }> {
  return wahaFetch<{ code?: string }>(
    creds,
    `/api/${encodeURIComponent(session)}/auth/request-code`,
    {
      method: "POST",
      body: JSON.stringify({ phoneNumber }),
    }
  );
}

export async function checkNumberExists(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string,
  phone: string
): Promise<{ numberExists: boolean; chatId?: string }> {
  const cleanPhone = phone.replace(/\D/g, "");
  return wahaFetch<{ numberExists: boolean; chatId?: string }>(
    creds,
    `/api/contacts/check-exists?phone=${encodeURIComponent(
      cleanPhone
    )}&session=${encodeURIComponent(session)}`
  );
}

export async function startTyping(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string,
  chatId: string
): Promise<void> {
  await wahaFetch<unknown>(creds, "/api/startTyping", {
    method: "POST",
    body: JSON.stringify({ session, chatId }),
  });
}

export async function stopTyping(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string,
  chatId: string
): Promise<void> {
  await wahaFetch<unknown>(creds, "/api/stopTyping", {
    method: "POST",
    body: JSON.stringify({ session, chatId }),
  });
}

export async function sendText(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string,
  chatId: string,
  text: string,
  linkPreview = true
): Promise<{ id?: string; [key: string]: unknown }> {
  return wahaFetch<{ id?: string; [key: string]: unknown }>(
    creds,
    "/api/sendText",
    {
      method: "POST",
      body: JSON.stringify({ session, chatId, text, linkPreview }),
    }
  );
}

export interface WahaAttachmentInput {
  url?: string | null;
  data?: string | null;
  mimetype?: string | null;
  filename?: string | null;
}

export function stripDataUrlPrefix(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(",");
  if (trimmed.startsWith("data:") && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).trim();
  }
  return trimmed;
}

function guessMimeAndFilename(
  urlOrName: string,
  type: "IMAGE" | "FILE",
  customMime?: string | null,
  customFilename?: string | null
): { mimetype: string; filename: string } {
  const cleanSource = urlOrName.split("?")[0] || "";
  const urlBase = cleanSource.split("/").pop() || "";
  const nameToInspect = customFilename?.trim() || urlBase;
  const ext = (nameToInspect.split(".").pop() || "").toLowerCase();

  if (type === "IMAGE") {
    const mime =
      customMime?.trim() ||
      (ext === "png"
        ? "image/png"
        : ext === "webp"
          ? "image/webp"
          : ext === "gif"
            ? "image/gif"
            : "image/jpeg");
    return {
      mimetype: mime,
      filename: nameToInspect || `image.${ext || "jpg"}`,
    };
  }

  const mime =
    customMime?.trim() ||
    (ext === "pdf"
      ? "application/pdf"
      : ext === "doc"
        ? "application/msword"
        : ext === "docx"
          ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          : ext === "xls"
            ? "application/vnd.ms-excel"
            : ext === "xlsx"
              ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              : ext === "csv"
                ? "text/csv"
                : ext === "txt"
                  ? "text/plain"
                  : ext === "zip"
                    ? "application/zip"
                    : "application/octet-stream");
  return {
    mimetype: mime,
    filename: nameToInspect || `attachment.${ext || "pdf"}`,
  };
}

function buildWahaFilePayload(
  attachment: WahaAttachmentInput,
  type: "IMAGE" | "FILE"
): { mimetype: string; filename: string; url?: string; data?: string } {
  const meta = guessMimeAndFilename(
    attachment.url || attachment.filename || "",
    type,
    attachment.mimetype,
    attachment.filename
  );

  if (attachment.data && attachment.data.trim()) {
    return {
      mimetype: meta.mimetype,
      filename: meta.filename,
      data: stripDataUrlPrefix(attachment.data),
    };
  }

  if (attachment.url && attachment.url.trim()) {
    return {
      mimetype: meta.mimetype,
      filename: meta.filename,
      url: attachment.url.trim(),
    };
  }

  throw new WahaApiError("Attachment requires either a file upload or URL.", 400);
}

export async function sendImage(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string,
  chatId: string,
  attachment: WahaAttachmentInput,
  caption?: string
): Promise<{ id?: string; [key: string]: unknown }> {
  const file = buildWahaFilePayload(attachment, "IMAGE");
  return wahaFetch<{ id?: string; [key: string]: unknown }>(
    creds,
    "/api/sendImage",
    {
      method: "POST",
      body: JSON.stringify({
        session,
        chatId,
        file,
        caption: caption || "",
      }),
    },
    30000
  );
}

export async function sendFile(
  creds: Pick<WahaCredentials, "baseUrl" | "apiKey">,
  session: string,
  chatId: string,
  attachment: WahaAttachmentInput,
  caption?: string
): Promise<{ id?: string; [key: string]: unknown }> {
  const file = buildWahaFilePayload(attachment, "FILE");
  return wahaFetch<{ id?: string; [key: string]: unknown }>(
    creds,
    "/api/sendFile",
    {
      method: "POST",
      body: JSON.stringify({
        session,
        chatId,
        file,
        caption: caption || "",
      }),
    },
    30000
  );
}
