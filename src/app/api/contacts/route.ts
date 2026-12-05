import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { normalizePhone } from "@/lib/phone";
import { getUserWahaCredentials } from "@/lib/waha";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const lists = await prisma.contactList.findMany({
    where: { userId: user.userId },
    orderBy: { createdAt: "desc" },
    include: {
      _count: {
        select: { contacts: true, campaigns: true },
      },
    },
  });

  return NextResponse.json({ contactLists: lists });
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
        : `Contact List ${new Date().toISOString().slice(0, 16)}`;
    const sourceType =
      typeof body.sourceType === "string" ? body.sourceType : "CSV";
    const fileName =
      typeof body.fileName === "string" ? body.fileName : null;
    const rawCsvHeader = Array.isArray(body.rawCsvHeader)
      ? body.rawCsvHeader
      : undefined;

    const creds = await getUserWahaCredentials(user.userId);
    const countryCode =
      typeof body.defaultCountryCode === "string"
        ? body.defaultCountryCode
        : creds.defaultCountryCode;

    const incoming = Array.isArray(body.contacts) ? body.contacts : [];
    const deduped = new Map<
      string,
      {
        phone: string;
        name: string | null;
        variables: Prisma.InputJsonValue | undefined;
        source: string;
      }
    >();

    for (const item of incoming) {
      if (!item || typeof item !== "object") continue;
      const rawPhone = String((item as Record<string, unknown>).phone ?? "");
      const phone = normalizePhone(rawPhone, countryCode);
      if (!phone) continue;

      if (!deduped.has(phone)) {
        const rawName = (item as Record<string, unknown>).name;
        const rawVars = (item as Record<string, unknown>).variables;
        const src = (item as Record<string, unknown>).source;
        deduped.set(phone, {
          phone,
          name:
            typeof rawName === "string" && rawName.trim()
              ? rawName.trim()
              : null,
          variables:
            rawVars && typeof rawVars === "object"
              ? (rawVars as Prisma.InputJsonValue)
              : undefined,
          source: src === "MANUAL" ? "MANUAL" : "CSV",
        });
      }
    }

    if (deduped.size === 0) {
      return NextResponse.json(
        { error: "No valid phone numbers found to save." },
        { status: 400 }
      );
    }

    const contactsToCreate = Array.from(deduped.values());
    const created = await prisma.contactList.create({
      data: {
        userId: user.userId,
        name,
        sourceType,
        fileName,
        rawCsvHeader: rawCsvHeader
          ? (rawCsvHeader as Prisma.InputJsonValue)
          : undefined,
        totalContacts: contactsToCreate.length,
        contacts: {
          create: contactsToCreate,
        },
      },
      include: {
        _count: { select: { contacts: true, campaigns: true } },
      },
    });

    return NextResponse.json({ contactList: created }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/contacts]", err);
    return NextResponse.json(
      { error: "Failed to save contact list." },
      { status: 500 }
    );
  }
}
