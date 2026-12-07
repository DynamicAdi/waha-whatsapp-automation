import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import {
  getRunnerLiveState,
  reconcileOrphanedCampaigns,
  startCampaignRunner,
} from "@/lib/campaign-runner";
import { normalizePhone } from "@/lib/phone";
import { getUserWahaCredentials } from "@/lib/waha";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await reconcileOrphanedCampaigns(user.userId);

  const campaigns = await prisma.campaign.findMany({
    where: { userId: user.userId },
    orderBy: { createdAt: "desc" },
    omit: { mediaData: true },
    include: {
      contactList: {
        select: { id: true, name: true, fileName: true, sourceType: true },
      },
    },
  });

  const enriched = campaigns.map((c) => ({
    ...c,
    liveState: getRunnerLiveState(c.id),
  }));

  return NextResponse.json({ campaigns: enriched });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const name =
      typeof body.name === "string" && body.name.trim()
        ? body.name.trim()
        : `Campaign ${new Date().toLocaleString()}`;
    const wahaSession =
      typeof body.wahaSession === "string" && body.wahaSession.trim()
        ? body.wahaSession.trim()
        : "default";

    const rawMessages: unknown[] = Array.isArray(body.messages)
      ? body.messages
      : [];
    const messages = rawMessages
      .filter((m): m is string => typeof m === "string")
      .map((m) => m.trim())
      .filter(Boolean);

    if (messages.length === 0) {
      return NextResponse.json(
        { error: "Provide at least one non-empty message template." },
        { status: 400 }
      );
    }

    const rotationMode =
      body.rotationMode === "RANDOM" ? "RANDOM" : "ROUND_ROBIN";
    const minDelaySec = Math.max(
      0,
      Math.min(3600, Number(body.minDelaySec ?? 8) || 0)
    );
    const maxDelaySec = Math.max(
      minDelaySec,
      Math.min(3600, Number(body.maxDelaySec ?? 18) || minDelaySec)
    );
    const batchSize = Math.max(0, Math.min(1000, Number(body.batchSize ?? 25) || 0));
    const batchPauseSec = Math.max(
      0,
      Math.min(7200, Number(body.batchPauseSec ?? 60) || 0)
    );
    const simulateTyping = body.simulateTyping !== false;
    const verifyNumber = body.verifyNumber === true;
    const linkPreview = body.linkPreview !== false;
    const mediaUrl =
      typeof body.mediaUrl === "string" && body.mediaUrl.trim()
        ? body.mediaUrl.trim()
        : null;
    const mediaData =
      typeof body.mediaData === "string" && body.mediaData.trim()
        ? body.mediaData.trim()
        : null;
    const mediaMimeType =
      typeof body.mediaMimeType === "string" && body.mediaMimeType.trim()
        ? body.mediaMimeType.trim()
        : null;
    const hasMedia = Boolean(mediaUrl || mediaData);
    const mediaType =
      hasMedia && (body.mediaType === "IMAGE" || body.mediaType === "FILE")
        ? body.mediaType
        : hasMedia
          ? "IMAGE"
          : null;
    const mediaFilename =
      typeof body.mediaFilename === "string" && body.mediaFilename.trim()
        ? body.mediaFilename.trim()
        : null;
    const skipPreviouslySentDays = Math.max(
      0,
      Math.min(3650, Number(body.skipPreviouslySentDays ?? 0) || 0)
    );
    const startNow = body.startNow !== false;

    const creds = await getUserWahaCredentials(user.userId);
    const countryCode =
      typeof body.defaultCountryCode === "string"
        ? body.defaultCountryCode
        : creds.defaultCountryCode;

    let contactListId: string | null =
      typeof body.contactListId === "string" && body.contactListId.trim()
        ? body.contactListId.trim()
        : null;

    const recipientsMap = new Map<
      string,
      {
        phone: string;
        name: string | null;
        variables: Prisma.InputJsonValue | undefined;
      }
    >();

    // Load from existing saved ContactList if selected
    if (contactListId) {
      const list = await prisma.contactList.findFirst({
        where: { id: contactListId, userId: user.userId },
        include: { contacts: true },
      });
      if (!list) {
        return NextResponse.json(
          { error: "Selected contact list was not found." },
          { status: 404 }
        );
      }
      for (const c of list.contacts) {
        if (!recipientsMap.has(c.phone)) {
          recipientsMap.set(c.phone, {
            phone: c.phone,
            name: c.name,
            variables:
              c.variables !== null && c.variables !== undefined
                ? (c.variables as Prisma.InputJsonValue)
                : undefined,
          });
        }
      }
    }

    // Merge inline CSV/manual recipients if provided
    const inlineContacts = Array.isArray(body.recipients) ? body.recipients : [];
    const contactEntriesForList: Array<{
      phone: string;
      name: string | null;
      variables: Prisma.InputJsonValue | undefined;
      source: string;
    }> = [];

    for (const item of inlineContacts) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const phone = normalizePhone(String(obj.phone ?? ""), countryCode);
      if (!phone) continue;

      const contactName =
        typeof obj.name === "string" && obj.name.trim()
          ? obj.name.trim()
          : null;
      const vars =
        obj.variables && typeof obj.variables === "object"
          ? (obj.variables as Prisma.InputJsonValue)
          : undefined;

      if (!recipientsMap.has(phone)) {
        recipientsMap.set(phone, {
          phone,
          name: contactName,
          variables: vars,
        });
      }

      contactEntriesForList.push({
        phone,
        name: contactName,
        variables: vars,
        source: obj.source === "MANUAL" ? "MANUAL" : "CSV",
      });
    }

    if (recipientsMap.size === 0) {
      return NextResponse.json(
        { error: "Add at least one valid phone number before launching." },
        { status: 400 }
      );
    }

    // Optionally persist inline upload/manual list to ContactList history
    if (!contactListId && body.saveContactList !== false && contactEntriesForList.length > 0) {
      const hasCsv = contactEntriesForList.some((c) => c.source === "CSV");
      const hasManual = contactEntriesForList.some((c) => c.source === "MANUAL");
      const sourceType =
        hasCsv && hasManual ? "MIXED" : hasCsv ? "CSV" : "MANUAL";

      const uniqueForList = Array.from(
        new Map(contactEntriesForList.map((c) => [c.phone, c])).values()
      );

      const savedList = await prisma.contactList.create({
        data: {
          userId: user.userId,
          name:
            typeof body.contactListName === "string" &&
            body.contactListName.trim()
              ? body.contactListName.trim()
              : `${name} — Audience`,
          sourceType,
          fileName:
            typeof body.csvFileName === "string" ? body.csvFileName : null,
          rawCsvHeader: Array.isArray(body.rawCsvHeader)
            ? (body.rawCsvHeader as Prisma.InputJsonValue)
            : undefined,
          totalContacts: uniqueForList.length,
          contacts: {
            create: uniqueForList,
          },
        },
      });
      contactListId = savedList.id;
    }

    const recipientsToCreate = Array.from(recipientsMap.values());
    const campaign = await prisma.campaign.create({
      data: {
        userId: user.userId,
        contactListId,
        name,
        wahaSession,
        status: "DRAFT",
        messages: messages as Prisma.InputJsonValue,
        rotationMode,
        minDelaySec,
        maxDelaySec,
        batchSize,
        batchPauseSec,
        simulateTyping,
        verifyNumber,
        linkPreview,
        mediaUrl,
        mediaData,
        mediaMimeType,
        mediaType,
        mediaFilename,
        skipPreviouslySentDays,
        totalCount: recipientsToCreate.length,
        recipients: {
          create: recipientsToCreate,
        },
      },
      omit: { mediaData: true },
      include: {
        contactList: {
          select: { id: true, name: true, fileName: true, sourceType: true },
        },
      },
    });

    if (startNow) {
      await startCampaignRunner(campaign.id, user.userId);
    }

    const updated = await prisma.campaign.findUnique({
      where: { id: campaign.id },
      omit: { mediaData: true },
      include: {
        contactList: {
          select: { id: true, name: true, fileName: true, sourceType: true },
        },
      },
    });

    return NextResponse.json(
      {
        campaign: {
          ...(updated ?? campaign),
          liveState: getRunnerLiveState(campaign.id),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[POST /api/campaigns]", err);
    return NextResponse.json(
      { error: "Failed to create campaign." },
      { status: 500 }
    );
  }
}
