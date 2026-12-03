import "server-only";

import { eq } from "drizzle-orm";

import { extensionForMime } from "@/domain/whatsapp";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { asSystem } from "@/server/db/admin";
import * as s from "@/server/db/schema";

import { getWhatsAppClient } from "./client";

/** Bucket privado (drizzle/0003): solo se lee con URLs firmadas tras validar RLS. */
export const MEDIA_BUCKET = "whatsapp-media";
/** Adjuntos que sube el equipo (límite de WhatsApp para imágenes/audio/video). */
export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;
/** Medios entrantes: los documentos de WhatsApp llegan hasta 100 MB (límite del bucket). */
const MAX_INBOUND_BYTES = 100 * 1024 * 1024;

export function mediaPath(orgId: string, conversationId: string, messageId: string, ext: string) {
  return `${orgId}/${conversationId}/${messageId}.${ext}`;
}

/** Descarga un medio entrante de la Graph API y lo guarda en Storage. Idempotente. */
export async function downloadInboundMedia(messageId: string) {
  const [msg] = await asSystem("system", (tx) =>
    tx
      .select({
        id: s.messages.id,
        organizationId: s.messages.organizationId,
        conversationId: s.messages.conversationId,
        mediaId: s.messages.mediaId,
        mediaPath: s.messages.mediaPath,
        mediaMime: s.messages.mediaMime,
        mediaFilename: s.messages.mediaFilename,
        phoneNumberId: s.whatsappAccounts.phoneNumberId,
      })
      .from(s.messages)
      .innerJoin(s.conversations, eq(s.conversations.id, s.messages.conversationId))
      .innerJoin(s.whatsappAccounts, eq(s.whatsappAccounts.id, s.conversations.whatsappAccountId))
      .where(eq(s.messages.id, messageId)),
  );
  if (!msg || msg.mediaPath || !msg.mediaId) return { skipped: true };

  const client = getWhatsAppClient({ phoneNumberId: msg.phoneNumberId });
  const { data, mime } = await client.downloadMedia(msg.mediaId);
  if (data.byteLength > MAX_INBOUND_BYTES) throw new Error("El archivo excede el tamaño permitido");

  const path = mediaPath(
    msg.organizationId,
    msg.conversationId,
    msg.id,
    extensionForMime(mime, msg.mediaFilename),
  );
  const { error } = await createSupabaseAdminClient()
    .storage.from(MEDIA_BUCKET)
    .upload(path, data, { contentType: mime, upsert: true });
  if (error) throw new Error(`Storage: ${error.message}`);

  await asSystem("system", (tx) =>
    tx
      .update(s.messages)
      .set({ mediaPath: path, mediaMime: mime })
      .where(eq(s.messages.id, msg.id)),
  );
  return { path };
}

/** Sube un archivo saliente (adjunto del asesor) a Storage. */
export async function uploadOutboundMedia(path: string, data: Uint8Array, mime: string) {
  const { error } = await createSupabaseAdminClient()
    .storage.from(MEDIA_BUCKET)
    .upload(path, data, { contentType: mime, upsert: true });
  if (error) throw new Error(`Storage: ${error.message}`);
}

/** URL firmada de corta duración (5 min). Llamar solo tras validar visibilidad con RLS. */
export async function signedMediaUrl(path: string, expiresIn = 300) {
  const { data, error } = await createSupabaseAdminClient()
    .storage.from(MEDIA_BUCKET)
    .createSignedUrl(path, expiresIn);
  if (error || !data) throw new Error(`Storage: ${error?.message ?? "sin URL"}`);
  return data.signedUrl;
}
