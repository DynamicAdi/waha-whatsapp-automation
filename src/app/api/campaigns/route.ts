import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import {
  getRunnerLiveState,
  reconcileOrphanedCampaigns,
  startCampaignRunner,
} from "@/lib/campaign-runner";
import { normalizePhone } from "@/lib/phone";
import {
  containsUrl,
  DELAY_PRESETS,
  FAST_PRESET_MIN_AGE_DAYS,
  getSessionWarmupInfo,
  type SkipMode,
} from "@/lib/safety";
import { ensureSessionRecord } from "@/lib/session-sync";
import { getUserWahaCredentials } from "@/lib/waha";

function parseSkipMode(rawMode: unknown, legacyDays: number): SkipMode {
  if (
    rawMode === "OFF" ||
    rawMode === "THIS_CAMPAIGN" ||
    rawMode === "LAST_7_DAYS" ||
    rawMode === "LAST_30_DAYS" ||
    rawMode === "EVER"
  ) {
    return rawMode;
  }
  if (legacyDays > 0) {
    return legacyDays <= 7
      ? "LAST_7_DAYS"
      : legacyDays <= 30
        ? "LAST_30_DAYS"
        : "EVER";
  }
  return "LAST_30_DAYS";
}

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

    const sessionsPool: string[] = Array.isArray(body.sessions)
      ? body.sessions
          .filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)
          .map((s: string) => s.trim())
      : [wahaSession];
    const uniqueSessions = Array.from(
      new Set(sessionsPool.length > 0 ? sessionsPool : [wahaSession])
    );

    const loadSpreadMode =
      body.loadSpreadMode === "ROUND_ROBIN" ||
      body.loadSpreadMode === "WEIGHTED_AGE"
        ? body.loadSpreadMode
        : uniqueSessions.length > 1
          ? "ROUND_ROBIN"
          : "SINGLE";

    const provider = body.provider === "CLOUD_API" ? "CLOUD_API" : "WAHA";
    const cloudTemplateName =
      typeof body.cloudTemplateName === "string" && body.cloudTemplateName.trim()
        ? body.cloudTemplateName.trim()
        : null;
    const cloudTemplateLang =
      typeof body.cloudTemplateLang === "string" && body.cloudTemplateLang.trim()
        ? body.cloudTemplateLang.trim()
        : "en_US";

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

    const balanced = DELAY_PRESETS.find((p) => p.id === "balanced")!;
    const minDelaySec = Math.max(
      0,
      Math.min(3600, Number(body.minDelaySec ?? balanced.minDelaySec) || 0)
    );
    const maxDelaySec = Math.max(
      minDelaySec,
      Math.min(3600, Number(body.maxDelaySec ?? balanced.maxDelaySec) || minDelaySec)
    );
    const batchSize = Math.max(
      0,
      Math.min(1000, Number(body.batchSize ?? balanced.batchSize) || 0)
    );
    const batchPauseSec = Math.max(
      0,
      Math.min(7200, Number(body.batchPauseSec ?? balanced.batchPauseSec) || 0)
    );
    const batchPauseMaxSec = Math.max(
      batchPauseSec,
      Math.min(7200, Number(body.batchPauseMaxSec ?? balanced.batchPauseMaxSec) || batchPauseSec)
    );

    const matchedPreset = DELAY_PRESETS.find(
      (p) =>
        p.minDelaySec === minDelaySec &&
        p.maxDelaySec === maxDelaySec &&
        p.batchSize === batchSize &&
        p.batchPauseSec === batchPauseSec
    );
    const presetName =
      typeof body.presetName === "string" && body.presetName.trim()
        ? body.presetName.trim()
        : matchedPreset?.id ?? "custom";

    const simulateTyping = body.simulateTyping !== false;
    const verifyNumber = body.verifyNumber !== false; // default ON
    const linkPreview = body.linkPreview === true; // default OFF
    const blockLinksFirst = body.blockLinksFirst !== false; // default ON
    const allowLinksAfterReply = body.allowLinksAfterReply === true;
    const appendOptOut = body.appendOptOut !== false; // default ON
    const optOutText =
      typeof body.optOutText === "string" && body.optOutText.trim()
        ? body.optOutText.trim()
        : "Reply STOP to opt out.";
    const maxConsecutiveFailures = Math.max(
      1,
      Math.min(50, Number(body.maxConsecutiveFailures ?? 5) || 5)
    );
    const maxFailureRatePct = Math.max(
      5,
      Math.min(100, Number(body.maxFailureRatePct ?? 30) || 30)
    );
    const respectContactTimezone = body.respectContactTimezone === true;

    const legacyDays = Number(body.skipPreviouslySentDays ?? 30) || 0;
    const skipMode = parseSkipMode(body.skipMode, legacyDays);
    const skipPreviouslySentDays =
      skipMode === "OFF"
        ? 0
        : skipMode === "LAST_7_DAYS"
          ? 7
          : skipMode === "LAST_30_DAYS"
            ? 30
            : 3650;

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

    const startNow = body.startNow !== false;

    // Server-side safety enforcement before launching
    if (provider !== "CLOUD_API") {
      for (const sName of uniqueSessions) {
        const sRow = await ensureSessionRecord(user.userId, sName);
        const warmup = getSessionWarmupInfo({
          connectedAt: sRow.connectedAt,
          dailyCap: sRow.dailyCap,
          warmupOverride: sRow.warmupOverride,
          status: sRow.status,
          restrictedUntil: sRow.restrictedUntil,
          recoveryUntil: sRow.recoveryUntil,
        });

        if (warmup.isRestricted) {
          return NextResponse.json(
            {
              error: `Session "${sName}" is in Restriction Recovery Mode until ${sRow.restrictedUntil?.toLocaleDateString() ?? "further notice"}.`,
            },
            { status: 400 }
          );
        }

        if ((presetName === "fast" || minDelaySec < 30) && !warmup.fastAllowed) {
          return NextResponse.json(
            {
              error: `Fast preset (<30s delay) is blocked for session "${sName}" (${warmup.ageDays} days old). Numbers must be at least ${FAST_PRESET_MIN_AGE_DAYS} days old.`,
            },
            { status: 400 }
          );
        }

        if (startNow && warmup.effectiveCap <= 0) {
          return NextResponse.json(
            {
              error: `Session "${sName}" is in Days 1–3 warm-up (0 campaign messages/day). Wait until Day 4 or confirm warm-up override in WAHA Numbers.`,
            },
            { status: 400 }
          );
        }
      }
    }

    if (
      startNow &&
      blockLinksFirst &&
      !allowLinksAfterReply &&
      messages.some((m) => containsUrl(m))
    ) {
      return NextResponse.json(
        {
          error:
            "Message contains a URL while 'Block links in first message' is enabled. Remove the link or change link handling settings.",
        },
        { status: 400 }
      );
    }

    const creds = await getUserWahaCredentials(user.userId);
    const countryCode =
      typeof body.defaultCountryCode === "string"
        ? body.defaultCountryCode
        : creds.defaultCountryCode;

    let contactListId: string | null =
      typeof body.contactListId === "string" && body.contactListId.trim()
        ? body.contactListId.trim()
        : null;

    const filterTag =
      typeof body.filterTag === "string" && body.filterTag.trim()
        ? body.filterTag.trim().toLowerCase()
        : null;

    const recipientsMap = new Map<
      string,
      {
        phone: string;
        name: string | null;
        variables: Prisma.InputJsonValue | undefined;
      }
    >();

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
        if (filterTag) {
          const tagsArr = Array.isArray(c.tags)
            ? c.tags.map((t) => String(t).toLowerCase())
            : [];
          if (!tagsArr.includes(filterTag)) continue;
        }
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

    const inlineContacts = Array.isArray(body.recipients) ? body.recipients : [];
    const contactEntriesForList: Array<{
      phone: string;
      name: string | null;
      variables: Prisma.InputJsonValue | undefined;
      tags: Prisma.InputJsonValue | undefined;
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
      const tags = Array.isArray(obj.tags)
        ? (obj.tags.filter((t): t is string => typeof t === "string") as Prisma.InputJsonValue)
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
        tags,
        source: obj.source === "MANUAL" ? "MANUAL" : "CSV",
      });
    }

    if (recipientsMap.size === 0) {
      return NextResponse.json(
        { error: "Add at least one valid phone number before launching." },
        { status: 400 }
      );
    }

    if (
      !contactListId &&
      body.saveContactList !== false &&
      contactEntriesForList.length > 0
    ) {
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
        wahaSession: uniqueSessions[0],
        sessions: uniqueSessions as Prisma.InputJsonValue,
        loadSpreadMode,
        provider,
        cloudTemplateName,
        cloudTemplateLang,
        status: "DRAFT",
        messages: messages as Prisma.InputJsonValue,
        rotationMode,
        presetName,
        minDelaySec,
        maxDelaySec,
        batchSize,
        batchPauseSec,
        batchPauseMaxSec,
        simulateTyping,
        verifyNumber,
        linkPreview,
        blockLinksFirst,
        allowLinksAfterReply,
        appendOptOut,
        optOutText,
        skipMode,
        maxConsecutiveFailures,
        maxFailureRatePct,
        respectContactTimezone,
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

    await recordAuditLog({
      userId: user.userId,
      action: "CAMPAIGN_CREATE",
      entityType: "Campaign",
      entityId: campaign.id,
      sessionName: uniqueSessions.join(","),
      details: {
        name,
        totalCount: recipientsToCreate.length,
        presetName,
        verifyNumber,
        skipMode,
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
