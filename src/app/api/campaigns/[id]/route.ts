import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  cancelCampaign,
  getRunnerLiveState,
  pauseCampaign,
  reconcileOrphanedCampaigns,
  startCampaignRunner,
} from "@/lib/campaign-runner";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const url = new URL(request.url);
  const includeMedia = url.searchParams.get("includeMedia") === "1";
  const recipientStatusParam = url.searchParams.get("recipientStatus");
  const validStatusFilter =
    recipientStatusParam === "PENDING" ||
    recipientStatusParam === "SENT" ||
    recipientStatusParam === "FAILED" ||
    recipientStatusParam === "SKIPPED"
      ? recipientStatusParam
      : undefined;

  await reconcileOrphanedCampaigns(user.userId);

  const campaign = await prisma.campaign.findFirst({
    where: { id, userId: user.userId },
    ...(includeMedia ? {} : { omit: { mediaData: true } }),
    include: {
      contactList: {
        select: { id: true, name: true, fileName: true, sourceType: true },
      },
      recipients: {
        ...(validStatusFilter ? { where: { status: validStatusFilter } } : {}),
        orderBy: { createdAt: "asc" },
        ...(validStatusFilter ? {} : { take: 1000 }),
      },
    },
  });

  if (!campaign) {
    return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  }

  return NextResponse.json({
    campaign: {
      ...campaign,
      liveState: getRunnerLiveState(campaign.id),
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

    const existing = await prisma.campaign.findFirst({
      where: { id, userId: user.userId },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Campaign not found." },
        { status: 404 }
      );
    }

    switch (action) {
      case "start":
      case "resume": {
        const res = await startCampaignRunner(id, user.userId, {
          bypassWarmup: body.confirmWarnings !== false,
        });
        if (!res.started) {
          return NextResponse.json({ error: res.message }, { status: 400 });
        }
        break;
      }
      case "pause": {
        await pauseCampaign(id, user.userId);
        break;
      }
      case "cancel": {
        await cancelCampaign(id, user.userId);
        break;
      }
      case "retry_failed": {
        if (existing.status === "RUNNING") {
          return NextResponse.json(
            { error: "Pause the campaign before retrying failed numbers." },
            { status: 400 }
          );
        }
        const failedReset = await prisma.campaignRecipient.updateMany({
          where: { campaignId: id, status: "FAILED" },
          data: { status: "PENDING", errorMessage: null },
        });
        if (failedReset.count === 0) {
          return NextResponse.json(
            { error: "No failed recipients to retry." },
            { status: 400 }
          );
        }
        await prisma.campaign.update({
          where: { id },
          data: {
            failedCount: 0,
            status: "PAUSED",
            pauseReason: null,
            pauseType: null,
            autoResumeAt: null,
            completedAt: null,
          },
        });
        const res = await startCampaignRunner(id, user.userId);
        if (!res.started) {
          return NextResponse.json({ error: res.message }, { status: 400 });
        }
        break;
      }
      default:
        return NextResponse.json(
          { error: `Unknown campaign action: ${action}` },
          { status: 400 }
        );
    }

    const updated = await prisma.campaign.findUnique({
      where: { id },
      omit: { mediaData: true },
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
        ? { ...updated, liveState: getRunnerLiveState(id) }
        : null,
    });
  } catch (err) {
    console.error("[PATCH /api/campaigns/[id]]", err);
    return NextResponse.json(
      { error: "Failed to update campaign." },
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

  const existing = await prisma.campaign.findFirst({
    where: { id, userId: user.userId },
  });
  if (!existing) {
    return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  }

  await cancelCampaign(id, user.userId);
  await prisma.campaign.delete({ where: { id } });

  return NextResponse.json({ ok: true });
}
