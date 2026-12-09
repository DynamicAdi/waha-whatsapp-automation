import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  evaluatePreSendRisk,
  getSessionWarmupInfo,
  type SkipMode,
} from "@/lib/safety";
import { ensureSessionRecord, getSessionSentToday } from "@/lib/session-sync";
import { getSession, getUserWahaCredentials } from "@/lib/waha";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const sessionName =
      typeof body.wahaSession === "string" && body.wahaSession.trim()
        ? body.wahaSession.trim()
        : "default";
    const provider = body.provider === "CLOUD_API" ? "CLOUD_API" : "WAHA";
    const presetId = typeof body.presetName === "string" ? body.presetName : "balanced";
    const minDelaySec = Number(body.minDelaySec ?? 30) || 0;
    const verifyNumber = body.verifyNumber !== false;
    const blockLinksFirst = body.blockLinksFirst !== false;
    const allowLinksAfterReply = body.allowLinksAfterReply === true;
    const linkPreview = body.linkPreview === true;
    const skipMode = (typeof body.skipMode === "string" ? body.skipMode : "LAST_30_DAYS") as SkipMode;
    const messages = Array.isArray(body.messages)
      ? body.messages.filter((m: unknown): m is string => typeof m === "string" && m.trim().length > 0)
      : [];

    let phones: string[] = [];
    if (Array.isArray(body.phones)) {
      phones = body.phones
        .filter((p: unknown): p is string => typeof p === "string")
        .map((p: string) => p.replace(/\D/g, ""))
        .filter(Boolean);
    } else if (typeof body.contactListId === "string" && body.contactListId) {
      const contacts = await prisma.contact.findMany({
        where: { contactListId: body.contactListId, contactList: { userId: user.userId } },
        select: { phone: true },
      });
      phones = contacts.map((c) => c.phone).filter(Boolean);
    }

    const sessionRow = await ensureSessionRecord(user.userId, sessionName);
    let liveStatus = sessionRow.status;

    if (provider !== "CLOUD_API") {
      try {
        const creds = await getUserWahaCredentials(user.userId);
        const live = await getSession(creds, sessionName);
        liveStatus = sessionRow.status === "RESTRICTED" ? "RESTRICTED" : live.status;
      } catch {
        // fallback to DB status
      }
    }

    const warmup = getSessionWarmupInfo({
      connectedAt: sessionRow.connectedAt,
      dailyCap: sessionRow.dailyCap,
      warmupOverride: sessionRow.warmupOverride,
      status: liveStatus,
      restrictedUntil: sessionRow.restrictedUntil,
      recoveryUntil: sessionRow.recoveryUntil,
    });

    const sentToday = await getSessionSentToday(
      user.userId,
      sessionName,
      sessionRow.timezone
    );

    const uniquePhones = Array.from(new Set(phones));

    // Check DNC overlap
    const dncOverlapCount =
      uniquePhones.length > 0
        ? await prisma.doNotContact.count({
            where: {
              userId: user.userId,
              number: { in: uniquePhones },
            },
          })
        : 0;

    // Check previously messaged overlap for this session
    let previouslyMessagedCount = 0;
    if (
      uniquePhones.length > 0 &&
      skipMode !== "OFF" &&
      skipMode !== "THIS_CAMPAIGN"
    ) {
      let cutoff: Date | undefined;
      if (skipMode === "LAST_7_DAYS") {
        cutoff = new Date(Date.now() - 7 * 24 * 3600 * 1000);
      } else if (skipMode === "LAST_30_DAYS") {
        cutoff = new Date(Date.now() - 30 * 24 * 3600 * 1000);
      }
      const prevRows = await prisma.messageLog.findMany({
        where: {
          userId: user.userId,
          sessionName,
          contactNumber: { in: uniquePhones },
          status: { in: ["SENT", "DELIVERED", "READ"] },
          ...(cutoff ? { sentAt: { gte: cutoff } } : {}),
        },
        distinct: ["contactNumber"],
        select: { contactNumber: true },
      });
      previouslyMessagedCount = prevRows.length;
    }

    const report = evaluatePreSendRisk({
      sessionName,
      sessionStatus: liveStatus,
      warmup,
      sentToday,
      recipientCount: uniquePhones.length,
      previouslyMessagedCount,
      dncOverlapCount,
      verifyNumber,
      blockLinksFirst,
      allowLinksAfterReply,
      linkPreview,
      presetId,
      minDelaySec,
      messages,
      provider,
    });

    return NextResponse.json({
      report,
      warmup,
      sentToday,
      dncOverlapCount,
      previouslyMessagedCount,
    });
  } catch (err) {
    console.error("[POST /api/campaigns/risk-check]", err);
    return NextResponse.json(
      { error: "Failed to run pre-send risk check." },
      { status: 500 }
    );
  }
}
