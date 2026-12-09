import { prisma } from "@/lib/db";
import { createNotificationAlert, recordAuditLog } from "@/lib/audit";
import { interpolateMessage, toChatId } from "@/lib/phone";
import {
  CloudApiProvider,
  WahaProvider,
  type MessagingProvider,
} from "@/lib/providers";
import {
  computeTypingDurationMs,
  containsUrl,
  getNextSendWindowStart,
  getSessionWarmupInfo,
  inferTimezoneFromPhone,
  isWithinSendWindow,
  skewedRandomDelaySec,
} from "@/lib/safety";
import {
  ensureSessionRecord,
  getSessionSentToday,
  syncSessionsWithDatabase,
} from "@/lib/session-sync";
import {
  checkNumberExists,
  getSession,
  getUserWahaCredentials,
  listSessions,
  startTyping,
  stopTyping,
} from "@/lib/waha";

export type RunnerAction =
  | "IDLE"
  | "VERIFYING"
  | "TYPING"
  | "SENDING"
  | "SLEEPING"
  | "BATCH_COOLING";

export interface RunnerLiveState {
  campaignId: string;
  active: boolean;
  action: RunnerAction;
  currentPhone?: string;
  currentSession?: string;
  nextSendAt?: number;
  delaySeconds?: number;
  bypassWarmup?: boolean;
  abortRequested: boolean;
}

const globalForRunners = globalThis as unknown as {
  __wahaCampaignRunners?: Map<string, RunnerLiveState>;
  __wahaSessionLocks?: Map<string, Promise<void>>;
  __wahaSchedulerStarted?: boolean;
  __wahaLastHealthPollAt?: number;
};

function getRunnerMap(): Map<string, RunnerLiveState> {
  if (!globalForRunners.__wahaCampaignRunners) {
    globalForRunners.__wahaCampaignRunners = new Map();
  }
  return globalForRunners.__wahaCampaignRunners;
}

function getSessionLockMap(): Map<string, Promise<void>> {
  if (!globalForRunners.__wahaSessionLocks) {
    globalForRunners.__wahaSessionLocks = new Map();
  }
  return globalForRunners.__wahaSessionLocks;
}

/**
 * Serializes sends per session (userId:sessionName) so two campaigns
 * never send concurrently from the same WhatsApp number.
 */
async function withSessionLock<T>(
  lockKey: string,
  fn: () => Promise<T>
): Promise<T> {
  const locks = getSessionLockMap();
  const prev = locks.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  locks.set(
    lockKey,
    prev.then(() => next, () => next)
  );
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(lockKey) === next) {
      locks.delete(lockKey);
    }
  }
}

export function getRunnerLiveState(
  campaignId: string
): RunnerLiveState | null {
  return getRunnerMap().get(campaignId) ?? null;
}

function randomInt(min: number, max: number): number {
  const low = Math.max(0, Math.min(min, max));
  const high = Math.max(low, Math.max(min, max));
  return Math.floor(Math.random() * (high - low + 1)) + low;
}

/**
 * Starts a persistent background ticker inside the Node.js process that:
 * 1) Automatically resumes campaigns paused for DAILY_CAP / SEND_WINDOW
 *    when autoResumeAt arrives (NEVER auto-resumes FAILURE_STOP or MANUAL).
 * 2) Periodically polls WAHA session health every ~2 minutes.
 */
export function ensureBackgroundScheduler(): void {
  if (globalForRunners.__wahaSchedulerStarted) return;
  globalForRunners.__wahaSchedulerStarted = true;

  const timer = setInterval(() => {
    void runScheduledTasks().catch((err) =>
      console.error("[Scheduler] Tick error:", err)
    );
  }, 20_000);

  if (typeof timer.unref === "function") {
    timer.unref();
  }
}

async function runScheduledTasks(): Promise<void> {
  const now = new Date();
  const dueCampaigns = await prisma.campaign.findMany({
    where: {
      status: "PAUSED",
      pauseType: { in: ["DAILY_CAP", "SEND_WINDOW"] },
      autoResumeAt: { lte: now },
    },
    select: { id: true, userId: true, name: true },
  });

  for (const c of dueCampaigns) {
    const map = getRunnerMap();
    if (!map.get(c.id)?.active) {
      await recordAuditLog({
        userId: c.userId,
        action: "RESUME",
        entityType: "Campaign",
        entityId: c.id,
        details: { reason: "Auto-resumed at scheduled window / next day" },
      });
      await startCampaignRunner(c.id, c.userId);
    }
  }

  // Poll WAHA session health every 2 minutes
  const lastPoll = globalForRunners.__wahaLastHealthPollAt ?? 0;
  if (Date.now() - lastPoll >= 120_000) {
    globalForRunners.__wahaLastHealthPollAt = Date.now();
    const configs = await prisma.wahaConfig.findMany({
      select: { userId: true },
    });
    for (const cfg of configs) {
      try {
        const creds = await getUserWahaCredentials(cfg.userId);
        if (!creds.baseUrl) continue;
        const live = await listSessions(creds);
        await syncSessionsWithDatabase(cfg.userId, live);
      } catch {
        // Ignore transient WAHA reachability issues during background poll
      }
    }
  }
}

async function interruptibleSleep(
  ms: number,
  state: RunnerLiveState,
  campaignId: string
): Promise<boolean> {
  if (ms <= 0) return !state.abortRequested;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (state.abortRequested) return false;
    const dbCheck = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { status: true },
    });
    if (!dbCheck || dbCheck.status !== "RUNNING") {
      state.abortRequested = true;
      return false;
    }
    const chunk = Math.min(500, end - Date.now());
    if (chunk > 0) {
      await new Promise((resolve) => setTimeout(resolve, chunk));
    }
  }
  return !state.abortRequested;
}

async function autoPauseCampaign(input: {
  campaignId: string;
  userId: string;
  sessionName: string;
  pauseType: "DAILY_CAP" | "SEND_WINDOW" | "FAILURE_STOP" | "RESTRICTED";
  pauseReason: string;
  autoResumeAt: Date | null;
  alertType?: "DAILY_CAP" | "AUTO_STOP" | "SESSION_DOWN";
}): Promise<void> {
  await prisma.campaign.update({
    where: { id: input.campaignId },
    data: {
      status: "PAUSED",
      pauseType: input.pauseType,
      pauseReason: input.pauseReason,
      autoResumeAt:
        input.pauseType === "FAILURE_STOP" || input.pauseType === "RESTRICTED"
          ? null
          : input.autoResumeAt,
    },
  });

  await recordAuditLog({
    userId: input.userId,
    action: "PAUSE",
    entityType: "Campaign",
    entityId: input.campaignId,
    sessionName: input.sessionName,
    details: {
      pauseType: input.pauseType,
      pauseReason: input.pauseReason,
      autoResumeAt: input.autoResumeAt?.toISOString() ?? null,
    },
  });

  if (input.alertType) {
    await createNotificationAlert({
      userId: input.userId,
      type: input.alertType,
      title:
        input.pauseType === "FAILURE_STOP"
          ? "Campaign auto-stopped due to trouble"
          : input.pauseType === "DAILY_CAP"
            ? `Daily cap reached on "${input.sessionName}"`
            : "Campaign paused",
      message: input.pauseReason,
      sessionName: input.sessionName,
      campaignId: input.campaignId,
      dispatchExternal: input.pauseType === "FAILURE_STOP",
    });
  }
}

export async function startCampaignRunner(
  campaignId: string,
  userId: string,
  options: { bypassWarmup?: boolean } = {}
): Promise<{ started: boolean; message: string }> {
  ensureBackgroundScheduler();

  const map = getRunnerMap();
  const existing = map.get(campaignId);
  if (existing?.active) {
    return { started: false, message: "Campaign is already running." };
  }

  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, userId },
  });
  if (!campaign) {
    return { started: false, message: "Campaign not found." };
  }
  if (campaign.status === "COMPLETED" || campaign.status === "CANCELLED") {
    return {
      started: false,
      message: `Campaign is already ${campaign.status.toLowerCase()}.`,
    };
  }

  const messages = Array.isArray(campaign.messages)
    ? campaign.messages.filter(
        (m): m is string => typeof m === "string" && m.trim().length > 0
      )
    : [];
  if (messages.length === 0) {
    return { started: false, message: "Campaign has no message templates." };
  }

  // Check if primary session is restricted (only block if not explicitly bypassed)
  const sessionRow = await ensureSessionRecord(userId, campaign.wahaSession);
  const warmup = getSessionWarmupInfo({
    connectedAt: sessionRow.connectedAt,
    dailyCap: sessionRow.dailyCap,
    warmupOverride: sessionRow.warmupOverride,
    status: sessionRow.status,
    restrictedUntil: sessionRow.restrictedUntil,
    recoveryUntil: sessionRow.recoveryUntil,
  });

  if (
    campaign.provider !== "CLOUD_API" &&
    warmup.isRestricted &&
    !options.bypassWarmup
  ) {
    return {
      started: false,
      message: `Session "${campaign.wahaSession}" is in Restriction Recovery Mode until ${sessionRow.restrictedUntil?.toLocaleDateString() ?? "further notice"}.`,
    };
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      status: "RUNNING",
      pauseReason: null,
      pauseType: null,
      autoResumeAt: null,
      startedAt: campaign.startedAt ?? new Date(),
    },
  });

  await recordAuditLog({
    userId,
    action: "RESUME",
    entityType: "Campaign",
    entityId: campaignId,
    sessionName: campaign.wahaSession,
    details: { name: campaign.name },
  });

  const state: RunnerLiveState = {
    campaignId,
    active: true,
    action: "IDLE",
    bypassWarmup: Boolean(options.bypassWarmup),
    abortRequested: false,
  };
  map.set(campaignId, state);

  void runCampaignLoop(campaignId, userId, messages, state).finally(() => {
    state.active = false;
    state.action = "IDLE";
    state.nextSendAt = undefined;
    map.delete(campaignId);
  });

  return { started: true, message: "Campaign started." };
}

async function checkPreviouslyMessaged(input: {
  userId: string;
  campaignId: string;
  sessionName: string;
  phone: string;
  skipMode: string;
  legacyDays: number;
}): Promise<string | null> {
  let mode = input.skipMode;
  if (!mode || mode === "OFF") {
    if (input.legacyDays > 0) {
      mode =
        input.legacyDays <= 7
          ? "LAST_7_DAYS"
          : input.legacyDays <= 30
            ? "LAST_30_DAYS"
            : "EVER";
    } else {
      return null;
    }
  }

  if (mode === "THIS_CAMPAIGN") {
    const match = await prisma.campaignRecipient.findFirst({
      where: {
        campaignId: input.campaignId,
        phone: input.phone,
        status: "SENT",
      },
      select: { id: true },
    });
    return match ? "Already messaged in this campaign" : null;
  }

  let cutoff: Date | undefined;
  if (mode === "LAST_7_DAYS") {
    cutoff = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  } else if (mode === "LAST_30_DAYS") {
    cutoff = new Date(Date.now() - 30 * 24 * 3600 * 1000);
  }

  // Check MessageLog per user & session
  const logHit = await prisma.messageLog.findFirst({
    where: {
      userId: input.userId,
      sessionName: input.sessionName,
      contactNumber: input.phone,
      status: { in: ["SENT", "DELIVERED", "READ"] },
      ...(cutoff ? { sentAt: { gte: cutoff } } : {}),
    },
    select: { id: true },
  });
  if (logHit) {
    return `Already messaged on ${input.sessionName} (${mode.toLowerCase().replace(/_/g, " ")})`;
  }

  // Also check historical CampaignRecipient rows for that session
  const recHit = await prisma.campaignRecipient.findFirst({
    where: {
      campaignId: { not: input.campaignId },
      campaign: { userId: input.userId, wahaSession: input.sessionName },
      phone: input.phone,
      status: "SENT",
      ...(cutoff ? { sentAt: { gte: cutoff } } : {}),
    },
    select: { id: true },
  });
  if (recHit) {
    return `Already messaged on ${input.sessionName} (${mode.toLowerCase().replace(/_/g, " ")})`;
  }

  return null;
}

async function runCampaignLoop(
  campaignId: string,
  userId: string,
  messages: string[],
  state: RunnerLiveState
): Promise<void> {
  try {
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
    });
    if (!campaign) return;

    const wahaConfig = await prisma.wahaConfig.findUnique({
      where: { userId },
    });
    const creds = await getUserWahaCredentials(userId);

    const provider: MessagingProvider =
      campaign.provider === "CLOUD_API"
        ? new CloudApiProvider({
            accessToken: wahaConfig?.cloudApiToken || "",
            phoneNumberId: wahaConfig?.cloudApiPhoneNumberId || "",
            apiVersion: wahaConfig?.cloudApiVersion || "v21.0",
          })
        : new WahaProvider(creds);

    // Determine active session pool (for multi-session load spreading)
    const rawPool = Array.isArray(campaign.sessions)
      ? campaign.sessions.filter(
          (s): s is string => typeof s === "string" && s.trim().length > 0
        )
      : [];
    const sessionPool =
      rawPool.length > 0 ? Array.from(new Set(rawPool)) : [campaign.wahaSession];

    const pendingRecipients = await prisma.campaignRecipient.findMany({
      where: { campaignId, status: "PENDING" },
      orderBy: { createdAt: "asc" },
    });

    let roundRobinCursor = campaign.sentCount + campaign.failedCount;
    let sentInBatch = 0;
    let consecutiveFailures = 0;
    const recentOutcomes: boolean[] = [];

    for (let i = 0; i < pendingRecipients.length; i++) {
      if (state.abortRequested) break;

      const freshStatus = await prisma.campaign.findUnique({
        where: { id: campaignId },
        select: { status: true },
      });
      if (!freshStatus || freshStatus.status !== "RUNNING") {
        break;
      }

      const recipient = pendingRecipients[i];

      // Pick session (keep previously assignedSession for consistent contact-to-number affinity)
      let targetSession = recipient.assignedSession || campaign.wahaSession;
      if (!recipient.assignedSession && sessionPool.length > 1) {
        if (campaign.loadSpreadMode === "WEIGHTED_AGE") {
          let bestSess = sessionPool[0];
          let bestRemaining = -1;
          for (const sName of sessionPool) {
            const sRow = await ensureSessionRecord(userId, sName);
            const w = getSessionWarmupInfo({
              connectedAt: sRow.connectedAt,
              dailyCap: sRow.dailyCap,
              warmupOverride: sRow.warmupOverride,
              status: sRow.status,
              restrictedUntil: sRow.restrictedUntil,
              recoveryUntil: sRow.recoveryUntil,
            });
            const todayCount = await getSessionSentToday(
              userId,
              sName,
              sRow.timezone
            );
            const rem = w.effectiveCap - todayCount;
            if (rem > bestRemaining) {
              bestRemaining = rem;
              bestSess = sName;
            }
          }
          targetSession = bestSess;
        } else {
          targetSession = sessionPool[i % sessionPool.length];
        }
        await prisma.campaignRecipient.update({
          where: { id: recipient.id },
          data: { assignedSession: targetSession },
        });
      }

      state.currentPhone = recipient.phone;
      state.currentSession = targetSession;
      state.nextSendAt = undefined;

      // 1. Check live WAHA session status (if WAHA provider)
      const sessionRow = await ensureSessionRecord(userId, targetSession);
      const warmup = getSessionWarmupInfo({
        connectedAt: sessionRow.connectedAt,
        dailyCap: sessionRow.dailyCap,
        warmupOverride: sessionRow.warmupOverride,
        status: sessionRow.status,
        restrictedUntil: sessionRow.restrictedUntil,
        recoveryUntil: sessionRow.recoveryUntil,
      });

      if (campaign.provider !== "CLOUD_API") {
        if (warmup.isRestricted && !state.bypassWarmup) {
          await autoPauseCampaign({
            campaignId,
            userId,
            sessionName: targetSession,
            pauseType: "RESTRICTED",
            pauseReason: `Session "${targetSession}" is marked Restricted until ${sessionRow.restrictedUntil?.toLocaleDateString() ?? "review"}.`,
            autoResumeAt: null,
            alertType: "AUTO_STOP",
          });
          break;
        }

        try {
          const liveSess = await getSession(creds, targetSession);
          if (liveSess.status !== "WORKING") {
            await prisma.wahaSession.update({
              where: { id: sessionRow.id },
              data: { status: liveSess.status, lastCheckedAt: new Date() },
            });
            await autoPauseCampaign({
              campaignId,
              userId,
              sessionName: targetSession,
              pauseType: "FAILURE_STOP",
              pauseReason: `Auto-stopped: WAHA session "${targetSession}" status changed to ${liveSess.status} (expected WORKING).`,
              autoResumeAt: null,
              alertType: "SESSION_DOWN",
            });
            break;
          }
        } catch (err) {
          const errMsg =
            err instanceof Error ? err.message : "WAHA unreachable";
          await autoPauseCampaign({
            campaignId,
            userId,
            sessionName: targetSession,
            pauseType: "FAILURE_STOP",
            pauseReason: `Auto-stopped: Unable to verify WAHA session "${targetSession}" (${errMsg}).`,
            autoResumeAt: null,
            alertType: "SESSION_DOWN",
          });
          break;
        }
      }

      // 2. Check Sending Window (session timezone + optional contact timezone)
      const holidays = Array.isArray(sessionRow.holidayDates)
        ? sessionRow.holidayDates.filter((d): d is string => typeof d === "string")
        : [];
      const effectiveTimezone = campaign.respectContactTimezone
        ? inferTimezoneFromPhone(recipient.phone) || sessionRow.timezone
        : sessionRow.timezone;

      if (
        !isWithinSendWindow(
          sessionRow.sendWindowStart,
          sessionRow.sendWindowEnd,
          effectiveTimezone,
          {
            skipSundays: sessionRow.skipSundays,
            holidayDates: holidays,
          }
        )
      ) {
        const nextStart = getNextSendWindowStart(
          sessionRow.sendWindowStart,
          sessionRow.sendWindowEnd,
          sessionRow.timezone,
          {
            skipSundays: sessionRow.skipSundays,
            holidayDates: holidays,
          }
        );
        await autoPauseCampaign({
          campaignId,
          userId,
          sessionName: targetSession,
          pauseType: "SEND_WINDOW",
          pauseReason: `Outside sending window (${sessionRow.sendWindowStart}–${sessionRow.sendWindowEnd} ${effectiveTimezone}). Resumes automatically at ${nextStart.toLocaleString()}.`,
          autoResumeAt: nextStart,
        });
        break;
      }

      // 3. Check Daily Cap & Warm-up Ramp-Up Cap (only for non-Cloud API)
      if (campaign.provider !== "CLOUD_API") {
        const sentToday = await getSessionSentToday(
          userId,
          targetSession,
          sessionRow.timezone
        );
        const capToUse =
          state.bypassWarmup && warmup.effectiveCap === 0
            ? Math.max(1, sessionRow.dailyCap)
            : warmup.effectiveCap;
        if (sentToday >= capToUse) {
          const nextDayStart = getNextSendWindowStart(
            sessionRow.sendWindowStart,
            sessionRow.sendWindowEnd,
            sessionRow.timezone,
            {
              skipSundays: sessionRow.skipSundays,
              holidayDates: holidays,
              forceNextDay: capToUse > 0,
            }
          );
          await autoPauseCampaign({
            campaignId,
            userId,
            sessionName: targetSession,
            pauseType: capToUse === 0 ? "FAILURE_STOP" : "DAILY_CAP",
            pauseReason:
              capToUse === 0
                ? `Warm-up safety block: "${targetSession}" is Day ${warmup.dayNumber} (Days 1–3 limit is 0 campaign messages).`
                : `Daily send cap reached (${sentToday}/${capToUse}) on "${targetSession}". Will auto-resume next allowed day.`,
            autoResumeAt: capToUse === 0 ? null : nextDayStart,
            alertType: "DAILY_CAP",
          });
          break;
        }
      }

      // Pick rotated message template
      const templateIndex =
        campaign.rotationMode === "RANDOM"
          ? Math.floor(Math.random() * messages.length)
          : roundRobinCursor % messages.length;
      roundRobinCursor++;

      const template = messages[templateIndex];
      let renderedText = interpolateMessage(template, {
        phone: recipient.phone,
        name: recipient.name,
        variables:
          recipient.variables && typeof recipient.variables === "object"
            ? (recipient.variables as Record<string, unknown>)
            : null,
      });

      if (campaign.appendOptOut && campaign.optOutText.trim()) {
        renderedText = `${renderedText}\n\n${campaign.optOutText.trim()}`;
      }

      // 4. Always check Do Not Contact list before sending
      const dncEntry = await prisma.doNotContact.findUnique({
        where: { userId_number: { userId, number: recipient.phone } },
      });
      if (dncEntry) {
        await prisma.$transaction([
          prisma.campaignRecipient.update({
            where: { id: recipient.id },
            data: {
              status: "SKIPPED",
              skipReason: "DO_NOT_CONTACT",
              templateIndex,
              messageUsed: renderedText,
              errorMessage: `Do Not Contact (${dncEntry.reason})`,
            },
          }),
          prisma.campaign.update({
            where: { id: campaignId },
            data: { skippedCount: { increment: 1 } },
          }),
        ]);
        await recordAuditLog({
          userId,
          action: "SKIP",
          entityType: "CampaignRecipient",
          entityId: recipient.id,
          sessionName: targetSession,
          contactNumber: recipient.phone,
          details: { reason: "DO_NOT_CONTACT", campaignId },
        });
        continue;
      }

      // 5. Check if contact already replied in this campaign
      const repliedInCampaign = await prisma.campaignRecipient.findFirst({
        where: {
          campaignId,
          phone: recipient.phone,
          repliedAt: { not: null },
        },
        select: { id: true },
      });
      if (repliedInCampaign) {
        await prisma.$transaction([
          prisma.campaignRecipient.update({
            where: { id: recipient.id },
            data: {
              status: "SKIPPED",
              skipReason: "REPLIED",
              templateIndex,
              messageUsed: renderedText,
              errorMessage: "Contact already replied — automation stopped",
            },
          }),
          prisma.campaign.update({
            where: { id: campaignId },
            data: { skippedCount: { increment: 1 } },
          }),
        ]);
        continue;
      }

      // 6. Skip Already Messaged (per session/number)
      const prevMsgReason = await checkPreviouslyMessaged({
        userId,
        campaignId,
        sessionName: targetSession,
        phone: recipient.phone,
        skipMode: campaign.skipMode,
        legacyDays: campaign.skipPreviouslySentDays,
      });
      if (prevMsgReason) {
        await prisma.$transaction([
          prisma.campaignRecipient.update({
            where: { id: recipient.id },
            data: {
              status: "SKIPPED",
              skipReason: "ALREADY_MESSAGED",
              templateIndex,
              messageUsed: renderedText,
              errorMessage: prevMsgReason,
            },
          }),
          prisma.campaign.update({
            where: { id: campaignId },
            data: { skippedCount: { increment: 1 } },
          }),
        ]);
        await recordAuditLog({
          userId,
          action: "SKIP",
          entityType: "CampaignRecipient",
          entityId: recipient.id,
          sessionName: targetSession,
          contactNumber: recipient.phone,
          details: { reason: "ALREADY_MESSAGED", campaignId },
        });
        continue;
      }

      // 7. Link Handling: block links in first message (unless contact previously replied & allowLinksAfterReply)
      if (campaign.blockLinksFirst && containsUrl(renderedText)) {
        let allowLink = false;
        if (campaign.allowLinksAfterReply) {
          const priorReply = await prisma.messageLog.findFirst({
            where: {
              userId,
              contactNumber: recipient.phone,
              repliedAt: { not: null },
            },
            select: { id: true },
          });
          allowLink = Boolean(priorReply);
        }
        if (!allowLink) {
          await prisma.$transaction([
            prisma.campaignRecipient.update({
              where: { id: recipient.id },
              data: {
                status: "SKIPPED",
                skipReason: "LINK_BLOCKED",
                templateIndex,
                messageUsed: renderedText,
                errorMessage: "Blocked: links disabled for cold/first messages",
              },
            }),
            prisma.campaign.update({
              where: { id: campaignId },
              data: { skippedCount: { increment: 1 } },
            }),
          ]);
          await recordAuditLog({
            userId,
            action: "SKIP",
            entityType: "CampaignRecipient",
            entityId: recipient.id,
            sessionName: targetSession,
            contactNumber: recipient.phone,
            details: { reason: "LINK_BLOCKED", campaignId },
          });
          continue;
        }
      }

      // 8. Verify number exists on WhatsApp (skipped numbers do NOT count toward daily cap)
      let targetChatId = toChatId(recipient.phone);
      if (campaign.verifyNumber && campaign.provider !== "CLOUD_API") {
        state.action = "VERIFYING";
        try {
          const check = await checkNumberExists(
            creds,
            targetSession,
            recipient.phone
          );
          if (!check.numberExists) {
            await prisma.$transaction([
              prisma.campaignRecipient.update({
                where: { id: recipient.id },
                data: {
                  status: "SKIPPED",
                  skipReason: "NOT_ON_WHATSAPP",
                  templateIndex,
                  messageUsed: renderedText,
                  errorMessage: "Not on WhatsApp",
                },
              }),
              prisma.campaign.update({
                where: { id: campaignId },
                data: {
                  skippedCount: { increment: 1 },
                  notOnWaCount: { increment: 1 },
                },
              }),
              prisma.contact.updateMany({
                where: {
                  phone: recipient.phone,
                  contactList: { userId },
                },
                data: { onWhatsApp: false },
              }),
            ]);
            await recordAuditLog({
              userId,
              action: "SKIP",
              entityType: "CampaignRecipient",
              entityId: recipient.id,
              sessionName: targetSession,
              contactNumber: recipient.phone,
              details: { reason: "NOT_ON_WHATSAPP", campaignId },
            });
            continue;
          }
          if (check.chatId) {
            targetChatId = check.chatId;
          }
          await prisma.contact
            .updateMany({
              where: {
                phone: recipient.phone,
                contactList: { userId },
              },
              data: { onWhatsApp: true },
            })
            .catch(() => null);
        } catch {
          // If WAHA check-exists fails transiently, proceed with standard chatId
        }
      }

      // 9. Send one message at a time per session using per-session mutex
      const lockKey = `${userId}:${targetSession}`;
      let sendSucceeded = false;

      await withSessionLock(lockKey, async () => {
        // Optional human-like typing simulation scaled with message length
        if (campaign.simulateTyping && campaign.provider !== "CLOUD_API") {
          state.action = "TYPING";
          try {
            await startTyping(creds, targetSession, targetChatId);
            const typingMs = computeTypingDurationMs(renderedText);
            await new Promise((r) => setTimeout(r, typingMs));
            await stopTyping(creds, targetSession, targetChatId);
          } catch {
            // Typing indicator is best-effort
          }
        }

        state.action = "SENDING";
        try {
          const hasMedia = Boolean(campaign.mediaUrl || campaign.mediaData);
          const varsObj =
            recipient.variables && typeof recipient.variables === "object"
              ? (recipient.variables as Record<string, unknown>)
              : {};
          const templateParams = [
            recipient.name || String(varsObj.name ?? ""),
            String(varsObj.company ?? ""),
            String(varsObj.custom1 ?? ""),
            String(varsObj.custom2 ?? ""),
          ].filter((v) => v.length > 0);

          const res = await provider.sendMessage(
            targetSession,
            campaign.provider === "CLOUD_API" ? recipient.phone : targetChatId,
            {
              text: renderedText,
              linkPreview: campaign.linkPreview,
              attachment: hasMedia
                ? {
                    url: campaign.mediaUrl,
                    data: campaign.mediaData,
                    mimetype: campaign.mediaMimeType,
                    mediaType:
                      campaign.mediaType === "FILE" ? "FILE" : "IMAGE",
                    filename: campaign.mediaFilename,
                  }
                : null,
              templateName: campaign.cloudTemplateName,
              templateLang: campaign.cloudTemplateLang,
              templateParams,
            }
          );

          const now = new Date();
          await prisma.$transaction([
            prisma.campaignRecipient.update({
              where: { id: recipient.id },
              data: {
                status: "SENT",
                templateIndex,
                messageUsed: renderedText,
                wahaMessageId: res.messageId,
                sentAt: now,
                errorMessage: null,
              },
            }),
            prisma.campaign.update({
              where: { id: campaignId },
              data: { sentCount: { increment: 1 } },
            }),
            prisma.messageLog.create({
              data: {
                userId,
                sessionName: targetSession,
                contactNumber: recipient.phone,
                campaignId,
                variantIndex: templateIndex,
                status: "SENT",
                wahaMessageId: res.messageId,
                sentAt: now,
              },
            }),
            prisma.contact.updateMany({
              where: {
                phone: recipient.phone,
                contactList: { userId },
              },
              data: { lastMessagedAt: now },
            }),
          ]);

          await recordAuditLog({
            userId,
            action: "SEND",
            entityType: "CampaignRecipient",
            entityId: recipient.id,
            sessionName: targetSession,
            contactNumber: recipient.phone,
            details: {
              campaignId,
              templateIndex,
              wahaMessageId: res.messageId,
            },
          });

          sendSucceeded = true;
          sentInBatch++;
          consecutiveFailures = 0;
          recentOutcomes.push(true);
          if (recentOutcomes.length > 20) recentOutcomes.shift();
        } catch (err) {
          const errorMessage =
            err instanceof Error ? err.message : "Failed to send message";
          const now = new Date();
          await prisma.$transaction([
            prisma.campaignRecipient.update({
              where: { id: recipient.id },
              data: {
                status: "FAILED",
                templateIndex,
                messageUsed: renderedText,
                errorMessage,
              },
            }),
            prisma.campaign.update({
              where: { id: campaignId },
              data: { failedCount: { increment: 1 } },
            }),
            prisma.messageLog.create({
              data: {
                userId,
                sessionName: targetSession,
                contactNumber: recipient.phone,
                campaignId,
                variantIndex: templateIndex,
                status: "FAILED",
                error: errorMessage,
                sentAt: now,
              },
            }),
          ]);

          await recordAuditLog({
            userId,
            action: "FAIL",
            entityType: "CampaignRecipient",
            entityId: recipient.id,
            sessionName: targetSession,
            contactNumber: recipient.phone,
            details: { campaignId, error: errorMessage },
          });

          consecutiveFailures++;
          recentOutcomes.push(false);
          if (recentOutcomes.length > 20) recentOutcomes.shift();
        }
      });

      // 10. Auto-stop on trouble check (NEVER auto-resumes)
      if (!sendSucceeded) {
        if (consecutiveFailures >= campaign.maxConsecutiveFailures) {
          await autoPauseCampaign({
            campaignId,
            userId,
            sessionName: targetSession,
            pauseType: "FAILURE_STOP",
            pauseReason: `Auto-stopped: ${consecutiveFailures} consecutive send failures.`,
            autoResumeAt: null,
            alertType: "AUTO_STOP",
          });
          break;
        }
        if (recentOutcomes.length >= 10) {
          const failuresInWindow = recentOutcomes.filter((ok) => !ok).length;
          const failRatePct = Math.round(
            (failuresInWindow / recentOutcomes.length) * 100
          );
          if (failRatePct > campaign.maxFailureRatePct) {
            await autoPauseCampaign({
              campaignId,
              userId,
              sessionName: targetSession,
              pauseType: "FAILURE_STOP",
              pauseReason: `Auto-stopped: ${failRatePct}% failure rate in last ${recentOutcomes.length} messages (limit ${campaign.maxFailureRatePct}%).`,
              autoResumeAt: null,
              alertType: "AUTO_STOP",
            });
            break;
          }
        }
      }

      // 11. Skewed random delay & batch cooling before next recipient
      const hasMore = i < pendingRecipients.length - 1;
      if (hasMore && !state.abortRequested) {
        const shouldBatchCool =
          campaign.batchSize > 0 &&
          campaign.batchPauseSec > 0 &&
          sentInBatch > 0 &&
          sentInBatch % campaign.batchSize === 0;

        if (shouldBatchCool) {
          const coolSec = randomInt(
            campaign.batchPauseSec,
            Math.max(campaign.batchPauseSec, campaign.batchPauseMaxSec)
          );
          state.action = "BATCH_COOLING";
          state.delaySeconds = coolSec;
          state.nextSendAt = Date.now() + coolSec * 1000;
          const ok = await interruptibleSleep(
            coolSec * 1000,
            state,
            campaignId
          );
          if (!ok) break;
        } else {
          const { delaySec } = skewedRandomDelaySec(
            campaign.minDelaySec,
            campaign.maxDelaySec
          );
          state.action = "SLEEPING";
          state.delaySeconds = delaySec;
          state.nextSendAt = Date.now() + delaySec * 1000;
          const ok = await interruptibleSleep(
            delaySec * 1000,
            state,
            campaignId
          );
          if (!ok) break;
        }
      }
    }

    // Check final status if we exited cleanly without pause/cancel
    const finalCampaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { status: true },
    });
    if (finalCampaign?.status === "RUNNING" && !state.abortRequested) {
      const remaining = await prisma.campaignRecipient.count({
        where: { campaignId, status: "PENDING" },
      });
      if (remaining === 0) {
        await prisma.campaign.update({
          where: { id: campaignId },
          data: {
            status: "COMPLETED",
            completedAt: new Date(),
          },
        });
      }
    }
  } catch (err) {
    console.error(`[CampaignRunner] Error in campaign ${campaignId}:`, err);
    await prisma.campaign
      .update({
        where: { id: campaignId },
        data: {
          status: "PAUSED",
          pauseType: "FAILURE_STOP",
          pauseReason:
            err instanceof Error
              ? `Auto-stopped due to runner error: ${err.message}`
              : "Auto-stopped due to unexpected runner error.",
          autoResumeAt: null,
        },
      })
      .catch(() => null);
  }
}

export async function pauseCampaign(
  campaignId: string,
  userId: string,
  reason = "Paused manually by user"
): Promise<boolean> {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, userId },
  });
  if (!campaign) return false;

  const state = getRunnerMap().get(campaignId);
  if (state) {
    state.abortRequested = true;
  }

  if (campaign.status === "RUNNING") {
    await prisma.campaign.update({
      where: { id: campaignId },
      data: {
        status: "PAUSED",
        pauseType: "MANUAL",
        pauseReason: reason,
        autoResumeAt: null,
      },
    });
    await recordAuditLog({
      userId,
      action: "PAUSE",
      entityType: "Campaign",
      entityId: campaignId,
      sessionName: campaign.wahaSession,
      details: { reason },
    });
  }
  return true;
}

export async function pauseAllCampaignsForUser(
  userId: string
): Promise<number> {
  const running = await prisma.campaign.findMany({
    where: { userId, status: "RUNNING" },
    select: { id: true, wahaSession: true },
  });

  const map = getRunnerMap();
  for (const c of running) {
    const state = map.get(c.id);
    if (state) {
      state.abortRequested = true;
    }
  }

  const res = await prisma.campaign.updateMany({
    where: { userId, status: "RUNNING" },
    data: {
      status: "PAUSED",
      pauseType: "KILL_SWITCH",
      pauseReason: "Paused via Global Kill Switch",
      autoResumeAt: null,
    },
  });

  await recordAuditLog({
    userId,
    action: "KILL_SWITCH",
    entityType: "User",
    entityId: userId,
    details: { pausedCount: res.count },
  });

  return res.count;
}

export async function cancelCampaign(
  campaignId: string,
  userId: string
): Promise<boolean> {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, userId },
  });
  if (!campaign) return false;

  const state = getRunnerMap().get(campaignId);
  if (state) {
    state.abortRequested = true;
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      status: "CANCELLED",
      autoResumeAt: null,
      completedAt: new Date(),
    },
  });
  return true;
}

/**
 * If the container restarted while a campaign was RUNNING in DB,
 * mark orphaned RUNNING campaigns (with no live worker in memory) as PAUSED
 * so the user can safely resume from where it left off.
 */
export async function reconcileOrphanedCampaigns(userId: string) {
  ensureBackgroundScheduler();

  const running = await prisma.campaign.findMany({
    where: { userId, status: "RUNNING" },
    select: { id: true },
  });
  const map = getRunnerMap();
  for (const c of running) {
    if (!map.get(c.id)?.active) {
      await prisma.campaign.update({
        where: { id: c.id },
        data: {
          status: "PAUSED",
          pauseType: "MANUAL",
          pauseReason: "Paused after server restart — click Resume to continue.",
          autoResumeAt: null,
        },
      });
    }
  }
}
