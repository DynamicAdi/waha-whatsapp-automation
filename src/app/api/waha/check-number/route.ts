import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  checkNumberExists,
  getUserWahaCredentials,
  WahaApiError,
} from "@/lib/waha";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const session =
      typeof body.session === "string" && body.session.trim()
        ? body.session.trim()
        : "default";
    const phone =
      typeof body.phone === "string" ? body.phone.replace(/\D/g, "") : "";

    if (!phone) {
      return NextResponse.json(
        { error: "Phone number is required." },
        { status: 400 }
      );
    }

    const creds = await getUserWahaCredentials(user.userId);
    const result = await checkNumberExists(creds, session, phone);
    return NextResponse.json(result);
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to verify phone number.",
      },
      { status }
    );
  }
}
