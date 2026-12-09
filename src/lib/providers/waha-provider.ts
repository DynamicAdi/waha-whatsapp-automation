import { toChatId } from "@/lib/phone";
import {
  sendFile,
  sendImage,
  sendText,
  type WahaCredentials,
} from "@/lib/waha";
import type {
  MessagingProvider,
  ProviderMessageContent,
  ProviderSendResult,
} from "./types";

export class WahaProvider implements MessagingProvider {
  readonly name = "WAHA" as const;
  private creds: Pick<WahaCredentials, "baseUrl" | "apiKey">;

  constructor(creds: Pick<WahaCredentials, "baseUrl" | "apiKey">) {
    this.creds = creds;
  }

  async sendMessage(
    session: string,
    number: string,
    content: ProviderMessageContent
  ): Promise<ProviderSendResult> {
    const chatId = number.includes("@") ? number : toChatId(number);
    const att = content.attachment;
    const hasMedia = Boolean(att && (att.url || att.data));

    const res =
      hasMedia && att?.mediaType === "IMAGE"
        ? await sendImage(this.creds, session, chatId, att, content.text)
        : hasMedia && att?.mediaType === "FILE"
          ? await sendFile(this.creds, session, chatId, att, content.text)
          : await sendText(
              this.creds,
              session,
              chatId,
              content.text,
              Boolean(content.linkPreview)
            );

    const messageId = res && typeof res.id === "string" ? res.id : null;
    return {
      ok: true,
      messageId,
      raw: res,
    };
  }
}
