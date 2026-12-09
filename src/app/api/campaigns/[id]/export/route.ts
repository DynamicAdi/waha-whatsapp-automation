import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

function csvEscape(val: unknown): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;

  const campaign = await prisma.campaign.findFirst({
    where: { id, userId: user.userId },
    include: {
      recipients: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!campaign) {
    return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  }

  const header = [
    "phone",
    "name",
    "assigned_session",
    "status",
    "skip_reason",
    "template_index",
    "message_used",
    "waha_message_id",
    "error_message",
    "sent_at",
    "delivered_at",
    "read_at",
    "replied_at",
    "reply_text",
    "opted_out_at",
  ].join(",");

  const rows = campaign.recipients.map((r) =>
    [
      csvEscape(r.phone),
      csvEscape(r.name),
      csvEscape(r.assignedSession || campaign.wahaSession),
      csvEscape(r.status),
      csvEscape(r.skipReason),
      csvEscape(r.templateIndex !== null ? r.templateIndex + 1 : ""),
      csvEscape(r.messageUsed),
      csvEscape(r.wahaMessageId),
      csvEscape(r.errorMessage),
      csvEscape(r.sentAt ? r.sentAt.toISOString() : ""),
      csvEscape(r.deliveredAt ? r.deliveredAt.toISOString() : ""),
      csvEscape(r.readAt ? r.readAt.toISOString() : ""),
      csvEscape(r.repliedAt ? r.repliedAt.toISOString() : ""),
      csvEscape(r.replyText),
      csvEscape(r.optedOutAt ? r.optedOutAt.toISOString() : ""),
    ].join(",")
  );

  const csv = [header, ...rows].join("\n");
  const safeName = campaign.name.replace(/[^a-zA-Z0-9_-]/g, "_");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}-report.csv"`,
    },
  });
}
