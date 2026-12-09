import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { pauseAllCampaignsForUser } from "@/lib/campaign-runner";

export async function POST() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const pausedCount = await pauseAllCampaignsForUser(user.userId);
  return NextResponse.json({
    ok: true,
    pausedCount,
    message:
      pausedCount > 0
        ? `Kill Switch activated: paused ${pausedCount} active campaign(s).`
        : "Kill Switch activated: no running campaigns to pause.",
  });
}
