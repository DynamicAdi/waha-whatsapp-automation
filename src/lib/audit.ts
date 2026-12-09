import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { createSmtpTransporter, getUserSmtpConfig } from "@/lib/mailer";

export type AuditAction =
  | "SEND"
  | "SKIP"
  | "FAIL"
  | "PAUSE"
  | "RESUME"
  | "KILL_SWITCH"
  | "OPT_OUT"
  | "REPLY"
  | "SESSION_CHANGE"
  | "SETTING_CHANGE"
  | "CAMPAIGN_CREATE";

export async function recordAuditLog(input: {
  userId: string;
  action: AuditAction;
  entityType?: string;
  entityId?: string;
  sessionName?: string;
  contactNumber?: string;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        userId: input.userId,
        action: input.action,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        sessionName: input.sessionName ?? null,
        contactNumber: input.contactNumber ?? null,
        details: input.details
          ? (input.details as Prisma.InputJsonValue)
          : undefined,
      },
    });
  } catch (err) {
    console.error("[AuditLog] Failed to record audit log:", err);
  }
}

export type AlertType =
  | "REPLY"
  | "OPT_OUT"
  | "SESSION_DOWN"
  | "AUTO_STOP"
  | "DAILY_CAP";

export async function createNotificationAlert(input: {
  userId: string;
  type: AlertType;
  title: string;
  message: string;
  sessionName?: string;
  contactNumber?: string;
  campaignId?: string;
  dispatchExternal?: boolean;
}): Promise<void> {
  try {
    await prisma.notificationAlert.create({
      data: {
        userId: input.userId,
        type: input.type,
        title: input.title,
        message: input.message,
        sessionName: input.sessionName ?? null,
        contactNumber: input.contactNumber ?? null,
        campaignId: input.campaignId ?? null,
      },
    });

    if (input.dispatchExternal) {
      void dispatchExternalAlert(input.userId, input.title, input.message);
    }
  } catch (err) {
    console.error("[NotificationAlert] Failed to create alert:", err);
  }
}

async function dispatchExternalAlert(
  userId: string,
  title: string,
  message: string
): Promise<void> {
  try {
    const cfg = await prisma.wahaConfig.findUnique({
      where: { userId },
      select: {
        alertEmail: true,
        telegramBotToken: true,
        telegramChatId: true,
      },
    });
    if (!cfg) return;

    if (cfg.telegramBotToken?.trim() && cfg.telegramChatId?.trim()) {
      const url = `https://api.telegram.org/bot${encodeURIComponent(
        cfg.telegramBotToken.trim()
      )}/sendMessage`;
      await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: cfg.telegramChatId.trim(),
          text: `*${title}*\n${message}`,
          parse_mode: "Markdown",
        }),
      }).catch(() => null);
    }

    if (cfg.alertEmail?.trim()) {
      const smtp = await getUserSmtpConfig(userId);
      if (smtp.configured) {
        const transporter = createSmtpTransporter(smtp, false);
        await transporter
          .sendMail({
            from: smtp.fromName
              ? `"${smtp.fromName}" <${smtp.fromEmail}>`
              : smtp.fromEmail,
            to: cfg.alertEmail.trim(),
            subject: `[AriWa Alert] ${title}`,
            text: `${title}\n\n${message}`,
          })
          .catch(() => null);
      }
    }
  } catch {
    // External alert delivery is best-effort
  }
}
