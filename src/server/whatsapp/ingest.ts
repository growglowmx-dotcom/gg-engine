import "server-only";

import { createHash } from "node:crypto";

import { whatsappAppSecret } from "@/lib/env";
import { adminDb } from "@/server/db/admin";
import * as s from "@/server/db/schema";
import { enqueue } from "@/server/jobs/enqueue";

import { verifySignature } from "./signature";

export const MAX_WEBHOOK_BYTES = 1024 * 1024;

export type IngestResult =
  | { status: 200; eventId: string | null; duplicate: boolean }
  | { status: 400 | 401 | 413 | 503; error: string };

/**
 * Recibe un webhook de WhatsApp: valida la firma, lo guarda en `webhook_events`
 * (dedupe por sha256 del cuerpo: los reintentos idénticos de Meta no se reprocesan)
 * y encola el procesamiento. Lo usan la ruta del webhook y el simulador integrado.
 */
export async function ingestWhatsAppWebhook(
  rawBody: string,
  signature: string | null,
): Promise<IngestResult> {
  if (Buffer.byteLength(rawBody) > MAX_WEBHOOK_BYTES)
    return { status: 413, error: "Cuerpo demasiado grande" };

  const secret = whatsappAppSecret();
  if (!secret) return { status: 503, error: "WHATSAPP_APP_SECRET no está configurado" };
  if (!verifySignature(rawBody, signature, secret)) return { status: 401, error: "Firma inválida" };

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { status: 400, error: "JSON inválido" };
  }

  const externalId = createHash("sha256").update(rawBody).digest("hex");
  const [row] = await adminDb()
    .insert(s.webhookEvents)
    .values({ provider: "whatsapp", externalId, payload, signatureValid: true })
    .onConflictDoNothing()
    .returning({ id: s.webhookEvents.id });

  if (!row) return { status: 200, eventId: null, duplicate: true };
  await enqueue("whatsapp/webhook.received", { eventId: row.id });
  return { status: 200, eventId: row.id, duplicate: false };
}
