import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { reconcileOrphanedCampaigns } from "@/lib/campaign-runner";
import { syncSessionsWithDatabase } from "@/lib/session-sync";
import { getUserWahaCredentials, listSessions } from "@/lib/waha";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await reconcileOrphanedCampaigns(user.userId);
  const url = new URL(request.url);
  const tz = url.searchParams.get("tz") || undefined;

  let liveSessions: Awaited<ReturnType<typeof listSessions>> = [];
  try {
    const creds = await getUserWahaCredentials(user.userId);
    liveSessions = await listSessions(creds);
  } catch {
    // Offline WAHA still allows inspecting DB health metrics
  }

  const [sessions, campaigns, replies, dncList, alerts, auditLogs] =
    await Promise.all([
      syncSessionsWithDatabase(user.userId, liveSessions, tz),
      prisma.campaign.findMany({
        where: { userId: user.userId },
        orderBy: { createdAt: "desc" },
        take: 30,
        omit: { mediaData: true },
      }),
      prisma.campaignRecipient.findMany({
        where: {
          campaign: { userId: user.userId },
          repliedAt: { not: null },
        },
        orderBy: { repliedAt: "desc" },
        take: 50,
        select: {
          id: true,
          phone: true,
          name: true,
          repliedAt: true,
          replyText: true,
          assignedSession: true,
          campaign: {
            select: { id: true, name: true, wahaSession: true },
          },
        },
      }),
      prisma.doNotContact.findMany({
        where: { userId: user.userId },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.notificationAlert.findMany({
        where: { userId: user.userId },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.auditLog.findMany({
        where: { userId: user.userId },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

  const campaignHealth = campaigns.map((c) => {
    const attempts = c.sentCount + c.failedCount;
    const failureRatePct =
      attempts > 0 ? Math.round((c.failedCount / attempts) * 100) : 0;
    const replyRatePct =
      c.sentCount > 0 ? Math.round((c.repliedCount / c.sentCount) * 100) : 0;

    const riskReasons: string[] = [];
    if (failureRatePct >= 15 && c.failedCount >= 3) {
      riskReasons.push(`High failure rate (${failureRatePct}%)`);
    }
    if (c.sentCount >= 20 && replyRatePct < 2) {
      riskReasons.push(`Very low reply rate (${replyRatePct}%)`);
    }
    if (c.pauseType === "FAILURE_STOP") {
      riskReasons.push("Auto-stopped on trouble");
    }

    return {
      ...c,
      failureRatePct,
      replyRatePct,
      atRisk: riskReasons.length > 0,
      riskReasons,
    };
  });

  return NextResponse.json({
    sessions,
    campaigns: campaignHealth,
    replies,
    dncList,
    alerts,
    auditLogs,
  });
}
