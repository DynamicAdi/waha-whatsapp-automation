import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;

  const list = await prisma.contactList.findFirst({
    where: { id, userId: user.userId },
    include: {
      contacts: {
        orderBy: { createdAt: "asc" },
        take: 1000,
      },
    },
  });

  if (!list) {
    return NextResponse.json(
      { error: "Contact list not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({ contactList: list });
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

  const existing = await prisma.contactList.findFirst({
    where: { id, userId: user.userId },
  });
  if (!existing) {
    return NextResponse.json(
      { error: "Contact list not found." },
      { status: 404 }
    );
  }

  await prisma.contactList.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
