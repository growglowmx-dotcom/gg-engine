"use server";

import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { fail, type ActionResult } from "@/lib/action-result";
import { simulatorEnabled, whatsappAppSecret, whatsappMode } from "@/lib/env";
import { requirePermission } from "@/server/auth/session";
import { adminDb } from "@/server/db/admin";
import { dbErrorMessage } from "@/server/db/errors";
import { asUser } from "@/server/db/rls";
import * as s from "@/server/db/schema";
import { enqueue } from "@/server/jobs/enqueue";
import { getWhatsAppClient } from "@/server/whatsapp/client";
import { inboundMessagePayload, type InboundContent } from "@/server/whatsapp/fixtures";
import { ingestWhatsAppWebhook } from "@/server/whatsapp/ingest";
import { signPayload } from "@/server/whatsapp/signature";

const accountSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, "Ponle un nombre").max(80),
  displayPhone: z.string().trim().min(5, "Teléfono inválido").max(30),
  phoneNumberId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_]{3,40}$/, "phone_number_id inválido"),
  wabaId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_]{3,40}$/, "WABA ID inválido"),
});

export async function updateWhatsAppAccount(
  input: z.input<typeof accountSchema>,
): Promise<ActionResult> {
  const session = await requirePermission("settings.whatsapp");
  const parsed = accountSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const { id, ...values } = parsed.data;
  try {
    const updated = await asUser(session.claims, (tx) =>
      tx
        .update(s.whatsappAccounts)
        .set(values)
        .where(
          and(eq(s.whatsappAccounts.id, id), eq(s.whatsappAccounts.organizationId, session.org.id)),
        )
        .returning({ id: s.whatsappAccounts.id }),
    );
    if (!updated.length) return fail("No tienes permiso para editar este número");
    revalidatePath("/settings/whatsapp");
    return { ok: true };
  } catch (error) {
    const message = dbErrorMessage(error, "No se pudo guardar");
    return fail(
      message.startsWith("Ya existe") ? "Ese phone_number_id ya está registrado" : message,
    );
  }
}

/** Trae las plantillas de Meta (Graph API) y las guarda. En modo mock no hay nada que traer. */
export async function syncTemplates(accountId: string): Promise<ActionResult<{ count: number }>> {
  const session = await requirePermission("settings.whatsapp");
  if (!z.uuid().safeParse(accountId).success) return fail("Datos inválidos");
  if (whatsappMode() === "mock") {
    return fail(
      "Modo simulado: las plantillas vienen de los datos de prueba. Configura WHATSAPP_ACCESS_TOKEN para sincronizar con Meta.",
    );
  }
  try {
    const [account] = await asUser(session.claims, (tx) =>
      tx
        .select()
        .from(s.whatsappAccounts)
        .where(
          and(
            eq(s.whatsappAccounts.id, accountId),
            eq(s.whatsappAccounts.organizationId, session.org.id),
          ),
        ),
    );
    if (!account) return fail("Número no encontrado");

    const remote = await getWhatsAppClient(account).listTemplates(account.wabaId);
    const STATUS = new Set(["approved", "pending", "rejected", "paused", "disabled"]);
    const CATEGORY = new Set(["marketing", "utility", "authentication"]);
    await asUser(session.claims, async (tx) => {
      for (const t of remote) {
        const category = t.category.toLowerCase();
        const status = t.status.toLowerCase();
        const values = {
          organizationId: session.org.id,
          whatsappAccountId: account.id,
          externalId: t.id,
          name: t.name,
          language: t.language,
          category: (CATEGORY.has(category) ? category : "utility") as
            "marketing" | "utility" | "authentication",
          status: (STATUS.has(status) ? status : "pending") as "approved" | "pending",
          components: t.components,
        };
        await tx
          .insert(s.whatsappTemplates)
          .values(values)
          .onConflictDoUpdate({
            target: [
              s.whatsappTemplates.whatsappAccountId,
              s.whatsappTemplates.name,
              s.whatsappTemplates.language,
            ],
            set: {
              externalId: values.externalId,
              category: values.category,
              status: values.status,
              components: values.components,
            },
          });
      }
      await tx
        .update(s.whatsappAccounts)
        .set({ status: "connected" })
        .where(eq(s.whatsappAccounts.id, account.id));
    });
    revalidatePath("/settings/whatsapp");
    return { ok: true, data: { count: remote.length } };
  } catch (error) {
    return fail(
      error instanceof Error ? `Meta respondió: ${error.message}` : "No se pudo sincronizar",
    );
  }
}

/** Reprocesa webhooks pendientes (p. ej. tras un error) de los números de la organización. */
export async function reprocessPendingWebhooks(): Promise<ActionResult<{ count: number }>> {
  const session = await requirePermission("settings.whatsapp");
  const accounts = await asUser(session.claims, (tx) =>
    tx
      .select({ phoneNumberId: s.whatsappAccounts.phoneNumberId })
      .from(s.whatsappAccounts)
      .where(eq(s.whatsappAccounts.organizationId, session.org.id)),
  );
  const ids = accounts.map((a) => a.phoneNumberId);
  if (!ids.length) return { ok: true, data: { count: 0 } };

  // webhook_events no es legible para la org si aún no se le asignó: se busca como sistema
  // y solo por los phone_number_id que pertenecen a esta organización.
  const pending = await adminDb()
    .select({ id: s.webhookEvents.id })
    .from(s.webhookEvents)
    .where(
      and(
        isNull(s.webhookEvents.processedAt),
        or(
          eq(s.webhookEvents.organizationId, session.org.id),
          and(
            isNull(s.webhookEvents.organizationId),
            inArray(
              sql<string>`${s.webhookEvents.payload} #>> '{entry,0,changes,0,value,metadata,phone_number_id}'`,
              ids,
            ),
          ),
        ),
      ),
    )
    .limit(200);
  for (const e of pending) await enqueue("whatsapp/webhook.received", { eventId: e.id });
  revalidatePath("/settings/whatsapp");
  return { ok: true, data: { count: pending.length } };
}

// ── Simulador ───────────────────────────────────────────────────────────────

const simSchema = z.object({
  accountId: z.uuid(),
  from: z
    .string()
    .trim()
    .regex(/^\+?\d{10,15}$/, "Teléfono inválido (solo dígitos, con lada)"),
  name: z.string().trim().max(80).default("Cliente de prueba"),
  type: z.enum(["text", "image", "audio", "document", "location", "referral"]),
  body: z.string().trim().max(1000).default(""),
  adId: z.string().trim().max(40).optional(),
});

export async function simulateInbound(input: z.input<typeof simSchema>): Promise<ActionResult> {
  const session = await requirePermission("settings.whatsapp");
  if (!simulatorEnabled()) return fail("El simulador está deshabilitado en producción");
  const parsed = simSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const d = parsed.data;

  const [account] = await asUser(session.claims, (tx) =>
    tx
      .select({
        phoneNumberId: s.whatsappAccounts.phoneNumberId,
        displayPhone: s.whatsappAccounts.displayPhone,
      })
      .from(s.whatsappAccounts)
      .where(
        and(
          eq(s.whatsappAccounts.id, d.accountId),
          eq(s.whatsappAccounts.organizationId, session.org.id),
        ),
      ),
  );
  if (!account) return fail("Número no encontrado");

  const content: InboundContent =
    d.type === "text" || d.type === "referral"
      ? { type: "text", body: d.body || "Hola, quiero información 👋" }
      : d.type === "location"
        ? {
            type: "location",
            latitude: 32.5149,
            longitude: -117.0382,
            name: "Zona Río",
            address: "Tijuana, B.C.",
          }
        : d.type === "document"
          ? { type: "document", filename: "documento.pdf", caption: d.body || undefined }
          : { type: d.type, caption: d.body || undefined };

  const payload = inboundMessagePayload(
    { phoneNumberId: account.phoneNumberId, from: d.from.replace(/^\+/, ""), profileName: d.name },
    content,
    d.type === "referral" ? { sourceId: d.adId || "120210000000121" } : undefined,
  );
  // Mismo camino que un webhook real: firma → webhook_events → cola.
  const raw = JSON.stringify(payload);
  const secret = whatsappAppSecret();
  if (!secret) return fail("Falta WHATSAPP_APP_SECRET");
  const result = await ingestWhatsAppWebhook(raw, signPayload(raw, secret));
  if (result.status !== 200) return fail(result.error);
  revalidatePath("/inbox");
  return { ok: true };
}
