import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { syncSessionsWithDatabase } from "@/lib/session-sync";
import {
  createSession,
  getUserWahaCredentials,
  listSessions,
  WahaApiError,
} from "@/lib/waha";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const tz = url.searchParams.get("tz") || undefined;

  try {
    const creds = await getUserWahaCredentials(user.userId);
    const liveSessions = await listSessions(creds);
    const enriched = await syncSessionsWithDatabase(
      user.userId,
      liveSessions,
      tz
    );
    return NextResponse.json({
      sessions: liveSessions,
      enrichedSessions: enriched,
      baseUrl: creds.baseUrl,
    });
  } catch (err) {
    // Still return DB sessions even if WAHA is momentarily unreachable
    const enriched = await syncSessionsWithDatabase(user.userId, [], tz).catch(
      () => []
    );
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to fetch WAHA sessions.",
        sessions: [],
        enrichedSessions: enriched,
      },
      { status }
    );
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const rawName = typeof body.name === "string" ? body.name.trim() : "default";
    const name = rawName.replace(/[^a-zA-Z0-9_-]/g, "") || "default";
    const start = body.start !== false;
    const tz = typeof body.timezone === "string" ? body.timezone : undefined;

    const creds = await getUserWahaCredentials(user.userId);
    const session = await createSession(creds, name, start);
    await syncSessionsWithDatabase(user.userId, [session], tz);
    return NextResponse.json({ session }, { status: 201 });
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to create WAHA session.",
      },
      { status }
    );
  }
}
