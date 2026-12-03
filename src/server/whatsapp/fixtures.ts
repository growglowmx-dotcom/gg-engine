/**
 * Constructores de payloads idénticos a los de la WhatsApp Cloud API.
 * Los usan el simulador (scripts/wa-simulator.ts, Configuración → WhatsApp) y los tests.
 */

export type FixtureBase = {
  phoneNumberId: string;
  displayPhone?: string;
  wabaId?: string;
};

export type InboundFixture = FixtureBase & {
  /** wa_id del contacto (ej. 5216641234567). */
  from: string;
  profileName?: string;
  id?: string;
  timestamp?: Date;
  contextId?: string;
};

let counter = 0;
export function fakeWamid(prefix = "SIM") {
  counter += 1;
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `wamid.${prefix}.${Date.now().toString(36).toUpperCase()}${counter}${rand}`;
}

const ts = (d?: Date) => String(Math.floor((d ?? new Date()).getTime() / 1000));

function envelope(base: FixtureBase, value: Record<string, unknown>) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: base.wabaId ?? "SIM_WABA_ID",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: {
                display_phone_number: base.displayPhone ?? "526645550100",
                phone_number_id: base.phoneNumberId,
              },
              ...value,
            },
          },
        ],
      },
    ],
  };
}

export type InboundContent =
  | { type: "text"; body: string }
  | {
      type: "image" | "audio" | "video" | "sticker";
      mediaId?: string;
      mime?: string;
      caption?: string;
    }
  | { type: "document"; mediaId?: string; mime?: string; filename?: string; caption?: string }
  | { type: "location"; latitude: number; longitude: number; name?: string; address?: string }
  | { type: "button_reply"; id: string; title: string }
  | { type: "reaction"; messageId: string; emoji: string };

const DEFAULT_MIME: Record<string, string> = {
  image: "image/jpeg",
  audio: "audio/ogg; codecs=opus",
  video: "video/mp4",
  sticker: "image/webp",
  document: "application/pdf",
};

function contentToMessage(c: InboundContent): Record<string, unknown> {
  switch (c.type) {
    case "text":
      return { type: "text", text: { body: c.body } };
    case "image":
    case "audio":
    case "video":
    case "sticker":
      return {
        type: c.type,
        [c.type]: {
          id:
            c.mediaId ??
            `SIM_MEDIA_${c.type.toUpperCase()}_${Math.random().toString(36).slice(2, 8)}`,
          mime_type: c.mime ?? DEFAULT_MIME[c.type],
          sha256: "sim",
          ...(c.caption ? { caption: c.caption } : {}),
          ...(c.type === "audio" ? { voice: true } : {}),
        },
      };
    case "document":
      return {
        type: "document",
        document: {
          id: c.mediaId ?? `SIM_MEDIA_DOC_${Math.random().toString(36).slice(2, 8)}`,
          mime_type: c.mime ?? DEFAULT_MIME.document,
          filename: c.filename ?? "cotizacion.pdf",
          sha256: "sim",
          ...(c.caption ? { caption: c.caption } : {}),
        },
      };
    case "location":
      return {
        type: "location",
        location: {
          latitude: c.latitude,
          longitude: c.longitude,
          name: c.name,
          address: c.address,
        },
      };
    case "button_reply":
      return {
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: c.id, title: c.title } },
      };
    case "reaction":
      return { type: "reaction", reaction: { message_id: c.messageId, emoji: c.emoji } };
  }
}

export type ReferralFixture = {
  sourceId: string;
  sourceUrl?: string;
  headline?: string;
  body?: string;
  ctwaClid?: string;
};

/** Mensaje entrante (opcionalmente con referral de un anuncio Click-to-WhatsApp). */
export function inboundMessagePayload(
  f: InboundFixture,
  content: InboundContent,
  referral?: ReferralFixture,
) {
  const message: Record<string, unknown> = {
    from: f.from,
    id: f.id ?? fakeWamid(),
    timestamp: ts(f.timestamp),
    ...contentToMessage(content),
  };
  if (f.contextId) message.context = { from: f.displayPhone ?? "526645550100", id: f.contextId };
  if (referral) {
    message.referral = {
      source_url: referral.sourceUrl ?? `https://fb.me/${referral.sourceId}`,
      source_type: "ad",
      source_id: referral.sourceId,
      headline: referral.headline ?? "Agenda tu valoración",
      body: referral.body ?? "Escríbenos por WhatsApp",
      media_type: "image",
      ctwa_clid: referral.ctwaClid ?? `ctwa_${Math.random().toString(36).slice(2, 12)}`,
    };
  }
  return envelope(f, {
    contacts: [{ profile: { name: f.profileName ?? "Cliente" }, wa_id: f.from }],
    messages: [message],
  });
}

/** Varios mensajes del mismo contacto en un solo webhook. */
export function inboundBatchPayload(f: InboundFixture, bodies: string[]) {
  const start = (f.timestamp ?? new Date()).getTime();
  return envelope(f, {
    contacts: [{ profile: { name: f.profileName ?? "Cliente" }, wa_id: f.from }],
    messages: bodies.map((body, i) => ({
      from: f.from,
      id: fakeWamid(),
      timestamp: ts(new Date(start + i * 1000)),
      type: "text",
      text: { body },
    })),
  });
}

/** Actualización de estado de un mensaje saliente. */
export function statusPayload(
  base: FixtureBase,
  s: {
    waMessageId: string;
    status: "sent" | "delivered" | "read" | "failed";
    recipient: string;
    timestamp?: Date;
    error?: { code: number; title: string; message?: string };
  },
) {
  return envelope(base, {
    statuses: [
      {
        id: s.waMessageId,
        status: s.status,
        timestamp: ts(s.timestamp),
        recipient_id: s.recipient,
        ...(s.error ? { errors: [s.error] } : {}),
      },
    ],
  });
}
