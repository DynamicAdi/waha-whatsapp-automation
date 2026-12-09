import { prisma } from "@/lib/db";
import { createNotificationAlert, recordAuditLog } from "@/lib/audit";
import {
  DEFAULT_DAILY_CAP,
  getSessionWarmupInfo,
  getStartOfLocalDay,
  type WarmupInfo,
} from "@/lib/safety";
import type { WahaSessionInfo } from "@/lib/waha";

export interface EnrichedSession {
  id: string;
  sessionName: string;
  phoneNumber: string | null;
  provider: string;
  connectedAt: string | null;
  dailyCap: number;
  warmupOverride: boolean;
  status: string;
  wahaStatus: string;
  restrictedUntil: string | null;
  recoveryUntil: string | null;
  sendWindowStart: string;
  sendWindowEnd: string;
  timezone: string;
  skipSundays: boolean;
  holidayDates: string[];
  warmup: WarmupInfo;
  sentToday: number;
  sentThisWeek: number;
  failedThisWeek: number;
  repliedThisWeek: number;
  failureRatePct: number;
  replyRatePct: number;
  me?: { id?: string; pushName?: string } | null;
  engine?: { engine?: string };
}

export async function ensureSessionRecord(
  userId: string,
  sessionName: string,
  defaults?: { timezone?: string; status?: string; phoneNumber?: string | null }
) {
  const existing = await prisma.wahaSession.findUnique({
    where: { userId_sessionName: { userId, sessionName } },
  });
  if (existing) {
    return existing;
  }

  const now = new Date();
  const isWorking = defaults?.status === "WORKING";
  return prisma.wahaSession.create({
    data: {
      userId,
      sessionName,
      phoneNumber: defaults?.phoneNumber ?? null,
      status: defaults?.status ?? "UNKNOWN",
      connectedAt: isWorking ? now : null,
      dailyCap: DEFAULT_DAILY_CAP,
      sendWindowStart: "10:00",
      sendWindowEnd: "19:00",
      timezone: defaults?.timezone || "Asia/Kolkata",
      lastCheckedAt: now,
    },
  });
}

export async function syncSessionsWithDatabase(
  userId: string,
  liveSessions: WahaSessionInfo[],
  preferredTimezone?: string
): Promise<EnrichedSession[]> {
  const now = new Date();
  const existingRows = await prisma.wahaSession.findMany({
    where: { userId },
  });
  const byName = new Map(existingRows.map((r) => [r.sessionName, r]));

  for (const live of liveSessions) {
    const prev = byName.get(live.name);
    const phoneNum = live.me?.id
      ? live.me.id.replace(/@.+$/, "")
      : prev?.phoneNumber ?? null;

    if (!prev) {
      const created = await prisma.wahaSession.create({
        data: {
          userId,
          sessionName: live.name,
          phoneNumber: phoneNum,
          status: live.status,
          connectedAt: live.status === "WORKING" ? now : null,
          dailyCap: DEFAULT_DAILY_CAP,
          sendWindowStart: "10:00",
          sendWindowEnd: "19:00",
          timezone: preferredTimezone || "Asia/Kolkata",
          lastCheckedAt: now,
        },
      });
      byName.set(live.name, created);
      continue;
    }

    // Check if restriction period expired -> enter 7-day reduced recovery
    let nextStatus = live.status;
    let nextRestrictedUntil = prev.restrictedUntil;
    let nextRecoveryUntil = prev.recoveryUntil;

    if (prev.status === "RESTRICTED") {
      if (!prev.restrictedUntil || prev.restrictedUntil.getTime() > now.getTime()) {
        nextStatus = "RESTRICTED";
      } else {
        // Restriction ended -> start 7-day recovery schedule
        nextRestrictedUntil = null;
        nextRecoveryUntil = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
      }
    }

    // Detect transition away from WORKING -> log & alert
    if (
      prev.status === "WORKING" &&
      nextStatus !== "WORKING" &&
      nextStatus !== "RESTRICTED"
    ) {
      await recordAuditLog({
        userId,
        action: "SESSION_CHANGE",
        entityType: "WahaSession",
        entityId: prev.id,
        sessionName: prev.sessionName,
        details: { from: prev.status, to: nextStatus },
      });
      await createNotificationAlert({
        userId,
        type: "SESSION_DOWN",
        title: `Session "${prev.sessionName}" changed to ${nextStatus}`,
        message:
          nextStatus === "SCAN_QR_CODE"
            ? `Session "${prev.sessionName}" needs QR re-scan.`
            : `Session "${prev.sessionName}" is ${nextStatus} instead of WORKING.`,
        sessionName: prev.sessionName,
        dispatchExternal: true,
      });
    } else if (prev.status !== "WORKING" && nextStatus === "WORKING") {
      await recordAuditLog({
        userId,
        action: "SESSION_CHANGE",
        entityType: "WahaSession",
        entityId: prev.id,
        sessionName: prev.sessionName,
        details: { from: prev.status, to: "WORKING" },
      });
    }

    const updated = await prisma.wahaSession.update({
      where: { id: prev.id },
      data: {
        status: nextStatus,
        phoneNumber: phoneNum,
        connectedAt:
          prev.connectedAt ?? (nextStatus === "WORKING" ? now : null),
        restrictedUntil: nextRestrictedUntil,
        recoveryUntil: nextRecoveryUntil,
        lastCheckedAt: now,
      },
    });
    byName.set(live.name, updated);
  }

  // Enrich with today/week stats
  const liveMap = new Map(liveSessions.map((s) => [s.name, s]));
  const weekAgo = new Date(now.getTime() - 7 * 24 * 3600 * 1000);

  const enriched: EnrichedSession[] = [];
  for (const row of byName.values()) {
    const live = liveMap.get(row.sessionName);
    const startOfToday = getStartOfLocalDay(row.timezone, now);

    const [sentToday, weekLogs] = await Promise.all([
      prisma.messageLog.count({
        where: {
          userId,
          sessionName: row.sessionName,
          status: { in: ["SENT", "DELIVERED", "READ"] },
          sentAt: { gte: startOfToday },
        },
      }),
      prisma.messageLog.findMany({
        where: {
          userId,
          sessionName: row.sessionName,
          sentAt: { gte: weekAgo },
        },
        select: { status: true, repliedAt: true },
      }),
    ]);

    const sentThisWeek = weekLogs.filter(
      (l) => l.status === "SENT" || l.status === "DELIVERED" || l.status === "READ"
    ).length;
    const failedThisWeek = weekLogs.filter((l) => l.status === "FAILED").length;
    const repliedThisWeek = weekLogs.filter((l) => Boolean(l.repliedAt)).length;
    const totalAttemptsWeek = sentThisWeek + failedThisWeek;
    const failureRatePct =
      totalAttemptsWeek > 0
        ? Math.round((failedThisWeek / totalAttemptsWeek) * 100)
        : 0;
    const replyRatePct =
      sentThisWeek > 0 ? Math.round((repliedThisWeek / sentThisWeek) * 100) : 0;

    const warmup = getSessionWarmupInfo({
      connectedAt: row.connectedAt,
      dailyCap: row.dailyCap,
      warmupOverride: row.warmupOverride,
      status: row.status,
      restrictedUntil: row.restrictedUntil,
      recoveryUntil: row.recoveryUntil,
      now,
    });

    enriched.push({
      id: row.id,
      sessionName: row.sessionName,
      phoneNumber: row.phoneNumber,
      provider: row.provider,
      connectedAt: row.connectedAt ? row.connectedAt.toISOString() : null,
      dailyCap: row.dailyCap,
      warmupOverride: row.warmupOverride,
      status: row.status,
      wahaStatus: live?.status ?? row.status,
      restrictedUntil: row.restrictedUntil
        ? row.restrictedUntil.toISOString()
        : null,
      recoveryUntil: row.recoveryUntil ? row.recoveryUntil.toISOString() : null,
      sendWindowStart: row.sendWindowStart,
      sendWindowEnd: row.sendWindowEnd,
      timezone: row.timezone,
      skipSundays: row.skipSundays,
      holidayDates: Array.isArray(row.holidayDates)
        ? row.holidayDates.filter((d): d is string => typeof d === "string")
        : [],
      warmup,
      sentToday,
      sentThisWeek,
      failedThisWeek,
      repliedThisWeek,
      failureRatePct,
      replyRatePct,
      me: live?.me ?? null,
      engine: live?.engine,
    });
  }

  // Sort live sessions first, then alphabetically
  enriched.sort((a, b) => {
    const aLive = liveMap.has(a.sessionName) ? 0 : 1;
    const bLive = liveMap.has(b.sessionName) ? 0 : 1;
    if (aLive !== bLive) return aLive - bLive;
    return a.sessionName.localeCompare(b.sessionName);
  });

  return enriched;
}

export async function getSessionSentToday(
  userId: string,
  sessionName: string,
  timezone: string
): Promise<number> {
  const startOfToday = getStartOfLocalDay(timezone, new Date());
  return prisma.messageLog.count({
    where: {
      userId,
      sessionName,
      status: { in: ["SENT", "DELIVERED", "READ"] },
      sentAt: { gte: startOfToday },
    },
  });
}
