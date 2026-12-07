import { prisma } from "@/lib/db";
import { interpolateMessage, toChatId } from "@/lib/phone";
import {
  checkNumberExists,
  getUserWahaCredentials,
  sendFile,
  sendImage,
  sendText,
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
  nextSendAt?: number;
  delaySeconds?: number;
  abortRequested: boolean;
}

const globalForRunners = globalThis as unknown as {
  __wahaCampaignRunners?: Map<string, RunnerLiveState>;
};

function getRunnerMap(): Map<string, RunnerLiveState> {
  if (!globalForRunners.__wahaCampaignRunners) {
    globalForRunners.__wahaCampaignRunners = new Map();
  }
  return globalForRunners.__wahaCampaignRunners;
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

export async function startCampaignRunner(
  campaignId: string,
  userId: string
): Promise<{ started: boolean; message: string }> {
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

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      status: "RUNNING",
      startedAt: campaign.startedAt ?? new Date(),
    },
  });

  const state: RunnerLiveState = {
    campaignId,
    active: true,
    action: "IDLE",
    abortRequested: false,
  };
  map.set(campaignId, state);

  // Fire-and-forget async worker inside the persistent Node.js server process
  void runCampaignLoop(campaignId, userId, messages, state).finally(() => {
    state.active = false;
    state.action = "IDLE";
    state.nextSendAt = undefined;
    map.delete(campaignId);
  });

  return { started: true, message: "Campaign started." };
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

    const creds = await getUserWahaCredentials(userId);
    const pendingRecipients = await prisma.campaignRecipient.findMany({
      where: { campaignId, status: "PENDING" },
      orderBy: { createdAt: "asc" },
    });

    let roundRobinCursor = campaign.sentCount + campaign.failedCount;
    let sentInBatch = 0;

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
      state.currentPhone = recipient.phone;
      state.nextSendAt = undefined;

      // Pick rotated message template
      const templateIndex =
        campaign.rotationMode === "RANDOM"
          ? Math.floor(Math.random() * messages.length)
          : roundRobinCursor % messages.length;
      roundRobinCursor++;

      const template = messages[templateIndex];
      const renderedText = interpolateMessage(template, {
        phone: recipient.phone,
        name: recipient.name,
        variables:
          recipient.variables && typeof recipient.variables === "object"
            ? (recipient.variables as Record<string, unknown>)
            : null,
      });

      let targetChatId = toChatId(recipient.phone);

      // Optional Anti-Spam Re-Contact Guard: skip if already messaged within N days
      if (campaign.skipPreviouslySentDays > 0) {
        const cutoff = new Date(
          Date.now() - campaign.skipPreviouslySentDays * 24 * 60 * 60 * 1000
        );
        const recent = await prisma.campaignRecipient.findFirst({
          where: {
            campaignId: { not: campaignId },
            campaign: { userId },
            phone: recipient.phone,
            status: "SENT",
            sentAt: { gte: cutoff },
          },
          select: { id: true },
        });
        if (recent) {
          await prisma.$transaction([
            prisma.campaignRecipient.update({
              where: { id: recipient.id },
              data: {
                status: "SKIPPED",
                templateIndex,
                messageUsed: renderedText,
                errorMessage: `Already messaged within last ${campaign.skipPreviouslySentDays} day(s)`,
              },
            }),
            prisma.campaign.update({
              where: { id: campaignId },
              data: { skippedCount: { increment: 1 } },
            }),
          ]);
          continue;
        }
      }

      // Optional WhatsApp number registration check
      if (campaign.verifyNumber) {
        state.action = "VERIFYING";
        try {
          const check = await checkNumberExists(
            creds,
            campaign.wahaSession,
            recipient.phone
          );
          if (!check.numberExists) {
            await prisma.$transaction([
              prisma.campaignRecipient.update({
                where: { id: recipient.id },
                data: {
                  status: "SKIPPED",
                  templateIndex,
                  messageUsed: renderedText,
                  errorMessage: "Number not registered on WhatsApp",
                },
              }),
              prisma.campaign.update({
                where: { id: campaignId },
                data: { skippedCount: { increment: 1 } },
              }),
            ]);
            continue;
          }
          if (check.chatId) {
            targetChatId = check.chatId;
          }
        } catch {
          // If WAHA engine check-exists fails transiently, proceed with standard chatId
        }
      }

      // Optional human-like typing simulation
      if (campaign.simulateTyping) {
        state.action = "TYPING";
        try {
          await startTyping(creds, campaign.wahaSession, targetChatId);
          await new Promise((r) => setTimeout(r, randomInt(1200, 2600)));
          await stopTyping(creds, campaign.wahaSession, targetChatId);
        } catch {
          // Typing indicator is best-effort; never block send
        }
      }

      // Send via WAHA (Media attachment or Text)
      state.action = "SENDING";
      try {
        const hasMedia = Boolean(campaign.mediaUrl || campaign.mediaData);
        const attachmentPayload = {
          url: campaign.mediaUrl,
          data: campaign.mediaData,
          mimetype: campaign.mediaMimeType,
          filename: campaign.mediaFilename,
        };
        const res =
          hasMedia && campaign.mediaType === "IMAGE"
            ? await sendImage(
                creds,
                campaign.wahaSession,
                targetChatId,
                attachmentPayload,
                renderedText
              )
            : hasMedia && campaign.mediaType === "FILE"
              ? await sendFile(
                  creds,
                  campaign.wahaSession,
                  targetChatId,
                  attachmentPayload,
                  renderedText
                )
              : await sendText(
                  creds,
                  campaign.wahaSession,
                  targetChatId,
                  renderedText,
                  campaign.linkPreview
                );
        const wahaMessageId =
          res && typeof res.id === "string" ? res.id : null;

        await prisma.$transaction([
          prisma.campaignRecipient.update({
            where: { id: recipient.id },
            data: {
              status: "SENT",
              templateIndex,
              messageUsed: renderedText,
              wahaMessageId,
              sentAt: new Date(),
              errorMessage: null,
            },
          }),
          prisma.campaign.update({
            where: { id: campaignId },
            data: { sentCount: { increment: 1 } },
          }),
        ]);
        sentInBatch++;
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : "Failed to send message";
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
        ]);
      }

      // Sleep before next recipient if there are more pending recipients
      const hasMore = i < pendingRecipients.length - 1;
      if (hasMore && !state.abortRequested) {
        const shouldBatchCool =
          campaign.batchSize > 0 &&
          campaign.batchPauseSec > 0 &&
          sentInBatch > 0 &&
          sentInBatch % campaign.batchSize === 0;

        if (shouldBatchCool) {
          state.action = "BATCH_COOLING";
          state.delaySeconds = campaign.batchPauseSec;
          state.nextSendAt = Date.now() + campaign.batchPauseSec * 1000;
          const ok = await interruptibleSleep(
            campaign.batchPauseSec * 1000,
            state,
            campaignId
          );
          if (!ok) break;
        } else {
          const delaySec = randomInt(
            campaign.minDelaySec,
            campaign.maxDelaySec
          );
          state.action = "SLEEPING";
          state.delaySeconds = delaySec;
          state.nextSendAt = Date.now() + delaySec * 1000;
          const ok = await interruptibleSleep(delaySec * 1000, state, campaignId);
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
        data: { status: "FAILED" },
      })
      .catch(() => null);
  }
}

export async function pauseCampaign(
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

  if (campaign.status === "RUNNING") {
    await prisma.campaign.update({
      where: { id: campaignId },
      data: { status: "PAUSED" },
    });
  }
  return true;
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
  const running = await prisma.campaign.findMany({
    where: { userId, status: "RUNNING" },
    select: { id: true },
  });
  const map = getRunnerMap();
  for (const c of running) {
    if (!map.get(c.id)?.active) {
      await prisma.campaign.update({
        where: { id: c.id },
        data: { status: "PAUSED" },
      });
    }
  }
}
