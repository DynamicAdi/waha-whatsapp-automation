import type {
  MessagingProvider,
  ProviderMessageContent,
  ProviderSendResult,
} from "./types";

export interface CloudApiCredentials {
  accessToken: string;
  phoneNumberId: string;
  apiVersion?: string;
}

/**
 * Official WhatsApp Cloud API provider (Meta Graph API).
 * Supports both approved template messages with variables and free-form text/media.
 */
export class CloudApiProvider implements MessagingProvider {
  readonly name = "CLOUD_API" as const;
  private creds: CloudApiCredentials;

  constructor(creds: CloudApiCredentials) {
    this.creds = creds;
  }

  async sendMessage(
    _session: string,
    number: string,
    content: ProviderMessageContent
  ): Promise<ProviderSendResult> {
    if (!this.creds.accessToken || !this.creds.phoneNumberId) {
      throw new Error(
        "WhatsApp Cloud API token and Phone Number ID must be configured in VPS Settings."
      );
    }

    const cleanNumber = number.replace(/\D/g, "");
    const version = (this.creds.apiVersion || "v21.0").trim();
    const endpoint = `https://graph.facebook.com/${version}/${encodeURIComponent(
      this.creds.phoneNumberId
    )}/messages`;

    let payload: Record<string, unknown>;

    if (content.templateName && content.templateName.trim()) {
      const components =
        content.templateParams && content.templateParams.length > 0
          ? [
              {
                type: "body",
                parameters: content.templateParams.map((val) => ({
                  type: "text",
                  text: val,
                })),
              },
            ]
          : undefined;

      payload = {
        messaging_product: "whatsapp",
        to: cleanNumber,
        type: "template",
        template: {
          name: content.templateName.trim(),
          language: { code: (content.templateLang || "en_US").trim() },
          ...(components ? { components } : {}),
        },
      };
    } else if (content.attachment?.url) {
      const isImage = content.attachment.mediaType === "IMAGE";
      payload = {
        messaging_product: "whatsapp",
        to: cleanNumber,
        type: isImage ? "image" : "document",
        [isImage ? "image" : "document"]: {
          link: content.attachment.url,
          caption: content.text || undefined,
          ...(isImage
            ? {}
            : { filename: content.attachment.filename || "document" }),
        },
      };
    } else {
      payload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: cleanNumber,
        type: "text",
        text: {
          preview_url: Boolean(content.linkPreview),
          body: content.text,
        },
      };
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.creds.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => null)) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    } | null;

    if (!res.ok) {
      throw new Error(
        data?.error?.message || `Cloud API returned HTTP ${res.status}`
      );
    }

    const messageId = data?.messages?.[0]?.id ?? null;
    return {
      ok: true,
      messageId,
      raw: data,
    };
  }
}
