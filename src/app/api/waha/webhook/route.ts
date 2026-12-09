import { NextResponse } from "next/server";
import { createNotificationAlert, recordAuditLog } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { matchesOptOutKeyword } from "@/lib/safety";
import { getUserWahaCredentials, sendText } from "@/lib/waha";

function extractDigitsFromChatId(raw?: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (
    trimmed.endsWith("@g.us") ||
    trimmed.includes("broadcast") ||
    trimmed.endsWith("@newsletter")
  ) {
    return null;
  }
  const beforeAt = trimmed.split("@")[0] ?? "";
  const digits = beforeAt.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
}

async function resolveTargetUsers(sessionName: string) {
  const sessionOwners = await prisma.wahaSession.findMany({
    where: { sessionName },
    select: { userId: true },
  });
  if (sessionOwners.length > 0) {
    return sessionOwners.map((s) => s.userId);
  }
  const configs = await prisma.wahaConfig.findMany({
    select: { userId: true },
  });
  return configs.map((c) => c.userId);
}

export async function GET() {
  return NextResponse.json({ ok: true, endpoint: "waha-webhook" });
}

export async function POST(request: Request) {
  try {
    const url = new URL(request.url);
    const querySecret = url.searchParams.get("secret") || "";
    const headerSecret = request.headers.get("x-webhook-secret") || "";
    const providedSecret = headerSecret || querySecret;

    const body = (await request.json().catch(() => null)) as {
      event?: string;
      session?: string;
      payload?: Record<string, unknown>;
    } | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
    }

    const event = typeof body.event === "string" ? body.event : "";
    const sessionName =
      typeof body.session === "string" && body.session.trim()
        ? body.session.trim()
        : "default";
    const payload =
      body.payload && typeof body.payload === "object" ? body.payload : {};

    const userIds = await resolveTargetUsers(sessionName);
    if (userIds.length === 0) {
      return NextResponse.json({ ok: true, ignored: "No configured users" });
    }

    for (const userId of userIds) {
      const cfg = await prisma.wahaConfig.findUnique({
        where: { userId },
        select: {
          webhookSecret: true,
          optOutKeywords: true,
          optOutReplyMessage: true,
        },
      });

      if (
        cfg?.webhookSecret &&
        cfg.webhookSecret.trim() &&
        cfg.webhookSecret.trim() !== providedSecret
      ) {
        continue;
      }

      // 1. Incoming message -> Opt-out & Reply Detection
      if (event === "message" || event === "message.any") {
        if (payload.fromMe === true) continue;

        const dataObj =
          payload._data && typeof payload._data === "object"
            ? (payload._data as Record<string, unknown>)
            : null;
        const keyObj =
          dataObj?.key && typeof dataObj.key === "object"
            ? (dataObj.key as Record<string, unknown>)
            : null;

        const senderDigits =
          extractDigitsFromChatId(keyObj?.remoteJidAlt) ??
          extractDigitsFromChatId(payload.from) ??
          extractDigitsFromChatId(payload.author);

        if (!senderDigits) continue;

        const rawText =
          typeof payload.body === "string"
            ? payload.body
            : typeof payload.text === "string"
              ? payload.text
              : typeof payload.caption === "string"
                ? payload.caption
                : "";
        const text = rawText.trim();
        const now = new Date();

        const keywords =
          cfg?.optOutKeywords || "STOP,UNSUBSCRIBE,NOT INTERESTED";
        const isOptOut = text ? matchesOptOutKeyword(text, keywords) : false;

        if (isOptOut) {
          await prisma.doNotContact.upsert({
            where: { userId_number: { userId, number: senderDigits } },
            update: {
              sessionName,
              reason: "OPT_OUT",
              sourceText: text.slice(0, 500),
            },
            create: {
              userId,
              number: senderDigits,
              sessionName,
              reason: "OPT_OUT",
              sourceText: text.slice(0, 500),
            },
          });

          // Mark pending recipients in active campaigns as SKIPPED & increment optedOutCount
          const pendingRecs = await prisma.campaignRecipient.findMany({
            where: {
              phone: senderDigits,
              status: "PENDING",
              campaign: { userId, status: { in: ["DRAFT", "RUNNING", "PAUSED"] } },
            },
            select: { id: true, campaignId: true },
          });

          for (const pr of pendingRecs) {
            await prisma.$transaction([
              prisma.campaignRecipient.update({
                where: { id: pr.id },
                data: {
                  status: "SKIPPED",
                  skipReason: "DO_NOT_CONTACT",
                  optedOutAt: now,
                  errorMessage: "Opted out via reply",
                },
              }),
              prisma.campaign.update({
                where: { id: pr.campaignId },
                data: {
                  skippedCount: { increment: 1 },
                  optedOutCount: { increment: 1 },
                },
              }),
            ]);
          }

          // Mark latest sent recipient as opted out if not already counted
          const latestSent = await prisma.campaignRecipient.findFirst({
            where: {
              phone: senderDigits,
              status: "SENT",
              optedOutAt: null,
              campaign: { userId },
            },
            orderBy: { sentAt: "desc" },
            select: { id: true, campaignId: true },
          });
          if (latestSent) {
            await prisma.$transaction([
              prisma.campaignRecipient.update({
                where: { id: latestSent.id },
                data: { optedOutAt: now },
              }),
              prisma.campaign.update({
                where: { id: latestSent.campaignId },
                data: { optedOutCount: { increment: 1 } },
              }),
            ]);
          }

          await prisma.messageLog.updateMany({
            where: {
              userId,
              contactNumber: senderDigits,
              optedOutAt: null,
            },
            data: { optedOutAt: now },
          });

          await recordAuditLog({
            userId,
            action: "OPT_OUT",
            sessionName,
            contactNumber: senderDigits,
            details: { text: text.slice(0, 200) },
          });

          await createNotificationAlert({
            userId,
            type: "OPT_OUT",
            title: `Opt-out from +${senderDigits}`,
            message: `Added +${senderDigits} to Do Not Contact (replied: "${text.slice(0, 100)}").`,
            sessionName,
            contactNumber: senderDigits,
          });

          if (cfg?.optOutReplyMessage?.trim() && typeof payload.from === "string") {
            const creds = await getUserWahaCredentials(userId);
            await sendText(
              creds,
              sessionName,
              payload.from,
              cfg.optOutReplyMessage.trim(),
              false
            ).catch(() => null);
          }

          continue;
        }

        // Reply Detection (non-opt-out incoming message)
        const latestSentRecipient = await prisma.campaignRecipient.findFirst({
          where: {
            phone: senderDigits,
            status: "SENT",
            campaign: { userId },
          },
          orderBy: { sentAt: "desc" },
          select: {
            id: true,
            campaignId: true,
            repliedAt: true,
            campaign: { select: { name: true } },
          },
        });

        if (latestSentRecipient) {
          const isFirstReplyForRec = !latestSentRecipient.repliedAt;
          await prisma.campaignRecipient.update({
            where: { id: latestSentRecipient.id },
            data: {
              repliedAt: latestSentRecipient.repliedAt ?? now,
              replyText: text.slice(0, 1000) || "(media/non-text reply)",
            },
          });

          if (isFirstReplyForRec) {
            await prisma.campaign.update({
              where: { id: latestSentRecipient.campaignId },
              data: { repliedCount: { increment: 1 } },
            });
          }

          // Stop any further automated messages to this contact in active campaigns
          const furtherPending = await prisma.campaignRecipient.findMany({
            where: {
              phone: senderDigits,
              status: "PENDING",
              campaign: {
                userId,
                status: { in: ["RUNNING", "PAUSED"] },
              },
            },
            select: { id: true, campaignId: true },
          });
          for (const fp of furtherPending) {
            await prisma.$transaction([
              prisma.campaignRecipient.update({
                where: { id: fp.id },
                data: {
                  status: "SKIPPED",
                  skipReason: "REPLIED",
                  errorMessage: "Contact replied — automation stopped",
                },
              }),
              prisma.campaign.update({
                where: { id: fp.campaignId },
                data: { skippedCount: { increment: 1 } },
              }),
            ]);
          }
        }

        // Update latest MessageLog
        const latestLog = await prisma.messageLog.findFirst({
          where: {
            userId,
            contactNumber: senderDigits,
            status: { in: ["SENT", "DELIVERED", "READ"] },
          },
          orderBy: { sentAt: "desc" },
          select: { id: true },
        });
        if (latestLog) {
          await prisma.messageLog.update({
            where: { id: latestLog.id },
            data: {
              repliedAt: now,
              replyText: text.slice(0, 1000) || "(media/non-text reply)",
            },
          });
        }

        await recordAuditLog({
          userId,
          action: "REPLY",
          sessionName,
          contactNumber: senderDigits,
          entityType: latestSentRecipient ? "Campaign" : undefined,
          entityId: latestSentRecipient?.campaignId,
          details: { text: text.slice(0, 200) },
        });

        await createNotificationAlert({
          userId,
          type: "REPLY",
          title: `Reply from +${senderDigits}`,
          message: text
            ? `"${text.slice(0, 160)}"`
            : "Received a media/voice reply.",
          sessionName,
          contactNumber: senderDigits,
          campaignId: latestSentRecipient?.campaignId,
        });
      }

      // 2. Delivery & Read receipts (message.ack)
      if (event === "message.ack") {
        const msgId =
          typeof payload.id === "string" ? payload.id : null;
        const ackVal = payload.ack;
        const ackName =
          typeof payload.ackName === "string"
            ? payload.ackName.toUpperCase()
            : "";

        if (!msgId) continue;

        const isRead =
          (typeof ackVal === "number" && ackVal >= 3 && ackVal >= 4) ||
          ackVal === 4 ||
          ackName === "READ" ||
          ackName === "PLAYED";
        const isDelivered =
          isRead ||
          ackVal === 3 ||
          ackName === "DEVICE" ||
          ackName === "DELIVERY";

        if (!isDelivered && !isRead) continue;
        const now = new Date();

        const rec = await prisma.campaignRecipient.findFirst({
          where: {
            wahaMessageId: msgId,
            campaign: { userId },
          },
          select: {
            id: true,
            campaignId: true,
            deliveredAt: true,
            readAt: true,
          },
        });

        if (rec) {
          const updateData: { deliveredAt?: Date; readAt?: Date } = {};
          const campaignInc: {
            deliveredCount?: { increment: number };
            readCount?: { increment: number };
          } = {};

          if (isDelivered && !rec.deliveredAt) {
            updateData.deliveredAt = now;
            campaignInc.deliveredCount = { increment: 1 };
          }
          if (isRead && !rec.readAt) {
            updateData.readAt = now;
            campaignInc.readCount = { increment: 1 };
          }

          if (Object.keys(updateData).length > 0) {
            await prisma.$transaction([
              prisma.campaignRecipient.update({
                where: { id: rec.id },
                data: updateData,
              }),
              prisma.campaign.update({
                where: { id: rec.campaignId },
                data: campaignInc,
              }),
            ]);
          }
        }

        await prisma.messageLog.updateMany({
          where: { userId, wahaMessageId: msgId },
          data: {
            ...(isRead ? { status: "READ", readAt: now, deliveredAt: now } : {}),
            ...(!isRead && isDelivered
              ? { status: "DELIVERED", deliveredAt: now }
              : {}),
          },
        });
      }

      // 3. Session status transitions (session.status)
      if (event === "session.status") {
        const nextStatus =
          typeof payload.status === "string" ? payload.status : "";
        if (!nextStatus) continue;

        await prisma.wahaSession.updateMany({
          where: { userId, sessionName, status: { not: "RESTRICTED" } },
          data: { status: nextStatus, lastCheckedAt: new Date() },
        });

        if (nextStatus !== "WORKING") {
          const paused = await prisma.campaign.updateMany({
            where: {
              userId,
              wahaSession: sessionName,
              status: "RUNNING",
              provider: "WAHA",
            },
            data: {
              status: "PAUSED",
              pauseType: "FAILURE_STOP",
              pauseReason: `Auto-stopped via webhook: session "${sessionName}" status changed to ${nextStatus}.`,
              autoResumeAt: null,
            },
          });

          if (paused.count > 0) {
            await createNotificationAlert({
              userId,
              type: "SESSION_DOWN",
              title: `Session "${sessionName}" changed to ${nextStatus}`,
              message: `Auto-paused ${paused.count} active campaign(s) because session status is ${nextStatus}.`,
              sessionName,
              dispatchExternal: true,
            });
          }

          await recordAuditLog({
            userId,
            action: "SESSION_CHANGE",
            sessionName,
            details: { status: nextStatus, pausedCampaigns: paused.count },
          });
        }
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[POST /api/waha/webhook]", err);
    return NextResponse.json(
      { error: "Webhook processing error" },
      { status: 500 }
    );
  }
}
