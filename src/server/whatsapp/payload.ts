import { z } from "zod";

/**
 * Esquema del webhook de la WhatsApp Cloud API y su normalización a eventos
 * internos. Tolerante: los campos desconocidos se conservan (looseObject) y un
 * mensaje de tipo nuevo se guarda como `unsupported` en vez de fallar.
 * Referencia: https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/components
 */

const media = z.looseObject({
  id: z.string(),
  mime_type: z.string().optional(),
  caption: z.string().optional(),
  filename: z.string().optional(),
  sha256: z.string().optional(),
});

const inboundMessage = z.looseObject({
  from: z.string(),
  id: z.string(),
  timestamp: z.string(),
  type: z.string(),
  text: z.looseObject({ body: z.string() }).optional(),
  image: media.optional(),
  audio: media.optional(),
  video: media.optional(),
  document: media.optional(),
  sticker: media.optional(),
  location: z
    .looseObject({
      latitude: z.number(),
      longitude: z.number(),
      name: z.string().optional(),
      address: z.string().optional(),
    })
    .optional(),
  contacts: z
    .array(
      z.looseObject({
        name: z.looseObject({ formatted_name: z.string().optional() }).optional(),
        phones: z.array(z.looseObject({ phone: z.string().optional() })).optional(),
      }),
    )
    .optional(),
  interactive: z
    .looseObject({
      type: z.string(),
      button_reply: z.looseObject({ id: z.string(), title: z.string() }).optional(),
      list_reply: z
        .looseObject({ id: z.string(), title: z.string(), description: z.string().optional() })
        .optional(),
    })
    .optional(),
  button: z.looseObject({ text: z.string(), payload: z.string().optional() }).optional(),
  reaction: z.looseObject({ message_id: z.string(), emoji: z.string().optional() }).optional(),
  context: z.looseObject({ id: z.string().optional(), from: z.string().optional() }).optional(),
  referral: z.looseObject({}).optional(),
  errors: z.array(z.looseObject({})).optional(),
});

const statusUpdate = z.looseObject({
  id: z.string(),
  status: z.string(),
  timestamp: z.string(),
  recipient_id: z.string().optional(),
  errors: z
    .array(
      z.looseObject({
        code: z.number().optional(),
        title: z.string().optional(),
        message: z.string().optional(),
      }),
    )
    .optional(),
});

const changeValue = z.looseObject({
  messaging_product: z.string().optional(),
  metadata: z.looseObject({
    phone_number_id: z.string(),
    display_phone_number: z.string().optional(),
  }),
  contacts: z
    .array(
      z.looseObject({
        wa_id: z.string(),
        profile: z.looseObject({ name: z.string().optional() }).optional(),
      }),
    )
    .optional(),
  messages: z.array(inboundMessage).optional(),
  statuses: z.array(statusUpdate).optional(),
});

export const webhookPayloadSchema = z.looseObject({
  object: z.string(),
  entry: z.array(
    z.looseObject({
      id: z.string(),
      changes: z.array(z.looseObject({ field: z.string(), value: z.unknown() })),
    }),
  ),
});

export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;
export type RawInboundMessage = z.infer<typeof inboundMessage>;

// ── Eventos normalizados ────────────────────────────────────────────────────

export const INBOUND_TYPES = [
  "text",
  "image",
  "audio",
  "video",
  "document",
  "sticker",
  "location",
  "contacts",
  "interactive",
  "button",
  "reaction",
  "unsupported",
] as const;
export type InboundType = (typeof INBOUND_TYPES)[number];

export type NormalizedMessage = {
  waMessageId: string;
  from: string;
  timestamp: Date;
  type: InboundType;
  body: string | null;
  media: { id: string; mime: string | null; filename: string | null } | null;
  /** wamid al que responde (context.id) o al que reacciona. */
  replyToWaMessageId: string | null;
  /** Referral de un anuncio Click-to-WhatsApp (se interpreta en la Fase 3). */
  referral: Record<string, unknown> | null;
  raw: RawInboundMessage;
};

export type WebhookEvent =
  | {
      kind: "message";
      phoneNumberId: string;
      contact: { waId: string; profileName: string | null };
      message: NormalizedMessage;
    }
  | {
      kind: "status";
      phoneNumberId: string;
      waMessageId: string;
      status: "sent" | "delivered" | "read" | "failed";
      timestamp: Date;
      error: { code?: number; title?: string; message?: string } | null;
    };

export type ParseResult = { events: WebhookEvent[]; skipped: string[] };

const fromUnix = (ts: string) => {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
};

function normalizeMessage(m: RawInboundMessage): NormalizedMessage {
  const base = {
    waMessageId: m.id,
    from: m.from,
    timestamp: fromUnix(m.timestamp),
    replyToWaMessageId: m.context?.id ?? null,
    referral: (m.referral as Record<string, unknown> | undefined) ?? null,
    raw: m,
    media: null,
  };
  const withMedia = (type: InboundType, md: z.infer<typeof media> | undefined) => ({
    ...base,
    type,
    body: md?.caption ?? null,
    media: md ? { id: md.id, mime: md.mime_type ?? null, filename: md.filename ?? null } : null,
  });

  switch (m.type) {
    case "text":
      return { ...base, type: "text", body: m.text?.body ?? "" };
    case "image":
      return withMedia("image", m.image);
    case "audio":
      return withMedia("audio", m.audio);
    case "video":
      return withMedia("video", m.video);
    case "document":
      return {
        ...withMedia("document", m.document),
        body: m.document?.caption ?? m.document?.filename ?? null,
      };
    case "sticker":
      return withMedia("sticker", m.sticker);
    case "location": {
      const l = m.location;
      const label = [l?.name, l?.address].filter(Boolean).join(" · ");
      return {
        ...base,
        type: "location",
        body: label || (l ? `${l.latitude}, ${l.longitude}` : null),
      };
    }
    case "contacts": {
      const names = (m.contacts ?? [])
        .map((c) => [c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(" "))
        .filter(Boolean);
      return { ...base, type: "contacts", body: names.join(", ") || null };
    }
    case "interactive": {
      const reply = m.interactive?.button_reply ?? m.interactive?.list_reply;
      return { ...base, type: "interactive", body: reply?.title ?? null };
    }
    case "button":
      return { ...base, type: "button", body: m.button?.text ?? null };
    case "reaction":
      return {
        ...base,
        type: "reaction",
        body: m.reaction?.emoji ?? null,
        replyToWaMessageId: m.reaction?.message_id ?? null,
      };
    default:
      return { ...base, type: "unsupported", body: null };
  }
}

const STATUSES = new Set(["sent", "delivered", "read", "failed"]);

/** Convierte el payload de Meta en eventos internos. Lo que no reconoce va a `skipped`. */
export function parseWebhookPayload(payload: unknown): ParseResult {
  const parsed = webhookPayloadSchema.safeParse(payload);
  if (!parsed.success) return { events: [], skipped: ["payload inválido"] };
  if (parsed.data.object !== "whatsapp_business_account") {
    return { events: [], skipped: [`object=${parsed.data.object}`] };
  }

  const events: WebhookEvent[] = [];
  const skipped: string[] = [];

  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") {
        skipped.push(`field=${change.field}`);
        continue;
      }
      const value = changeValue.safeParse(change.value);
      if (!value.success) {
        skipped.push("value inválido");
        continue;
      }
      const { metadata, contacts = [], messages = [], statuses = [] } = value.data;
      const phoneNumberId = metadata.phone_number_id;

      for (const raw of messages) {
        const contact = contacts.find((c) => c.wa_id === raw.from) ?? contacts[0];
        events.push({
          kind: "message",
          phoneNumberId,
          contact: { waId: raw.from, profileName: contact?.profile?.name ?? null },
          message: normalizeMessage(raw),
        });
      }
      for (const s of statuses) {
        if (!STATUSES.has(s.status)) {
          skipped.push(`status=${s.status}`);
          continue;
        }
        const err = s.errors?.[0];
        events.push({
          kind: "status",
          phoneNumberId,
          waMessageId: s.id,
          status: s.status as "sent" | "delivered" | "read" | "failed",
          timestamp: fromUnix(s.timestamp),
          error: err ? { code: err.code, title: err.title, message: err.message } : null,
        });
      }
    }
  }
  return { events, skipped };
}

/** Tipo de evento para webhook_events.event_type. */
export function describeEvents(events: WebhookEvent[]): string {
  const kinds = new Set(events.map((e) => e.kind));
  if (kinds.size === 0) return "other";
  return [...kinds].sort().join("+");
}
