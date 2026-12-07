import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { normalizeEmail } from "@/lib/email";
import {
  getEmailRunnerLiveState,
  reconcileOrphanedEmailCampaigns,
  startEmailCampaignRunner,
} from "@/lib/email-campaign-runner";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await reconcileOrphanedEmailCampaigns(user.userId);

  const campaigns = await prisma.emailCampaign.findMany({
    where: { userId: user.userId },
    orderBy: { createdAt: "desc" },
    omit: { attachmentData: true },
    include: {
      contactList: {
        select: { id: true, name: true, fileName: true, sourceType: true },
      },
    },
  });

  const enriched = campaigns.map((c) => ({
    ...c,
    liveState: getEmailRunnerLiveState(c.id),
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
        : `Email Blast ${new Date().toLocaleString()}`;

    const rawSubjects: unknown[] = Array.isArray(body.subjects)
      ? body.subjects
      : [];
    const subjects = rawSubjects
      .filter((s): s is string => typeof s === "string")
      .map((s) => s.trim())
      .filter(Boolean);

    const rawBodies: unknown[] = Array.isArray(body.bodies) ? body.bodies : [];
    const bodies = rawBodies
      .filter((b): b is string => typeof b === "string")
      .map((b) => b.trim())
      .filter(Boolean);

    if (subjects.length === 0 || bodies.length === 0) {
      return NextResponse.json(
        { error: "Provide at least one subject line and one email body." },
        { status: 400 }
      );
    }

    const contentType =
      body.contentType === "TEXT" || body.contentType === "HTML"
        ? body.contentType
        : "MIXED";
    const rotationMode =
      body.rotationMode === "RANDOM" ? "RANDOM" : "ROUND_ROBIN";
    const minDelaySec = Math.max(
      0,
      Math.min(3600, Number(body.minDelaySec ?? 12) || 0)
    );
    const maxDelaySec = Math.max(
      minDelaySec,
      Math.min(3600, Number(body.maxDelaySec ?? 28) || minDelaySec)
    );
    const batchSize = Math.max(
      0,
      Math.min(1000, Number(body.batchSize ?? 20) || 0)
    );
    const batchPauseSec = Math.max(
      0,
      Math.min(7200, Number(body.batchPauseSec ?? 90) || 0)
    );
    const verifyMx = body.verifyMx !== false;
    const includeUnsubscribe = body.includeUnsubscribe !== false;
    const attachmentUrl =
      typeof body.attachmentUrl === "string" && body.attachmentUrl.trim()
        ? body.attachmentUrl.trim()
        : null;
    const attachmentData =
      typeof body.attachmentData === "string" && body.attachmentData.trim()
        ? body.attachmentData.trim()
        : null;
    const attachmentMimeType =
      typeof body.attachmentMimeType === "string" &&
      body.attachmentMimeType.trim()
        ? body.attachmentMimeType.trim()
        : null;
    const attachmentFilename =
      typeof body.attachmentFilename === "string" &&
      body.attachmentFilename.trim()
        ? body.attachmentFilename.trim()
        : null;
    const startNow = body.startNow !== false;

    let contactListId: string | null =
      typeof body.contactListId === "string" && body.contactListId.trim()
        ? body.contactListId.trim()
        : null;

    const recipientsMap = new Map<
      string,
      {
        email: string;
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
        const email = c.email ? normalizeEmail(c.email) : null;
        if (!email) continue;
        if (!recipientsMap.has(email)) {
          recipientsMap.set(email, {
            email,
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
      email: string;
      name: string | null;
      variables: Prisma.InputJsonValue | undefined;
      source: string;
    }> = [];

    for (const item of inlineContacts) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      const email = normalizeEmail(String(obj.email ?? ""));
      if (!email) continue;

      const contactName =
        typeof obj.name === "string" && obj.name.trim()
          ? obj.name.trim()
          : null;
      const vars =
        obj.variables && typeof obj.variables === "object"
          ? (obj.variables as Prisma.InputJsonValue)
          : undefined;

      if (!recipientsMap.has(email)) {
        recipientsMap.set(email, {
          email,
          name: contactName,
          variables: vars,
        });
      }

      contactEntriesForList.push({
        phone: "",
        email,
        name: contactName,
        variables: vars,
        source: obj.source === "MANUAL" ? "MANUAL" : "CSV",
      });
    }

    if (recipientsMap.size === 0) {
      return NextResponse.json(
        { error: "Add at least one valid email address before launching." },
        { status: 400 }
      );
    }

    if (
      !contactListId &&
      body.saveContactList !== false &&
      contactEntriesForList.length > 0
    ) {
      const hasCsv = contactEntriesForList.some((c) => c.source === "CSV");
      const hasManual = contactEntriesForList.some(
        (c) => c.source === "MANUAL"
      );
      const sourceType =
        hasCsv && hasManual ? "MIXED" : hasCsv ? "CSV" : "MANUAL";

      const uniqueForList = Array.from(
        new Map(contactEntriesForList.map((c) => [c.email, c])).values()
      );

      const savedList = await prisma.contactList.create({
        data: {
          userId: user.userId,
          name: `${name} — Emails`,
          channel: "EMAIL",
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
    const campaign = await prisma.emailCampaign.create({
      data: {
        userId: user.userId,
        contactListId,
        name,
        status: "DRAFT",
        subjects: subjects as Prisma.InputJsonValue,
        bodies: bodies as Prisma.InputJsonValue,
        contentType,
        rotationMode,
        minDelaySec,
        maxDelaySec,
        batchSize,
        batchPauseSec,
        verifyMx,
        includeUnsubscribe,
        attachmentUrl,
        attachmentData,
        attachmentMimeType,
        attachmentFilename,
        totalCount: recipientsToCreate.length,
        recipients: {
          create: recipientsToCreate,
        },
      },
      omit: { attachmentData: true },
      include: {
        contactList: {
          select: { id: true, name: true, fileName: true, sourceType: true },
        },
      },
    });

    if (startNow) {
      const runRes = await startEmailCampaignRunner(campaign.id, user.userId);
      if (!runRes.started) {
        return NextResponse.json(
          { error: runRes.message, campaign },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.emailCampaign.findUnique({
      where: { id: campaign.id },
      omit: { attachmentData: true },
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
          liveState: getEmailRunnerLiveState(campaign.id),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[POST /api/email-campaigns]", err);
    return NextResponse.json(
      { error: "Failed to create email campaign." },
      { status: 500 }
    );
  }
}
