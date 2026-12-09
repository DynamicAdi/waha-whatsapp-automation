import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { ensureSessionRecord } from "@/lib/session-sync";
import {
  deleteSession,
  getSession,
  getUserWahaCredentials,
  logoutSession,
  requestPairingCode,
  restartSession,
  startSession,
  stopSession,
  WahaApiError,
} from "@/lib/waha";

export async function GET(
  _request: Request,
  context: { params: Promise<{ session: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { session } = await context.params;
  try {
    const creds = await getUserWahaCredentials(user.userId);
    const info = await getSession(creds, session);
    return NextResponse.json({ session: info });
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load session." },
      { status }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ session: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { session } = await context.params;

  try {
    const body = await request.json();
    const row = await ensureSessionRecord(user.userId, session);

    const data: Prisma.WahaSessionUpdateInput = {};

    if (body.dailyCap !== undefined) {
      data.dailyCap = Math.max(0, Math.min(5000, Number(body.dailyCap) || 0));
    }
    if (body.warmupOverride !== undefined) {
      data.warmupOverride = Boolean(body.warmupOverride);
    }
    if (body.connectedAt !== undefined && body.connectedAt) {
      const parsed = new Date(body.connectedAt);
      if (!Number.isNaN(parsed.getTime())) {
        data.connectedAt = parsed;
      }
    }
    if (typeof body.sendWindowStart === "string" && /^\d{1,2}:\d{2}$/.test(body.sendWindowStart)) {
      data.sendWindowStart = body.sendWindowStart;
    }
    if (typeof body.sendWindowEnd === "string" && /^\d{1,2}:\d{2}$/.test(body.sendWindowEnd)) {
      data.sendWindowEnd = body.sendWindowEnd;
    }
    if (typeof body.timezone === "string" && body.timezone.trim()) {
      data.timezone = body.timezone.trim();
    }
    if (body.skipSundays !== undefined) {
      data.skipSundays = Boolean(body.skipSundays);
    }
    if (Array.isArray(body.holidayDates)) {
      data.holidayDates = body.holidayDates.filter(
        (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)
      ) as Prisma.InputJsonValue;
    }
    if (body.provider === "WAHA" || body.provider === "CLOUD_API") {
      data.provider = body.provider;
    }

    // Restriction recovery mode
    if (body.markRestricted === true) {
      const endDate = body.restrictedUntil
        ? new Date(body.restrictedUntil)
        : new Date(Date.now() + 7 * 24 * 3600 * 1000);
      data.status = "RESTRICTED";
      data.restrictedUntil = endDate;
      data.recoveryUntil = null;
      // Pause any active campaigns using this session
      await prisma.campaign.updateMany({
        where: {
          userId: user.userId,
          wahaSession: session,
          status: "RUNNING",
        },
        data: {
          status: "PAUSED",
          pauseType: "RESTRICTED",
          pauseReason: `Session "${session}" marked Restricted until ${endDate.toLocaleDateString()}.`,
          autoResumeAt: null,
        },
      });
    } else if (body.clearRestriction === true) {
      data.status = "WORKING";
      data.restrictedUntil = null;
      // Start 7-day reduced recovery schedule
      data.recoveryUntil = new Date(Date.now() + 7 * 24 * 3600 * 1000);
    }

    const updated = await prisma.wahaSession.update({
      where: { id: row.id },
      data,
    });

    await recordAuditLog({
      userId: user.userId,
      action: "SETTING_CHANGE",
      entityType: "WahaSession",
      entityId: updated.id,
      sessionName: session,
      details: body as Record<string, unknown>,
    });

    return NextResponse.json({ session: updated });
  } catch (err) {
    console.error("[PATCH /api/waha/sessions/[session]]", err);
    return NextResponse.json(
      { error: "Failed to update session settings." },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ session: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { session } = await context.params;

  try {
    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";
    const creds = await getUserWahaCredentials(user.userId);

    switch (action) {
      case "start": {
        const result = await startSession(creds, session);
        return NextResponse.json({ session: result });
      }
      case "stop": {
        const result = await stopSession(creds, session);
        return NextResponse.json({ session: result });
      }
      case "restart": {
        const result = await restartSession(creds, session);
        return NextResponse.json({ session: result });
      }
      case "logout": {
        const result = await logoutSession(creds, session);
        return NextResponse.json({ ok: true, result });
      }
      case "request-code": {
        const phoneNumber =
          typeof body.phoneNumber === "string"
            ? body.phoneNumber.replace(/\D/g, "")
            : "";
        if (!phoneNumber) {
          return NextResponse.json(
            { error: "Phone number is required for pairing code." },
            { status: 400 }
          );
        }
        const result = await requestPairingCode(creds, session, phoneNumber);
        return NextResponse.json(result);
      }
      default:
        return NextResponse.json(
          { error: `Unknown session action: ${action}` },
          { status: 400 }
        );
    }
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Session action failed.",
      },
      { status }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ session: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { session } = await context.params;
  try {
    const creds = await getUserWahaCredentials(user.userId);
    await deleteSession(creds, session);
    await prisma.wahaSession
      .deleteMany({ where: { userId: user.userId, sessionName: session } })
      .catch(() => null);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to delete session.",
      },
      { status }
    );
  }
}
