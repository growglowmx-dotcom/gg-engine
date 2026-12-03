"use server";

import { randomUUID } from "node:crypto";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  canSend,
  extensionForMime,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  messagePreview,
  renderTemplate,
  templateBodyText,
} from "@/domain/whatsapp";
import { fail, type ActionResult } from "@/lib/action-result";
import { can } from "@/server/auth/permissions";
import { requirePermission, type Session } from "@/server/auth/session";
import type { Tx } from "@/server/db/client";
import { dbErrorMessage } from "@/server/db/errors";
import { asUser } from "@/server/db/rls";
import * as s from "@/server/db/schema";
import { enqueue } from "@/server/jobs/enqueue";
import { LIMITS, rateLimit } from "@/server/services/rate-limit";
import { mediaPath, uploadOutboundMedia } from "@/server/whatsapp/media";

const uuid = z.uuid();

/** Conversación visible (RLS) con lo necesario para validar un envío. */
async function loadConversation(tx: Tx, session: Session, conversationId: string) {
  const [row] = await tx
    .select({
      id: s.conversations.id,
      status: s.conversations.status,
      handler: s.conversations.handler,
      assignedMembershipId: s.conversations.assignedMembershipId,
      whatsappAccountId: s.conversations.whatsappAccountId,
      lastInboundAt: s.conversations.lastInboundAt,
      optInStatus: s.contacts.optInStatus,
      contactName: s.contacts.name,
      profileName: s.contacts.profileName,
    })
    .from(s.conversations)
    .innerJoin(s.contacts, eq(s.contacts.id, s.conversations.contactId))
    .where(
      and(
        eq(s.conversations.id, conversationId),
        eq(s.conversations.organizationId, session.org.id),
      ),
    );
  return row ?? null;
}

type LoadedConversation = NonNullable<Awaited<ReturnType<typeof loadConversation>>>;

/**
 * Tras un envío humano: la conversación pasa a manos de quien respondió (si no
 * tenía responsable) y la IA se pausa.
 */
async function touchAfterOutbound(
  tx: Tx,
  session: Session,
  conv: LoadedConversation,
  preview: string,
) {
  const takeAssignment = !conv.assignedMembershipId;
  await tx
    .update(s.conversations)
    .set({
      handler: "human",
      aiPaused: true,
      unreadCount: 0,
      lastMessageAt: new Date(),
      lastMessagePreview: preview,
      ...(takeAssignment ? { assignedMembershipId: session.membershipId } : {}),
    })
    .where(eq(s.conversations.id, conv.id));
}

async function guardSend(session: Session): Promise<string | null> {
  const allowed = await rateLimit(
    `send:${session.userId}`,
    LIMITS.send.max,
    LIMITS.send.windowSeconds,
  );
  return allowed ? null : "Estás enviando demasiados mensajes. Espera un minuto.";
}

function done() {
  revalidatePath("/inbox");
}

// ── Texto ───────────────────────────────────────────────────────────────────

const textSchema = z.object({
  conversationId: uuid,
  body: z.string().trim().min(1, "Escribe un mensaje").max(4096, "Máximo 4096 caracteres"),
  replyTo: z.string().max(200).nullish(),
});

export async function sendTextMessage(input: z.input<typeof textSchema>): Promise<ActionResult> {
  const session = await requirePermission("inbox.view");
  const parsed = textSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const { conversationId, body, replyTo } = parsed.data;
  const limited = await guardSend(session);
  if (limited) return fail(limited);

  try {
    const result = await asUser(session.claims, async (tx) => {
      const conv = await loadConversation(tx, session, conversationId);
      if (!conv) return fail("No tienes acceso a esta conversación");
      const check = canSend({
        kind: "text",
        lastInboundAt: conv.lastInboundAt,
        optInStatus: conv.optInStatus,
        conversationStatus: conv.status,
      });
      if (!check.ok) return fail(check.reason);

      await tx.insert(s.messages).values({
        organizationId: session.org.id,
        conversationId,
        direction: "outbound",
        senderType: "user",
        senderMembershipId: session.membershipId,
        type: "text",
        body,
        replyToWaMessageId: replyTo ?? null,
        status: "queued",
      });
      await touchAfterOutbound(tx, session, conv, messagePreview("text", body));
      return { ok: true as const };
    });
    if (!result.ok) return result;
    await enqueue("whatsapp/outbox.drain", { conversationId });
    done();
    return result;
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudo enviar el mensaje"));
  }
}

// ── Adjuntos ────────────────────────────────────────────────────────────────

const ALLOWED_MIME: Record<string, "image" | "audio" | "video" | "document"> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "audio/ogg": "audio",
  "audio/mpeg": "audio",
  "audio/mp4": "audio",
  "audio/aac": "audio",
  "video/mp4": "video",
  "application/pdf": "document",
  "application/msword": "document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "document",
  "application/vnd.ms-excel": "document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "document",
  "text/plain": "document",
};

export async function sendMediaMessage(formData: FormData): Promise<ActionResult> {
  const session = await requirePermission("inbox.view");
  const conversationId = uuid.safeParse(formData.get("conversationId"));
  const file = formData.get("file");
  const caption =
    String(formData.get("caption") ?? "")
      .trim()
      .slice(0, 1024) || null;
  if (!conversationId.success || !(file instanceof File)) return fail("Datos inválidos");
  const mime = file.type.split(";")[0]!.toLowerCase();
  const type = ALLOWED_MIME[mime];
  if (!type) return fail("Tipo de archivo no permitido (imágenes, audio, video MP4, PDF u Office)");
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES)
    return fail(`El archivo debe pesar menos de ${MAX_UPLOAD_LABEL}`);
  const limited = await guardSend(session);
  if (limited) return fail(limited);

  const id = conversationId.data;
  try {
    // 1) Validar acceso y ventana con RLS antes de subir nada.
    const conv = await asUser(session.claims, (tx) => loadConversation(tx, session, id));
    if (!conv) return fail("No tienes acceso a esta conversación");
    const check = canSend({
      kind: "media",
      lastInboundAt: conv.lastInboundAt,
      optInStatus: conv.optInStatus,
      conversationStatus: conv.status,
    });
    if (!check.ok) return fail(check.reason);

    // 2) Subir a Storage (bucket privado) y 3) registrar el mensaje con RLS.
    const messageId = randomUUID();
    const path = mediaPath(session.org.id, id, messageId, extensionForMime(mime, file.name));
    await uploadOutboundMedia(path, new Uint8Array(await file.arrayBuffer()), mime);

    await asUser(session.claims, async (tx) => {
      await tx.insert(s.messages).values({
        id: messageId,
        organizationId: session.org.id,
        conversationId: id,
        direction: "outbound",
        senderType: "user",
        senderMembershipId: session.membershipId,
        type,
        body: caption,
        mediaPath: path,
        mediaMime: mime,
        mediaFilename: file.name.slice(0, 200),
        status: "queued",
      });
      await touchAfterOutbound(tx, session, conv, messagePreview(type, caption));
    });
    await enqueue("whatsapp/outbox.drain", { conversationId: id });
    done();
    return { ok: true };
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudo enviar el archivo"));
  }
}

// ── Plantillas ──────────────────────────────────────────────────────────────

const templateSchema = z.object({
  conversationId: uuid,
  templateId: uuid,
  params: z.array(z.string().trim().min(1, "Completa todas las variables").max(500)).max(10),
});

export async function sendTemplateMessage(
  input: z.input<typeof templateSchema>,
): Promise<ActionResult> {
  const session = await requirePermission("inbox.view");
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const { conversationId, templateId, params } = parsed.data;
  const limited = await guardSend(session);
  if (limited) return fail(limited);

  try {
    const result = await asUser(session.claims, async (tx) => {
      const conv = await loadConversation(tx, session, conversationId);
      if (!conv) return fail("No tienes acceso a esta conversación");
      const [tpl] = await tx
        .select()
        .from(s.whatsappTemplates)
        .where(
          and(
            eq(s.whatsappTemplates.id, templateId),
            eq(s.whatsappTemplates.organizationId, session.org.id),
          ),
        );
      if (!tpl || tpl.whatsappAccountId !== conv.whatsappAccountId)
        return fail("Plantilla no encontrada");
      const check = canSend({
        kind: "template",
        lastInboundAt: conv.lastInboundAt,
        optInStatus: conv.optInStatus,
        conversationStatus: conv.status,
        templateCategory: tpl.category,
        templateStatus: tpl.status,
      });
      if (!check.ok) return fail(check.reason);

      const body = renderTemplate(templateBodyText(tpl.components), params);
      await tx.insert(s.messages).values({
        organizationId: session.org.id,
        conversationId,
        direction: "outbound",
        senderType: "user",
        senderMembershipId: session.membershipId,
        type: "template",
        body,
        templateName: tpl.name,
        templateParams: { body: params },
        raw: { language: tpl.language },
        status: "queued",
      });
      await touchAfterOutbound(tx, session, conv, messagePreview("template", body));
      return { ok: true as const };
    });
    if (!result.ok) return result;
    await enqueue("whatsapp/outbox.drain", { conversationId });
    done();
    return result;
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudo enviar la plantilla"));
  }
}

// ── Nota interna ────────────────────────────────────────────────────────────

const noteSchema = z.object({
  conversationId: uuid,
  body: z.string().trim().min(1, "Escribe la nota").max(4000),
});

export async function addInternalNote(input: z.input<typeof noteSchema>): Promise<ActionResult> {
  const session = await requirePermission("inbox.view");
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos");
  try {
    return await asUser(session.claims, async (tx) => {
      const conv = await loadConversation(tx, session, parsed.data.conversationId);
      if (!conv) return fail("No tienes acceso a esta conversación");
      // RLS (messages_insert): solo salientes propios; la nota nunca sale a WhatsApp.
      await tx.insert(s.messages).values({
        organizationId: session.org.id,
        conversationId: conv.id,
        direction: "outbound",
        senderType: "user",
        senderMembershipId: session.membershipId,
        type: "text",
        body: parsed.data.body,
        isInternalNote: true,
        status: "sent",
      });
      done();
      return { ok: true as const };
    });
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudo guardar la nota"));
  }
}

// ── Control de la conversación ──────────────────────────────────────────────

/** "Tomar control" (la IA deja de responder) o "Devolver a la IA". */
export async function setConversationHandler(
  conversationId: string,
  handler: "human" | "ai",
): Promise<ActionResult> {
  const session = await requirePermission("inbox.view");
  if (!uuid.safeParse(conversationId).success) return fail("Datos inválidos");
  try {
    return await asUser(session.claims, async (tx) => {
      const conv = await loadConversation(tx, session, conversationId);
      if (!conv) return fail("No tienes acceso a esta conversación");
      const assignToMe =
        handler === "human" && !conv.assignedMembershipId && session.role !== "marketing";
      const updated = await tx
        .update(s.conversations)
        .set({
          handler,
          aiPaused: handler === "human",
          ...(assignToMe ? { assignedMembershipId: session.membershipId } : {}),
        })
        .where(eq(s.conversations.id, conversationId))
        .returning({ id: s.conversations.id });
      if (!updated.length) return fail("No tienes permiso para modificar esta conversación");
      await tx.insert(s.messages).values({
        organizationId: session.org.id,
        conversationId,
        direction: "outbound",
        senderType: "user",
        senderMembershipId: session.membershipId,
        type: "text",
        body:
          handler === "human"
            ? "Tomó el control de la conversación."
            : "Devolvió la conversación a la IA.",
        isInternalNote: true,
        status: "sent",
      });
      done();
      return { ok: true as const };
    });
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudo cambiar quién responde"));
  }
}

const assignSchema = z.object({ conversationId: uuid, membershipId: uuid.nullable() });

/** Asignar / reasignar (gerentes y admin). Registra el historial de asignación. */
export async function assignConversation(
  input: z.input<typeof assignSchema>,
): Promise<ActionResult> {
  const session = await requirePermission("inbox.view");
  if (!can(session.role, "leads.reassign", session.org.flags))
    return fail("Solo gerentes pueden reasignar");
  const parsed = assignSchema.safeParse(input);
  if (!parsed.success) return fail("Datos inválidos");
  const { conversationId, membershipId } = parsed.data;
  try {
    return await asUser(session.claims, async (tx) => {
      if (membershipId) {
        const [m] = await tx
          .select({ id: s.memberships.id })
          .from(s.memberships)
          .where(
            and(
              eq(s.memberships.id, membershipId),
              eq(s.memberships.organizationId, session.org.id),
              eq(s.memberships.isActive, true),
              inArray(s.memberships.role, ["agent", "manager", "admin"]),
            ),
          );
        if (!m) return fail("Ese usuario no puede recibir conversaciones");
      }
      const updated = await tx
        .update(s.conversations)
        .set({ assignedMembershipId: membershipId })
        .where(
          and(
            eq(s.conversations.id, conversationId),
            eq(s.conversations.organizationId, session.org.id),
          ),
        )
        .returning({ id: s.conversations.id, contactId: s.conversations.contactId });
      if (!updated.length) return fail("Conversación no encontrada");
      // El responsable de la oportunidad abierta sigue a la conversación.
      await tx
        .update(s.opportunities)
        .set({ ownerMembershipId: membershipId })
        .where(
          and(
            eq(s.opportunities.conversationId, conversationId),
            sql`${s.opportunities.wonAt} is null and ${s.opportunities.lostAt} is null`,
          ),
        );
      done();
      return { ok: true as const };
    });
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudo asignar la conversación"));
  }
}

export async function markConversationRead(conversationId: string): Promise<ActionResult> {
  const session = await requirePermission("inbox.view");
  if (!uuid.safeParse(conversationId).success) return fail("Datos inválidos");
  try {
    await asUser(session.claims, (tx) =>
      tx
        .update(s.conversations)
        .set({ unreadCount: 0 })
        .where(
          and(
            eq(s.conversations.id, conversationId),
            eq(s.conversations.organizationId, session.org.id),
            sql`${s.conversations.unreadCount} > 0`,
          ),
        ),
    );
    return { ok: true };
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudo marcar como leída"));
  }
}

export async function setConversationStatus(
  conversationId: string,
  status: "open" | "closed",
): Promise<ActionResult> {
  const session = await requirePermission("inbox.view");
  if (!uuid.safeParse(conversationId).success) return fail("Datos inválidos");
  try {
    const updated = await asUser(session.claims, (tx) =>
      tx
        .update(s.conversations)
        .set({ status, ...(status === "closed" ? { unreadCount: 0 } : {}) })
        .where(
          and(
            eq(s.conversations.id, conversationId),
            eq(s.conversations.organizationId, session.org.id),
          ),
        )
        .returning({ id: s.conversations.id }),
    );
    if (!updated.length) return fail("No tienes permiso para modificar esta conversación");
    done();
    return { ok: true };
  } catch (error) {
    const message = dbErrorMessage(error, "No se pudo cambiar el estado");
    return fail(
      message.startsWith("Ya existe")
        ? "Ya hay otra conversación abierta con este contacto"
        : message,
    );
  }
}

const tagsSchema = z.object({ conversationId: uuid, tagIds: z.array(uuid).max(20) });

export async function setConversationTags(
  input: z.input<typeof tagsSchema>,
): Promise<ActionResult> {
  const session = await requirePermission("inbox.view");
  const parsed = tagsSchema.safeParse(input);
  if (!parsed.success) return fail("Datos inválidos");
  const { conversationId, tagIds } = parsed.data;
  try {
    return await asUser(session.claims, async (tx) => {
      const conv = await loadConversation(tx, session, conversationId);
      if (!conv) return fail("No tienes acceso a esta conversación");
      await tx
        .delete(s.conversationTags)
        .where(eq(s.conversationTags.conversationId, conversationId));
      if (tagIds.length) {
        await tx
          .insert(s.conversationTags)
          .values(
            tagIds.map((tagId) => ({ organizationId: session.org.id, conversationId, tagId })),
          );
      }
      done();
      return { ok: true as const };
    });
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudieron guardar las etiquetas"));
  }
}
