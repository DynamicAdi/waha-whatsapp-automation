import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  deleteSession,
  getSession,
  getUserWahaCredentials,
  logoutSession,
  requestPairingCode,
  restartSession,
  startSession,
  stopSession,
  WahaApiError,
} from "@/lib/waha";

export async function GET(
  _request: Request,
  context: { params: Promise<{ session: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { session } = await context.params;
  try {
    const creds = await getUserWahaCredentials(user.userId);
    const info = await getSession(creds, session);
    return NextResponse.json({ session: info });
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load session." },
      { status }
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ session: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { session } = await context.params;

  try {
    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";
    const creds = await getUserWahaCredentials(user.userId);

    switch (action) {
      case "start": {
        const result = await startSession(creds, session);
        return NextResponse.json({ session: result });
      }
      case "stop": {
        const result = await stopSession(creds, session);
        return NextResponse.json({ session: result });
      }
      case "restart": {
        const result = await restartSession(creds, session);
        return NextResponse.json({ session: result });
      }
      case "logout": {
        const result = await logoutSession(creds, session);
        return NextResponse.json({ ok: true, result });
      }
      case "request-code": {
        const phoneNumber =
          typeof body.phoneNumber === "string"
            ? body.phoneNumber.replace(/\D/g, "")
            : "";
        if (!phoneNumber) {
          return NextResponse.json(
            { error: "Phone number is required for pairing code." },
            { status: 400 }
          );
        }
        const result = await requestPairingCode(creds, session, phoneNumber);
        return NextResponse.json(result);
      }
      default:
        return NextResponse.json(
          { error: `Unknown session action: ${action}` },
          { status: 400 }
        );
    }
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Session action failed.",
      },
      { status }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ session: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { session } = await context.params;
  try {
    const creds = await getUserWahaCredentials(user.userId);
    await deleteSession(creds, session);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to delete session.",
      },
      { status }
    );
  }
}
