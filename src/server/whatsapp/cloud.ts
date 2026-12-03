import "server-only";

import type { OutboundMedia, RemoteTemplate, TemplateComponent, WhatsAppClient } from "./client";
import { WhatsAppApiError } from "./client";

const GRAPH = "https://graph.facebook.com";

type Config = { phoneNumberId: string; accessToken: string; apiVersion: string };

/** Cliente real de la WhatsApp Business Cloud API (Graph API). */
export class CloudWhatsAppClient implements WhatsAppClient {
  readonly mode = "cloud" as const;

  constructor(private readonly cfg: Config) {}

  private url(path: string) {
    return `${GRAPH}/${this.cfg.apiVersion}/${path.replace(/^\//, "")}`;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(path.startsWith("http") ? path : this.url(path), {
      ...init,
      headers: { Authorization: `Bearer ${this.cfg.accessToken}`, ...init.headers },
      signal: init.signal ?? AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      const err = (json.error ?? {}) as { message?: string; code?: number; error_data?: unknown };
      throw new WhatsAppApiError(
        err.message ?? `Graph API respondió ${res.status}`,
        res.status,
        err.code,
        err.error_data ?? json,
      );
    }
    return json as T;
  }

  private async sendMessage(payload: Record<string, unknown>) {
    const res = await this.request<{ messages?: Array<{ id: string }> }>(
      `${this.cfg.phoneNumberId}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          ...payload,
        }),
      },
    );
    const id = res.messages?.[0]?.id;
    if (!id) throw new WhatsAppApiError("La Graph API no devolvió el id del mensaje", 502);
    return { waMessageId: id };
  }

  sendText(to: string, body: string, opts?: { replyTo?: string | null }) {
    return this.sendMessage({
      to,
      type: "text",
      text: { body, preview_url: true },
      ...(opts?.replyTo ? { context: { message_id: opts.replyTo } } : {}),
    });
  }

  sendMedia(to: string, media: OutboundMedia) {
    const object: Record<string, unknown> = media.mediaId
      ? { id: media.mediaId }
      : { link: media.link };
    if (media.caption && media.type !== "audio") object.caption = media.caption;
    if (media.type === "document" && media.filename) object.filename = media.filename;
    return this.sendMessage({ to, type: media.type, [media.type]: object });
  }

  sendTemplate(
    to: string,
    template: { name: string; language: string; components?: TemplateComponent[] },
  ) {
    return this.sendMessage({
      to,
      type: "template",
      template: {
        name: template.name,
        language: { code: template.language },
        ...(template.components?.length ? { components: template.components } : {}),
      },
    });
  }

  async markAsRead(waMessageId: string) {
    await this.request(`${this.cfg.phoneNumberId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        status: "read",
        message_id: waMessageId,
      }),
    });
  }

  async downloadMedia(mediaId: string) {
    const meta = await this.request<{ url: string; mime_type: string }>(mediaId);
    const res = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${this.cfg.accessToken}` },
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok)
      throw new WhatsAppApiError(`No se pudo descargar el medio (${res.status})`, res.status);
    return { data: new Uint8Array(await res.arrayBuffer()), mime: meta.mime_type };
  }

  async uploadMedia(data: Uint8Array, mime: string, filename: string) {
    const form = new FormData();
    form.set("messaging_product", "whatsapp");
    form.set("type", mime);
    form.set("file", new Blob([data as BlobPart], { type: mime }), filename);
    const res = await this.request<{ id: string }>(`${this.cfg.phoneNumberId}/media`, {
      method: "POST",
      body: form,
    });
    return { mediaId: res.id };
  }

  async listTemplates(wabaId: string) {
    const out: RemoteTemplate[] = [];
    let next: string | undefined =
      `${wabaId}/message_templates?limit=100&fields=id,name,language,category,status,components`;
    while (next) {
      const page: { data: RemoteTemplate[]; paging?: { next?: string } } = await this.request(next);
      out.push(...page.data);
      next = page.paging?.next;
    }
    return out;
  }
}
