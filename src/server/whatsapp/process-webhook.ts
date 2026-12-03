import "server-only";

import { and, asc, eq, ne, sql } from "drizzle-orm";

import {
  isOptInKeyword,
  isOptOutKeyword,
  messagePreview,
  shouldApplyStatus,
  type MessageStatus,
} from "@/domain/whatsapp";
import { normalizePhone } from "@/lib/phone";
import { asSystem } from "@/server/db/admin";
import type { Tx } from "@/server/db/client";
import * as s from "@/server/db/schema";
import { enqueue } from "@/server/jobs/enqueue";

import { describeEvents, parseWebhookPayload, type WebhookEvent } from "./payload";

type MessageEvent = Extract<WebhookEvent, { kind: "message" }>;
type StatusEvent = Extract<WebhookEvent, { kind: "status" }>;

type Account = { id: string; organizationId: string };

export type ProcessResult = {
  messagesInserted: number;
  duplicates: number;
  statusesApplied: number;
  ignored: string[];
};

/**
 * Procesa un webhook guardado en `webhook_events` (idempotente):
 * contacto → conversación (+ oportunidad si es nueva) → mensaje, y estados.
 * Corre como sistema (sin RLS): las organizaciones se resuelven por phone_number_id.
 */
export async function processWebhookEvent(eventId: string): Promise<ProcessResult | null> {
  const followUps: Array<() => Promise<void>> = [];

  try {
    const result = await asSystem("system", async (tx) => {
      const [event] = await tx
        .select()
        .from(s.webhookEvents)
        .where(eq(s.webhookEvents.id, eventId))
        .for("update");
      if (!event || event.processedAt) return null;

      const { events, skipped } = parseWebhookPayload(event.payload);
      const out: ProcessResult = {
        messagesInserted: 0,
        duplicates: 0,
        statusesApplied: 0,
        ignored: skipped,
      };
      const accounts = new Map<string, Account | null>();
      let orgId: string | null = null;

      for (const ev of events) {
        if (!accounts.has(ev.phoneNumberId)) {
          const [acc] = await tx
            .select({
              id: s.whatsappAccounts.id,
              organizationId: s.whatsappAccounts.organizationId,
            })
            .from(s.whatsappAccounts)
            .where(eq(s.whatsappAccounts.phoneNumberId, ev.phoneNumberId));
          accounts.set(ev.phoneNumberId, acc ?? null);
        }
        const account = accounts.get(ev.phoneNumberId);
        if (!account) {
          out.ignored.push(`phone_number_id desconocido: ${ev.phoneNumberId}`);
          continue;
        }
        orgId ??= account.organizationId;

        if (ev.kind === "message") {
          const r = await handleInbound(tx, account, ev);
          if (r.inserted) {
            out.messagesInserted += 1;
            if (r.mediaMessageId) {
              const id = r.mediaMessageId;
              followUps.push(() => enqueue("whatsapp/media.download", { messageId: id }));
            }
          } else {
            out.duplicates += 1;
          }
        } else if (await applyStatus(tx, ev)) {
          out.statusesApplied += 1;
        }
      }

      await tx
        .update(s.webhookEvents)
        .set({
          organizationId: orgId ?? event.organizationId,
          eventType: describeEvents(events),
          processedAt: new Date(),
          attempts: sql`${s.webhookEvents.attempts} + 1`,
          error: out.ignored.length ? out.ignored.join("; ").slice(0, 1000) : null,
        })
        .where(eq(s.webhookEvents.id, eventId));
      return out;
    });

    for (const job of followUps) await job();
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await asSystem("system", (tx) =>
      tx
        .update(s.webhookEvents)
        .set({ attempts: sql`${s.webhookEvents.attempts} + 1`, error: message.slice(0, 1000) })
        .where(eq(s.webhookEvents.id, eventId)),
    );
    throw error;
  }
}

/** Mensaje entrante. Devuelve si se insertó (false = duplicado por wamid). */
async function handleInbound(tx: Tx, account: Account, ev: MessageEvent) {
  const orgId = account.organizationId;
  const msg = ev.message;
  const phone = normalizePhone(ev.contact.waId) ?? `+${ev.contact.waId.replace(/\D/g, "")}`;

  // Duplicado: Meta reintenta el mismo wamid. Salimos antes de tocar contadores.
  const [dup] = await tx
    .select({ id: s.messages.id })
    .from(s.messages)
    .where(eq(s.messages.waMessageId, msg.waMessageId));
  if (dup) return { inserted: false as const };

  // 1) Contacto (dedupe por E.164 dentro de la organización).
  const [contact] = await tx
    .insert(s.contacts)
    .values({
      organizationId: orgId,
      phoneE164: phone,
      waId: ev.contact.waId,
      profileName: ev.contact.profileName,
      optInStatus: "opted_in",
      optInAt: msg.timestamp,
    })
    .onConflictDoUpdate({
      target: [s.contacts.organizationId, s.contacts.phoneE164],
      set: {
        waId: ev.contact.waId,
        profileName: sql`coalesce(excluded.profile_name, ${s.contacts.profileName})`,
        // Escribir por WhatsApp cuenta como opt-in, salvo que haya pedido la baja.
        optInStatus: sql`case when ${s.contacts.optInStatus} = 'unknown' then 'opted_in'::opt_in_status else ${s.contacts.optInStatus} end`,
        optInAt: sql`coalesce(${s.contacts.optInAt}, excluded.opt_in_at)`,
      },
    })
    .returning({
      id: s.contacts.id,
      name: s.contacts.name,
      profileName: s.contacts.profileName,
      phone: s.contacts.phoneE164,
    });

  // 2) Conversación abierta (o pausada) del contacto en este número.
  let [conversation] = await tx
    .select({ id: s.conversations.id, status: s.conversations.status })
    .from(s.conversations)
    .where(
      and(
        eq(s.conversations.contactId, contact!.id),
        eq(s.conversations.whatsappAccountId, account.id),
        ne(s.conversations.status, "closed"),
      ),
    );
  let isNew = false;
  if (!conversation) {
    const inserted = await tx
      .insert(s.conversations)
      .values({
        organizationId: orgId,
        contactId: contact!.id,
        whatsappAccountId: account.id,
        status: "open",
        handler: "ai",
      })
      .onConflictDoNothing()
      .returning({ id: s.conversations.id, status: s.conversations.status });
    if (inserted[0]) {
      conversation = inserted[0];
      isNew = true;
    } else {
      [conversation] = await tx
        .select({ id: s.conversations.id, status: s.conversations.status })
        .from(s.conversations)
        .where(
          and(
            eq(s.conversations.contactId, contact!.id),
            eq(s.conversations.whatsappAccountId, account.id),
            ne(s.conversations.status, "closed"),
          ),
        );
    }
  }
  const conversationId = conversation!.id;

  // 3) Oportunidad en la etapa inicial del pipeline por defecto (solo conversación nueva
  //    y si el contacto no tiene ya una oportunidad abierta).
  if (isNew) await ensureOpenOpportunity(tx, orgId, contact!, conversationId);

  // 4) Mensaje (dedupe definitivo por la restricción única de wa_message_id).
  const [inserted] = await tx
    .insert(s.messages)
    .values({
      organizationId: orgId,
      conversationId,
      waMessageId: msg.waMessageId,
      direction: "inbound",
      senderType: "contact",
      type: msg.type,
      body: msg.body,
      mediaId: msg.media?.id ?? null,
      mediaMime: msg.media?.mime ?? null,
      mediaFilename: msg.media?.filename ?? null,
      replyToWaMessageId: msg.replyToWaMessageId,
      status: "received",
      raw: msg.raw,
      createdAt: msg.timestamp,
    })
    .onConflictDoNothing()
    .returning({ id: s.messages.id });
  if (!inserted) return { inserted: false as const };

  // 5) Contadores y ventana de 24 h. `greatest` tolera mensajes que llegan desordenados.
  await tx
    .update(s.conversations)
    .set({
      status: "open",
      snoozedUntil: null,
      lastInboundAt: sql`greatest(${s.conversations.lastInboundAt}, ${msg.timestamp.toISOString()}::timestamptz)`,
      lastMessageAt: sql`greatest(${s.conversations.lastMessageAt}, ${msg.timestamp.toISOString()}::timestamptz)`,
      lastMessagePreview: sql`case when ${s.conversations.lastMessageAt} is null or ${s.conversations.lastMessageAt} <= ${msg.timestamp.toISOString()}::timestamptz then ${messagePreview(msg.type, msg.body)} else ${s.conversations.lastMessagePreview} end`,
      unreadCount: sql`${s.conversations.unreadCount} + 1`,
    })
    .where(eq(s.conversations.id, conversationId));

  // 6) Baja / alta por palabra clave.
  if (msg.type === "text" && isOptOutKeyword(msg.body)) {
    await tx
      .update(s.contacts)
      .set({ optInStatus: "opted_out", optInAt: null })
      .where(eq(s.contacts.id, contact!.id));
    await systemNote(
      tx,
      orgId,
      conversationId,
      "El contacto pidió la baja: no se le enviarán plantillas de marketing.",
    );
  } else if (msg.type === "text" && isOptInKeyword(msg.body)) {
    await tx
      .update(s.contacts)
      .set({ optInStatus: "opted_in", optInAt: msg.timestamp })
      .where(eq(s.contacts.id, contact!.id));
    await systemNote(tx, orgId, conversationId, "El contacto volvió a suscribirse.");
  }

  return { inserted: true as const, mediaMessageId: msg.media ? inserted.id : null };
}

async function ensureOpenOpportunity(
  tx: Tx,
  orgId: string,
  contact: { id: string; name: string | null; profileName: string | null; phone: string },
  conversationId: string,
) {
  const [open] = await tx
    .select({ id: s.opportunities.id })
    .from(s.opportunities)
    .innerJoin(s.stages, eq(s.stages.id, s.opportunities.stageId))
    .where(and(eq(s.opportunities.contactId, contact.id), eq(s.stages.kind, "open")))
    .limit(1);
  if (open) {
    await tx
      .update(s.opportunities)
      .set({ conversationId })
      .where(and(eq(s.opportunities.id, open.id), sql`${s.opportunities.conversationId} is null`));
    return;
  }
  const [firstStage] = await tx
    .select({ stageId: s.stages.id, pipelineId: s.pipelines.id })
    .from(s.pipelines)
    .innerJoin(s.stages, eq(s.stages.pipelineId, s.pipelines.id))
    .where(and(eq(s.pipelines.organizationId, orgId), eq(s.stages.kind, "open")))
    .orderBy(sql`${s.pipelines.isDefault} desc`, asc(s.pipelines.position), asc(s.stages.position))
    .limit(1);
  if (!firstStage) return;
  const [org] = await tx
    .select({ currency: s.organizations.currency })
    .from(s.organizations)
    .where(eq(s.organizations.id, orgId));
  await tx.insert(s.opportunities).values({
    organizationId: orgId,
    contactId: contact.id,
    conversationId,
    pipelineId: firstStage.pipelineId,
    stageId: firstStage.stageId,
    title: `Lead de ${contact.name ?? contact.profileName ?? contact.phone}`,
    currency: org?.currency ?? "MXN",
  });
}

async function systemNote(tx: Tx, orgId: string, conversationId: string, body: string) {
  await tx.insert(s.messages).values({
    organizationId: orgId,
    conversationId,
    direction: "outbound",
    senderType: "system",
    type: "text",
    body,
    isInternalNote: true,
    status: "sent",
  });
}

/** Estado de un mensaje saliente. Solo avanza (ver `shouldApplyStatus`). */
async function applyStatus(tx: Tx, ev: StatusEvent): Promise<boolean> {
  const [msg] = await tx
    .select({ id: s.messages.id, status: s.messages.status })
    .from(s.messages)
    .where(eq(s.messages.waMessageId, ev.waMessageId))
    .for("update");
  if (!msg || !shouldApplyStatus(msg.status as MessageStatus, ev.status)) return false;

  const at = ev.timestamp;
  await tx
    .update(s.messages)
    .set({
      status: ev.status,
      sentAt: sql`coalesce(${s.messages.sentAt}, ${at.toISOString()}::timestamptz)`,
      ...(ev.status === "delivered" || ev.status === "read"
        ? {
            deliveredAt: sql`coalesce(${s.messages.deliveredAt}, ${at.toISOString()}::timestamptz)`,
          }
        : {}),
      ...(ev.status === "read" ? { readAt: at } : {}),
      ...(ev.status === "failed" ? { error: ev.error ?? { message: "Error desconocido" } } : {}),
    })
    .where(eq(s.messages.id, msg.id));
  return true;
}

/** Usado por el mock y los tests: aplica un estado sin pasar por un webhook. */
export async function applyStatusDirect(ev: Omit<StatusEvent, "kind" | "phoneNumberId">) {
  return asSystem("system", (tx) => applyStatus(tx, { ...ev, kind: "status", phoneNumberId: "" }));
}
