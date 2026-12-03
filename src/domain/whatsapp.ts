/**
 * Reglas puras de WhatsApp (sin BD ni red): ventana de 24 h, qué se puede enviar,
 * orden de estados, palabras de baja y vista previa de mensajes. Probadas en
 * tests/unit/whatsapp-domain.test.ts.
 */

export const WINDOW_HOURS = 24;

/**
 * Tamaño máximo de un adjunto que sube el equipo. Vercel limita el cuerpo de una
 * petición a 4.5 MB; con el overhead del FormData dejamos 4 MB. (Fase 8: subir
 * directo a Storage con URL firmada y usar el límite de WhatsApp, 16 MB.)
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = "4 MB";
const WINDOW_MS = WINDOW_HOURS * 60 * 60 * 1000;

/** La ventana de atención sigue abierta si el contacto escribió hace menos de 24 h. */
export function isWindowOpen(lastInboundAt: Date | string | null | undefined, now = new Date()) {
  if (!lastInboundAt) return false;
  const last = new Date(lastInboundAt).getTime();
  return now.getTime() - last < WINDOW_MS;
}

/** Momento en que se cierra la ventana (null si nunca escribió). */
export function windowClosesAt(lastInboundAt: Date | string | null | undefined): Date | null {
  if (!lastInboundAt) return null;
  return new Date(new Date(lastInboundAt).getTime() + WINDOW_MS);
}

export type SendKind = "text" | "media" | "template" | "note";

export type SendCheckInput = {
  kind: SendKind;
  lastInboundAt: Date | string | null | undefined;
  optInStatus: "unknown" | "opted_in" | "opted_out";
  conversationStatus?: "open" | "snoozed" | "closed";
  templateCategory?: "marketing" | "utility" | "authentication";
  templateStatus?: string;
  now?: Date;
};

export type SendCheck = { ok: true } | { ok: false; reason: string };

/** ¿Se puede enviar este tipo de mensaje ahora? Devuelve el motivo legible si no. */
export function canSend(input: SendCheckInput): SendCheck {
  if (input.kind === "note") return { ok: true };
  if (input.conversationStatus === "closed") {
    return { ok: false, reason: "La conversación está cerrada. Reábrela para responder." };
  }
  if (input.kind === "template") {
    if (input.templateStatus && input.templateStatus !== "approved") {
      return { ok: false, reason: "La plantilla no está aprobada por Meta." };
    }
    if (input.templateCategory === "marketing" && input.optInStatus === "opted_out") {
      return {
        ok: false,
        reason: "El contacto pidió no recibir mensajes de marketing (baja).",
      };
    }
    return { ok: true };
  }
  if (!isWindowOpen(input.lastInboundAt, input.now)) {
    return {
      ok: false,
      reason:
        "Pasaron más de 24 h desde el último mensaje del contacto: solo puedes enviar plantillas.",
    };
  }
  return { ok: true };
}

// ── Estados de mensajes ─────────────────────────────────────────────────────

export type MessageStatus = "received" | "queued" | "sent" | "delivered" | "read" | "failed";

const STATUS_RANK: Record<MessageStatus, number> = {
  received: 0,
  queued: 0,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 1,
};

/**
 * Los estados solo avanzan (Meta puede mandarlos desordenados): un `read` nunca
 * vuelve a `delivered`. `failed` solo aplica si aún no se entregó.
 */
export function shouldApplyStatus(current: MessageStatus, next: MessageStatus): boolean {
  if (current === next) return false;
  if (next === "failed") return current === "queued" || current === "sent";
  if (current === "failed") return STATUS_RANK[next] >= STATUS_RANK.delivered;
  return STATUS_RANK[next] > STATUS_RANK[current];
}

// ── Opt-out / opt-in por palabra clave ──────────────────────────────────────

const OPT_OUT = ["baja", "stop", "alto", "cancelar suscripcion", "unsubscribe"];
const OPT_IN = ["alta", "start", "suscribir"];

function normalizeKeyword(text: string) {
  return text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .replace(/\s+/g, " ");
}

/** El mensaje completo es una palabra de baja ("BAJA", "Stop", "alto."). */
export function isOptOutKeyword(text: string | null | undefined): boolean {
  return !!text && OPT_OUT.includes(normalizeKeyword(text));
}

export function isOptInKeyword(text: string | null | undefined): boolean {
  return !!text && OPT_IN.includes(normalizeKeyword(text));
}

// ── Vista previa ────────────────────────────────────────────────────────────

const TYPE_LABEL: Record<string, string> = {
  image: "📷 Foto",
  audio: "🎤 Audio",
  video: "🎬 Video",
  document: "📄 Documento",
  sticker: "Sticker",
  location: "📍 Ubicación",
  contacts: "👤 Contacto",
  template: "Plantilla",
  reaction: "Reacción",
  unsupported: "Mensaje no soportado",
};

/** Texto corto para la lista del inbox. */
export function messagePreview(type: string, body: string | null | undefined, max = 120): string {
  const label = TYPE_LABEL[type];
  let text = body?.trim() ?? "";
  if (type === "reaction") text = text ? `Reaccionó ${text}` : "Quitó una reacción";
  else if (label && text && type !== "template") text = `${label}: ${text}`;
  else if (!text) text = label ?? "";
  text = text.replace(/\s+/g, " ");
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Extensión de archivo para guardar un medio en Storage. */
export function extensionForMime(mime: string | null | undefined, filename?: string | null) {
  const fromName = filename?.match(/\.([a-z0-9]{1,8})$/i)?.[1];
  if (fromName) return fromName.toLowerCase();
  const base = mime?.split(";")[0]?.trim().toLowerCase();
  const map: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "audio/ogg": "ogg",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/aac": "aac",
    "audio/wav": "wav",
    "video/mp4": "mp4",
    "video/3gpp": "3gp",
    "application/pdf": "pdf",
  };
  return (base && map[base]) || "bin";
}

// ── Plantillas ──────────────────────────────────────────────────────────────

type TemplateComponentLike = { type?: string; text?: string; format?: string };

/** Texto del componente BODY de una plantilla (formato de la Graph API). */
export function templateBodyText(components: unknown): string {
  if (!Array.isArray(components)) return "";
  const body = (components as TemplateComponentLike[]).find(
    (c) => c?.type?.toUpperCase() === "BODY",
  );
  return body?.text ?? "";
}

/** Número de variables {{n}} que espera el texto. */
export function templateParamCount(text: string): number {
  const nums = [...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

/** Sustituye {{1}}, {{2}}… por los parámetros (los faltantes quedan visibles). */
export function renderTemplate(text: string, params: readonly string[]): string {
  return text.replace(
    /\{\{\s*(\d+)\s*\}\}/g,
    (match, n: string) => params[Number(n) - 1]?.trim() || match,
  );
}
