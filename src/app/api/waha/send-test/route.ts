import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { interpolateMessage, normalizePhone, toChatId } from "@/lib/phone";
import {
  getUserWahaCredentials,
  sendFile,
  sendImage,
  sendText,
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
    const rawPhone = typeof body.phone === "string" ? body.phone : "";
    const textTemplate = typeof body.text === "string" ? body.text.trim() : "";
    const mediaUrl =
      typeof body.mediaUrl === "string" && body.mediaUrl.trim()
        ? body.mediaUrl.trim()
        : null;
    const mediaData =
      typeof body.mediaData === "string" && body.mediaData.trim()
        ? body.mediaData.trim()
        : null;
    const mediaMimeType =
      typeof body.mediaMimeType === "string" && body.mediaMimeType.trim()
        ? body.mediaMimeType.trim()
        : null;
    const mediaType = body.mediaType === "FILE" ? "FILE" : "IMAGE";
    const mediaFilename =
      typeof body.mediaFilename === "string" && body.mediaFilename.trim()
        ? body.mediaFilename.trim()
        : null;
    const linkPreview = body.linkPreview === true;

    const creds = await getUserWahaCredentials(user.userId);
    const phone = normalizePhone(rawPhone, creds.defaultCountryCode);
    if (!phone) {
      return NextResponse.json(
        { error: "Enter a valid phone number (with international code)." },
        { status: 400 }
      );
    }

    const dnc = await prisma.doNotContact.findUnique({
      where: { userId_number: { userId: user.userId, number: phone } },
    });
    if (dnc) {
      return NextResponse.json(
        {
          error: `Number +${phone} is on your Do Not Contact list (${dnc.reason}). Remove it before sending.`,
        },
        { status: 400 }
      );
    }

    const hasMedia = Boolean(mediaUrl || mediaData);
    if (!textTemplate && !hasMedia) {
      return NextResponse.json(
        { error: "Provide a message or media attachment to send." },
        { status: 400 }
      );
    }

    const renderedText = interpolateMessage(textTemplate, {
      phone,
      name: typeof body.name === "string" ? body.name : "Test User",
      variables:
        body.variables && typeof body.variables === "object"
          ? (body.variables as Record<string, unknown>)
          : null,
    });

    const chatId = toChatId(phone);
    const attachmentPayload = {
      url: mediaUrl,
      data: mediaData,
      mimetype: mediaMimeType,
      filename: mediaFilename,
    };

    const res =
      hasMedia && mediaType === "IMAGE"
        ? await sendImage(creds, session, chatId, attachmentPayload, renderedText)
        : hasMedia && mediaType === "FILE"
          ? await sendFile(creds, session, chatId, attachmentPayload, renderedText)
          : await sendText(creds, session, chatId, renderedText, linkPreview);

    return NextResponse.json({
      ok: true,
      id: typeof res.id === "string" ? res.id : null,
      renderedText,
    });
  } catch (err) {
    const status = err instanceof WahaApiError ? err.status : 502;
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to send WhatsApp test message.",
      },
      { status }
    );
  }
}
