import { prisma } from "@/lib/db";
import { interpolateEmailTemplate } from "@/lib/email";
import {
  createSmtpTransporter,
  getUserSmtpConfig,
  sendDeliverableEmail,
  verifyDomainMx,
} from "@/lib/mailer";

export type EmailRunnerAction =
  | "IDLE"
  | "VERIFYING_MX"
  | "SENDING"
  | "SLEEPING"
  | "BATCH_COOLING";

export interface EmailRunnerLiveState {
  campaignId: string;
  active: boolean;
  action: EmailRunnerAction;
  currentEmail?: string;
  nextSendAt?: number;
  delaySeconds?: number;
  abortRequested: boolean;
}

const globalForEmailRunners = globalThis as unknown as {
  __emailCampaignRunners?: Map<string, EmailRunnerLiveState>;
};

function getEmailRunnerMap(): Map<string, EmailRunnerLiveState> {
  if (!globalForEmailRunners.__emailCampaignRunners) {
    globalForEmailRunners.__emailCampaignRunners = new Map();
  }
  return globalForEmailRunners.__emailCampaignRunners;
}

export function getEmailRunnerLiveState(
  campaignId: string
): EmailRunnerLiveState | null {
  return getEmailRunnerMap().get(campaignId) ?? null;
}

function randomInt(min: number, max: number): number {
  const low = Math.max(0, Math.min(min, max));
  const high = Math.max(low, Math.max(min, max));
  return Math.floor(Math.random() * (high - low + 1)) + low;
}

async function interruptibleSleep(
  ms: number,
  state: EmailRunnerLiveState,
  campaignId: string
): Promise<boolean> {
  if (ms <= 0) return !state.abortRequested;
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (state.abortRequested) return false;
    const dbCheck = await prisma.emailCampaign.findUnique({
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

export async function startEmailCampaignRunner(
  campaignId: string,
  userId: string
): Promise<{ started: boolean; message: string }> {
  const map = getEmailRunnerMap();
  const existing = map.get(campaignId);
  if (existing?.active) {
    return { started: false, message: "Email campaign is already running." };
  }

  const campaign = await prisma.emailCampaign.findFirst({
    where: { id: campaignId, userId },
  });
  if (!campaign) {
    return { started: false, message: "Email campaign not found." };
  }
  if (campaign.status === "COMPLETED" || campaign.status === "CANCELLED") {
    return {
      started: false,
      message: `Email campaign is already ${campaign.status.toLowerCase()}.`,
    };
  }

  const subjects = Array.isArray(campaign.subjects)
    ? campaign.subjects.filter(
        (s): s is string => typeof s === "string" && s.trim().length > 0
      )
    : [];
  const bodies = Array.isArray(campaign.bodies)
    ? campaign.bodies.filter(
        (b): b is string => typeof b === "string" && b.trim().length > 0
      )
    : [];

  if (subjects.length === 0 || bodies.length === 0) {
    return {
      started: false,
      message: "Campaign must have at least one subject and one body template.",
    };
  }

  const creds = await getUserSmtpConfig(userId);
  if (!creds.host || !creds.fromEmail) {
    return {
      started: false,
      message: "Configure SMTP Host and From Email in VPS Settings first.",
    };
  }

  await prisma.emailCampaign.update({
    where: { id: campaignId },
    data: {
      status: "RUNNING",
      startedAt: campaign.startedAt ?? new Date(),
    },
  });

  const state: EmailRunnerLiveState = {
    campaignId,
    active: true,
    action: "IDLE",
    abortRequested: false,
  };
  map.set(campaignId, state);

  void runEmailCampaignLoop(
    campaignId,
    userId,
    subjects,
    bodies,
    state
  ).finally(() => {
    state.active = false;
    state.action = "IDLE";
    state.nextSendAt = undefined;
    map.delete(campaignId);
  });

  return { started: true, message: "Email campaign started." };
}

async function runEmailCampaignLoop(
  campaignId: string,
  userId: string,
  subjects: string[],
  bodies: string[],
  state: EmailRunnerLiveState
): Promise<void> {
  let transporter: ReturnType<typeof createSmtpTransporter> | null = null;
  try {
    const campaign = await prisma.emailCampaign.findUnique({
      where: { id: campaignId },
    });
    if (!campaign) return;

    const creds = await getUserSmtpConfig(userId);
    transporter = createSmtpTransporter(creds, true);

    const pendingRecipients = await prisma.emailCampaignRecipient.findMany({
      where: { campaignId, status: "PENDING" },
      orderBy: { createdAt: "asc" },
    });

    const mxCache = new Map<string, boolean>();
    let roundRobinCursor = campaign.sentCount + campaign.failedCount;
    let sentInBatch = 0;

    const contentType =
      campaign.contentType === "TEXT" || campaign.contentType === "HTML"
        ? campaign.contentType
        : "MIXED";

    for (let i = 0; i < pendingRecipients.length; i++) {
      if (state.abortRequested) break;

      const freshStatus = await prisma.emailCampaign.findUnique({
        where: { id: campaignId },
        select: { status: true },
      });
      if (!freshStatus || freshStatus.status !== "RUNNING") {
        break;
      }

      const recipient = pendingRecipients[i];
      state.currentEmail = recipient.email;
      state.nextSendAt = undefined;

      const subjectIdx =
        campaign.rotationMode === "RANDOM"
          ? Math.floor(Math.random() * subjects.length)
          : roundRobinCursor % subjects.length;
      const bodyIdx =
        campaign.rotationMode === "RANDOM"
          ? Math.floor(Math.random() * bodies.length)
          : roundRobinCursor % bodies.length;
      roundRobinCursor++;

      const vars =
        recipient.variables && typeof recipient.variables === "object"
          ? (recipient.variables as Record<string, unknown>)
          : null;

      const renderedSubject = interpolateEmailTemplate(subjects[subjectIdx], {
        email: recipient.email,
        name: recipient.name,
        variables: vars,
      });
      const renderedBody = interpolateEmailTemplate(bodies[bodyIdx], {
        email: recipient.email,
        name: recipient.name,
        variables: vars,
      });

      if (campaign.verifyMx) {
        state.action = "VERIFYING_MX";
        const mxValid = await verifyDomainMx(recipient.email, mxCache);
        if (!mxValid) {
          await prisma.$transaction([
            prisma.emailCampaignRecipient.update({
              where: { id: recipient.id },
              data: {
                status: "SKIPPED",
                templateIndex: bodyIdx,
                subjectUsed: renderedSubject,
                bodyUsed: renderedBody,
                errorMessage: "Domain has no valid MX mail records (anti-bounce skip)",
              },
            }),
            prisma.emailCampaign.update({
              where: { id: campaignId },
              data: { skippedCount: { increment: 1 } },
            }),
          ]);
          continue;
        }
      }

      state.action = "SENDING";
      try {
        const attachment =
          campaign.attachmentUrl || campaign.attachmentData
            ? {
                url: campaign.attachmentUrl,
                data: campaign.attachmentData,
                contentType: campaign.attachmentMimeType,
                filename: campaign.attachmentFilename,
              }
            : null;

        const res = await sendDeliverableEmail(transporter, creds, {
          toEmail: recipient.email,
          toName: recipient.name,
          subject: renderedSubject,
          bodyText: renderedBody,
          contentType,
          includeUnsubscribe: campaign.includeUnsubscribe,
          attachment,
        });

        await prisma.$transaction([
          prisma.emailCampaignRecipient.update({
            where: { id: recipient.id },
            data: {
              status: "SENT",
              templateIndex: bodyIdx,
              subjectUsed: renderedSubject,
              bodyUsed: renderedBody,
              messageId: res.messageId ?? null,
              sentAt: new Date(),
              errorMessage: null,
            },
          }),
          prisma.emailCampaign.update({
            where: { id: campaignId },
            data: { sentCount: { increment: 1 } },
          }),
        ]);
        sentInBatch++;
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : "Failed to send email";
        await prisma.$transaction([
          prisma.emailCampaignRecipient.update({
            where: { id: recipient.id },
            data: {
              status: "FAILED",
              templateIndex: bodyIdx,
              subjectUsed: renderedSubject,
              bodyUsed: renderedBody,
              errorMessage,
            },
          }),
          prisma.emailCampaign.update({
            where: { id: campaignId },
            data: { failedCount: { increment: 1 } },
          }),
        ]);
      }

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
          const ok = await interruptibleSleep(
            delaySec * 1000,
            state,
            campaignId
          );
          if (!ok) break;
        }
      }
    }

    const finalCampaign = await prisma.emailCampaign.findUnique({
      where: { id: campaignId },
      select: { status: true },
    });
    if (finalCampaign?.status === "RUNNING" && !state.abortRequested) {
      const remaining = await prisma.emailCampaignRecipient.count({
        where: { campaignId, status: "PENDING" },
      });
      if (remaining === 0) {
        await prisma.emailCampaign.update({
          where: { id: campaignId },
          data: {
            status: "COMPLETED",
            completedAt: new Date(),
          },
        });
      }
    }
  } catch (err) {
    console.error(`[EmailCampaignRunner] Error in ${campaignId}:`, err);
    await prisma.emailCampaign
      .update({
        where: { id: campaignId },
        data: { status: "FAILED" },
      })
      .catch(() => null);
  } finally {
    transporter?.close();
  }
}

export async function pauseEmailCampaign(
  campaignId: string,
  userId: string
): Promise<boolean> {
  const campaign = await prisma.emailCampaign.findFirst({
    where: { id: campaignId, userId },
  });
  if (!campaign) return false;

  const state = getEmailRunnerMap().get(campaignId);
  if (state) state.abortRequested = true;

  if (campaign.status === "RUNNING") {
    await prisma.emailCampaign.update({
      where: { id: campaignId },
      data: { status: "PAUSED" },
    });
  }
  return true;
}

export async function cancelEmailCampaign(
  campaignId: string,
  userId: string
): Promise<boolean> {
  const campaign = await prisma.emailCampaign.findFirst({
    where: { id: campaignId, userId },
  });
  if (!campaign) return false;

  const state = getEmailRunnerMap().get(campaignId);
  if (state) state.abortRequested = true;

  await prisma.emailCampaign.update({
    where: { id: campaignId },
    data: {
      status: "CANCELLED",
      completedAt: new Date(),
    },
  });
  return true;
}

export async function reconcileOrphanedEmailCampaigns(userId: string) {
  const running = await prisma.emailCampaign.findMany({
    where: { userId, status: "RUNNING" },
    select: { id: true },
  });
  const map = getEmailRunnerMap();
  for (const c of running) {
    if (!map.get(c.id)?.active) {
      await prisma.emailCampaign.update({
        where: { id: c.id },
        data: { status: "PAUSED" },
      });
    }
  }
}
