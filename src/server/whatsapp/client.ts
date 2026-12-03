import "server-only";

import { serverEnv, whatsappMode } from "@/lib/env";

import { CloudWhatsAppClient } from "./cloud";
import { MockWhatsAppClient } from "./mock";

/**
 * Interfaz común del cliente de WhatsApp. `cloud` llama a la Graph API real;
 * `mock` simula envíos, estados y medios para desarrollo, CI y e2e.
 */
export type OutboundMedia = {
  type: "image" | "audio" | "video" | "document";
  /** ID devuelto por uploadMedia (o link público). */
  mediaId?: string;
  link?: string;
  caption?: string;
  filename?: string;
};

export type TemplateComponent = {
  type: "header" | "body" | "button";
  sub_type?: string;
  index?: string;
  parameters: Array<{ type: "text"; text: string }>;
};

export type RemoteTemplate = {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  components: unknown[];
};

export interface WhatsAppClient {
  readonly mode: "cloud" | "mock";
  sendText(
    to: string,
    body: string,
    opts?: { replyTo?: string | null },
  ): Promise<{ waMessageId: string }>;
  sendMedia(to: string, media: OutboundMedia): Promise<{ waMessageId: string }>;
  sendTemplate(
    to: string,
    template: { name: string; language: string; components?: TemplateComponent[] },
  ): Promise<{ waMessageId: string }>;
  markAsRead(waMessageId: string): Promise<void>;
  /** Descarga un medio entrante: Graph `GET /{media-id}` → URL temporal → bytes. */
  downloadMedia(mediaId: string): Promise<{ data: Uint8Array; mime: string }>;
  uploadMedia(data: Uint8Array, mime: string, filename: string): Promise<{ mediaId: string }>;
  listTemplates(wabaId: string): Promise<RemoteTemplate[]>;
}

/** Error de la Graph API con la info necesaria para decidir si reintentar. */
export class WhatsAppApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: number,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "WhatsAppApiError";
  }

  /** 429, 5xx y los códigos de throttling de Meta se reintentan; el resto no. */
  get retryable() {
    return (
      this.status === 429 ||
      this.status >= 500 ||
      [4, 80007, 130429, 131048].includes(this.code ?? -1)
    );
  }
}

export function getWhatsAppClient(account: { phoneNumberId: string }): WhatsAppClient {
  if (whatsappMode() === "mock") return new MockWhatsAppClient();
  const env = serverEnv();
  if (!env.WHATSAPP_ACCESS_TOKEN) {
    throw new Error("WHATSAPP_ACCESS_TOKEN no está configurado (modo cloud).");
  }
  return new CloudWhatsAppClient({
    phoneNumberId: account.phoneNumberId,
    accessToken: env.WHATSAPP_ACCESS_TOKEN,
    apiVersion: env.WHATSAPP_GRAPH_API_VERSION,
  });
}
