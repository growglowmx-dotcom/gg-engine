import "server-only";

import { and, asc, eq, sql } from "drizzle-orm";

import { toWaId } from "@/lib/phone";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { asSystem } from "@/server/db/admin";
import { getDb } from "@/server/db/client";
import * as s from "@/server/db/schema";

import { getWhatsAppClient, type TemplateComponent, type WhatsAppClient } from "./client";
import { MEDIA_BUCKET } from "./media";
import { applyStatusDirect } from "./process-webhook";

type QueuedMessage = typeof s.messages.$inferSelect;

/**
 * Envía, en orden de creación, los mensajes `queued` de una conversación.
 * Un advisory lock por conversación garantiza un solo "drenado" a la vez (en
 * modo inline varias peticiones pueden encolar en paralelo). Idempotente: lo
 * ya enviado deja de estar `queued`.
 */
export async function drainOutbox(conversationId: string) {
  // Mock: estados simulados pendientes. Se esperan fuera de la transacción (sin
  // retener el lock) y dentro del job, porque en serverless la función se congela
  // al terminar y un setTimeout suelto nunca se ejecutaría.
  const simulated: Promise<void>[] = [];
  const result = await getDb().transaction(async (lockTx) => {
    await lockTx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`outbox:${conversationId}`}))`,
    );

    const [conv] = await getDb()
      .select({
        phone: s.contacts.phoneE164,
        waId: s.contacts.waId,
        phoneNumberId: s.whatsappAccounts.phoneNumberId,
      })
      .from(s.conversations)
      .innerJoin(s.contacts, eq(s.contacts.id, s.conversations.contactId))
      .innerJoin(s.whatsappAccounts, eq(s.whatsappAccounts.id, s.conversations.whatsappAccountId))
      .where(eq(s.conversations.id, conversationId));
    if (!conv) return { sent: 0, failed: 0 };

    const client = getWhatsAppClient({ phoneNumberId: conv.phoneNumberId });
    const to = conv.waId ?? toWaId(conv.phone);
    let sent = 0;
    let failed = 0;

    // Uno por uno: si un envío falla con error reintentable, se corta para conservar el orden.
    for (;;) {
      const [msg] = await getDb()
        .select()
        .from(s.messages)
        .where(
          and(
            eq(s.messages.conversationId, conversationId),
            eq(s.messages.status, "queued"),
            eq(s.messages.direction, "outbound"),
            eq(s.messages.isInternalNote, false),
          ),
        )
        .orderBy(asc(s.messages.createdAt), asc(s.messages.id))
        .limit(1);
      if (!msg) break;

      try {
        const { waMessageId } = await sendOne(client, to, msg);
        await markSent(msg, conversationId, waMessageId);
        sent += 1;
        if (client.mode === "mock") simulated.push(simulateDelivery(waMessageId));
      } catch (error) {
        const retryable = (error as { retryable?: boolean }).retryable === true;
        await asSystem("system", (tx) =>
          tx
            .update(s.messages)
            .set({
              status: retryable ? "queued" : "failed",
              error: {
                message: error instanceof Error ? error.message : String(error),
                code: (error as { code?: number }).code ?? null,
              },
            })
            .where(eq(s.messages.id, msg.id)),
        );
        if (retryable) throw error; // Inngest reintenta el drenado completo.
        failed += 1;
      }
    }
    return { sent, failed };
  });
  await Promise.all(simulated);
  return result;
}

async function sendOne(client: WhatsAppClient, to: string, msg: QueuedMessage) {
  if (msg.type === "template") {
    return client.sendTemplate(to, {
      name: msg.templateName!,
      language: (msg.raw as { language?: string } | null)?.language ?? "es_MX",
      components: buildTemplateComponents(msg.templateParams),
    });
  }
  if (msg.type === "text") {
    return client.sendText(to, msg.body ?? "", { replyTo: msg.replyToWaMessageId });
  }
  if (
    msg.type === "image" ||
    msg.type === "audio" ||
    msg.type === "video" ||
    msg.type === "document"
  ) {
    let mediaId = msg.mediaId;
    if (!mediaId && msg.mediaPath) {
      const { data, error } = await createSupabaseAdminClient()
        .storage.from(MEDIA_BUCKET)
        .download(msg.mediaPath);
      if (error || !data)
        throw new Error(`No se pudo leer el archivo: ${error?.message ?? "vacío"}`);
      const uploaded = await client.uploadMedia(
        new Uint8Array(await data.arrayBuffer()),
        msg.mediaMime ?? data.type,
        msg.mediaFilename ?? "archivo",
      );
      mediaId = uploaded.mediaId;
      await asSystem("system", (tx) =>
        tx.update(s.messages).set({ mediaId }).where(eq(s.messages.id, msg.id)),
      );
    }
    return client.sendMedia(to, {
      type: msg.type,
      mediaId: mediaId ?? undefined,
      caption: msg.body ?? undefined,
      filename: msg.mediaFilename ?? undefined,
    });
  }
  throw Object.assign(new Error(`Tipo de mensaje no enviable: ${msg.type}`), { retryable: false });
}

/** templateParams = { body: ["Ana", "15 %"], header?: [...] } → componentes de la Graph API. */
export function buildTemplateComponents(params: unknown): TemplateComponent[] {
  const p = (params ?? {}) as { body?: string[]; header?: string[] };
  const out: TemplateComponent[] = [];
  if (p.header?.length) {
    out.push({ type: "header", parameters: p.header.map((text) => ({ type: "text", text })) });
  }
  if (p.body?.length) {
    out.push({ type: "body", parameters: p.body.map((text) => ({ type: "text", text })) });
  }
  return out;
}

async function markSent(msg: QueuedMessage, conversationId: string, waMessageId: string) {
  const now = new Date();
  await asSystem("system", async (tx) => {
    await tx
      .update(s.messages)
      .set({ waMessageId, status: "sent", sentAt: now, error: null })
      .where(eq(s.messages.id, msg.id));
    // Primera respuesta (cualquiera) y primera respuesta humana: métricas de la Fase 6.
    await tx
      .update(s.conversations)
      .set({
        firstResponseAt: sql`coalesce(${s.conversations.firstResponseAt}, ${now.toISOString()}::timestamptz)`,
        ...(msg.senderType === "user"
          ? {
              firstHumanResponseAt: sql`coalesce(${s.conversations.firstHumanResponseAt}, ${now.toISOString()}::timestamptz)`,
            }
          : {}),
      })
      .where(eq(s.conversations.id, conversationId));
  });
}

/** Mock: simula los webhooks de estado de Meta (entregado a 1.5 s, leído a 4 s). */
export const MOCK_DELIVERY_MS = { delivered: 1500, read: 4000 } as const;

async function simulateDelivery(waMessageId: string): Promise<void> {
  const start = Date.now();
  for (const status of ["delivered", "read"] as const) {
    const wait = MOCK_DELIVERY_MS[status] - (Date.now() - start);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    await applyStatusDirect({ waMessageId, status, timestamp: new Date(), error: null }).catch(
      (e) => console.error("[mock] estado simulado falló", e),
    );
  }
}
