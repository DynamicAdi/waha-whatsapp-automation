import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  cancelEmailCampaign,
  getEmailRunnerLiveState,
  pauseEmailCampaign,
  reconcileOrphanedEmailCampaigns,
  startEmailCampaignRunner,
} from "@/lib/email-campaign-runner";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;

  await reconcileOrphanedEmailCampaigns(user.userId);

  const campaign = await prisma.emailCampaign.findFirst({
    where: { id, userId: user.userId },
    omit: { attachmentData: true },
    include: {
      contactList: {
        select: { id: true, name: true, fileName: true, sourceType: true },
      },
      recipients: {
        orderBy: { createdAt: "asc" },
        take: 1000,
      },
    },
  });

  if (!campaign) {
    return NextResponse.json(
      { error: "Email campaign not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    campaign: {
      ...campaign,
      liveState: getEmailRunnerLiveState(campaign.id),
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;

  try {
    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";

    const existing = await prisma.emailCampaign.findFirst({
      where: { id, userId: user.userId },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Email campaign not found." },
        { status: 404 }
      );
    }

    switch (action) {
      case "start":
      case "resume": {
        const res = await startEmailCampaignRunner(id, user.userId);
        if (!res.started) {
          return NextResponse.json({ error: res.message }, { status: 400 });
        }
        break;
      }
      case "pause": {
        await pauseEmailCampaign(id, user.userId);
        break;
      }
      case "cancel": {
        await cancelEmailCampaign(id, user.userId);
        break;
      }
      case "retry_failed": {
        if (existing.status === "RUNNING") {
          return NextResponse.json(
            { error: "Pause the campaign before retrying failed emails." },
            { status: 400 }
          );
        }
        const failedReset = await prisma.emailCampaignRecipient.updateMany({
          where: { campaignId: id, status: "FAILED" },
          data: { status: "PENDING", errorMessage: null },
        });
        if (failedReset.count === 0) {
          return NextResponse.json(
            { error: "No failed email recipients to retry." },
            { status: 400 }
          );
        }
        await prisma.emailCampaign.update({
          where: { id },
          data: {
            failedCount: 0,
            status: "PAUSED",
            completedAt: null,
          },
        });
        await startEmailCampaignRunner(id, user.userId);
        break;
      }
      default:
        return NextResponse.json(
          { error: `Unknown campaign action: ${action}` },
          { status: 400 }
        );
    }

    const updated = await prisma.emailCampaign.findUnique({
      where: { id },
      omit: { attachmentData: true },
      include: {
        contactList: {
          select: { id: true, name: true, fileName: true, sourceType: true },
        },
        recipients: {
          orderBy: { createdAt: "asc" },
          take: 1000,
        },
      },
    });

    return NextResponse.json({
      campaign: updated
        ? { ...updated, liveState: getEmailRunnerLiveState(id) }
        : null,
    });
  } catch (err) {
    console.error("[PATCH /api/email-campaigns/[id]]", err);
    return NextResponse.json(
      { error: "Failed to update email campaign." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;

  const existing = await prisma.emailCampaign.findFirst({
    where: { id, userId: user.userId },
  });
  if (!existing) {
    return NextResponse.json(
      { error: "Email campaign not found." },
      { status: 404 }
    );
  }

  await cancelEmailCampaign(id, user.userId);
  await prisma.emailCampaign.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
