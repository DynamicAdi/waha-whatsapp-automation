import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [alerts, unreadCount, runningCount] = await Promise.all([
    prisma.notificationAlert.findMany({
      where: { userId: user.userId },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
    prisma.notificationAlert.count({
      where: { userId: user.userId, isRead: false },
    }),
    prisma.campaign.count({
      where: { userId: user.userId, status: "RUNNING" },
    }),
  ]);

  return NextResponse.json({ alerts, unreadCount, runningCount });
}

export async function PATCH(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const id = typeof body.id === "string" ? body.id : null;

  await prisma.notificationAlert.updateMany({
    where: {
      userId: user.userId,
      ...(id ? { id } : { isRead: false }),
    },
    data: { isRead: true },
  });

  return NextResponse.json({ ok: true });
}
