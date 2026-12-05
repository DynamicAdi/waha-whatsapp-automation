import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { getQrCode, getUserWahaCredentials, WahaApiError } from "@/lib/waha";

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
    const qr = await getQrCode(creds, session);
    return NextResponse.json(qr);
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "QR code is not available for this session right now.",
      },
      { status }
    );
  }
}
