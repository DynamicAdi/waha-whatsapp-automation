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

  const campaign = await prisma.emailCampaign.findFirst({
    where: { id, userId: user.userId },
    include: {
      recipients: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!campaign) {
    return NextResponse.json(
      { error: "Email campaign not found." },
      { status: 404 }
    );
  }

  const header = [
    "email",
    "name",
    "status",
    "template_index",
    "subject_used",
    "body_used",
    "message_id",
    "error_message",
    "sent_at",
  ].join(",");

  const rows = campaign.recipients.map((r) =>
    [
      csvEscape(r.email),
      csvEscape(r.name),
      csvEscape(r.status),
      csvEscape(r.templateIndex !== null ? r.templateIndex + 1 : ""),
      csvEscape(r.subjectUsed),
      csvEscape(r.bodyUsed),
      csvEscape(r.messageId),
      csvEscape(r.errorMessage),
      csvEscape(r.sentAt ? r.sentAt.toISOString() : ""),
    ].join(",")
  );

  const csv = [header, ...rows].join("\n");
  const safeName = campaign.name.replace(/[^a-zA-Z0-9_-]/g, "_");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeName}-email-report.csv"`,
    },
  });
}
