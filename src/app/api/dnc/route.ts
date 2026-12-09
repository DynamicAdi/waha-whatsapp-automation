import { NextResponse } from "next/server";
import { recordAuditLog } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { getUserWahaCredentials } from "@/lib/waha";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const entries = await prisma.doNotContact.findMany({
    where: { userId: user.userId },
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  return NextResponse.json({ entries });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const rawNumber = typeof body.number === "string" ? body.number : "";
    const reason =
      typeof body.reason === "string" && body.reason.trim()
        ? body.reason.trim()
        : "MANUAL";

    const creds = await getUserWahaCredentials(user.userId);
    const number = normalizePhone(rawNumber, creds.defaultCountryCode);
    if (!number) {
      return NextResponse.json(
        { error: "Enter a valid phone number (7–15 digits)." },
        { status: 400 }
      );
    }

    const entry = await prisma.doNotContact.upsert({
      where: { userId_number: { userId: user.userId, number } },
      update: { reason },
      create: {
        userId: user.userId,
        number,
        reason,
      },
    });

    await recordAuditLog({
      userId: user.userId,
      action: "OPT_OUT",
      entityType: "DoNotContact",
      entityId: entry.id,
      contactNumber: number,
      details: { reason, source: "MANUAL" },
    });

    return NextResponse.json({ entry }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/dnc]", err);
    return NextResponse.json(
      { error: "Failed to add Do Not Contact entry." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  const number = url.searchParams.get("number");

  if (!id && !number) {
    return NextResponse.json(
      { error: "Provide id or number to remove." },
      { status: 400 }
    );
  }

  await prisma.doNotContact.deleteMany({
    where: {
      userId: user.userId,
      ...(id ? { id } : {}),
      ...(number ? { number } : {}),
    },
  });

  return NextResponse.json({ ok: true });
}
