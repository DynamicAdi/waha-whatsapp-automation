import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  createSession,
  getUserWahaCredentials,
  listSessions,
  WahaApiError,
} from "@/lib/waha";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const creds = await getUserWahaCredentials(user.userId);
    const sessions = await listSessions(creds);
    return NextResponse.json({ sessions, baseUrl: creds.baseUrl });
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to fetch WAHA sessions.",
        sessions: [],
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

    const creds = await getUserWahaCredentials(user.userId);
    const session = await createSession(creds, name, start);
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
