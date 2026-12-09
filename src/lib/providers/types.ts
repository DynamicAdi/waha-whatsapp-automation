export interface ProviderMediaAttachment {
  url?: string | null;
  data?: string | null;
  mimetype?: string | null;
  mediaType?: "IMAGE" | "FILE" | null;
  filename?: string | null;
}

export interface ProviderMessageContent {
  text: string;
  linkPreview?: boolean;
  attachment?: ProviderMediaAttachment | null;
  templateName?: string | null;
  templateLang?: string | null;
  templateParams?: string[];
}

export interface ProviderSendResult {
  ok: boolean;
  messageId: string | null;
  error?: string;
  raw?: unknown;
}

export interface MessagingProvider {
  readonly name: "WAHA" | "CLOUD_API";
  sendMessage(
    session: string,
    number: string,
    content: ProviderMessageContent
  ): Promise<ProviderSendResult>;
}
