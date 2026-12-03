"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  MAX_IMPORT_ROWS,
  prepareContactImport,
  type ImportContact,
} from "@/domain/contacts-import";
import { fail, type ActionResult } from "@/lib/action-result";
import { requirePermission } from "@/server/auth/session";
import { dbErrorMessage } from "@/server/db/errors";
import { asUser } from "@/server/db/rls";
import * as s from "@/server/db/schema";

const uuid = z.uuid();
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

const updateSchema = z.object({
  contactId: uuid,
  name: optional(200),
  email: z
    .union([z.email("Email inválido"), z.literal("")])
    .nullable()
    .optional()
    .transform((v) => v || null),
  city: optional(100),
  state: optional(100),
  notes: optional(4000),
  customFields: z
    .record(z.string().max(60), z.union([z.string().max(1000), z.number(), z.boolean(), z.null()]))
    .optional(),
});

export async function updateContact(input: z.input<typeof updateSchema>): Promise<ActionResult> {
  const session = await requirePermission("contacts.view");
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const { contactId, customFields, ...fields } = parsed.data;
  try {
    const updated = await asUser(session.claims, async (tx) => {
      let custom: Record<string, unknown> | undefined;
      if (customFields) {
        // Solo claves definidas en custom_field_definitions.
        const defs = await tx
          .select({ key: s.customFieldDefinitions.key })
          .from(s.customFieldDefinitions)
          .where(
            and(
              eq(s.customFieldDefinitions.organizationId, session.org.id),
              eq(s.customFieldDefinitions.entity, "contact"),
            ),
          );
        const allowed = new Set(defs.map((d) => d.key));
        custom = Object.fromEntries(Object.entries(customFields).filter(([k]) => allowed.has(k)));
      }
      return tx
        .update(s.contacts)
        .set({
          ...fields,
          ...(custom
            ? { customFields: sql`${s.contacts.customFields} || ${JSON.stringify(custom)}::jsonb` }
            : {}),
        })
        .where(and(eq(s.contacts.id, contactId), eq(s.contacts.organizationId, session.org.id)))
        .returning({ id: s.contacts.id });
    });
    if (!updated.length) return fail("No tienes permiso para editar este contacto");
    revalidatePath(`/contacts/${contactId}`);
    revalidatePath("/contacts");
    return { ok: true };
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudo guardar el contacto"));
  }
}

const tagsSchema = z.object({ contactId: uuid, tagIds: z.array(uuid).max(30) });

export async function setContactTags(input: z.input<typeof tagsSchema>): Promise<ActionResult> {
  const session = await requirePermission("contacts.view");
  const parsed = tagsSchema.safeParse(input);
  if (!parsed.success) return fail("Datos inválidos");
  const { contactId, tagIds } = parsed.data;
  try {
    await asUser(session.claims, async (tx) => {
      await tx.delete(s.contactTags).where(eq(s.contactTags.contactId, contactId));
      if (tagIds.length) {
        await tx
          .insert(s.contactTags)
          .values(tagIds.map((tagId) => ({ organizationId: session.org.id, contactId, tagId })));
      }
    });
    revalidatePath(`/contacts/${contactId}`);
    return { ok: true };
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudieron guardar las etiquetas"));
  }
}

// ── Importación CSV ─────────────────────────────────────────────────────────

const importSchema = z.object({
  rows: z
    .array(z.record(z.string(), z.unknown()))
    .min(1, "El archivo no tiene filas")
    .max(MAX_IMPORT_ROWS),
  mapping: z.object({
    phone: z.string().min(1, "Elige la columna del teléfono"),
    name: z.string().optional(),
    email: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    notes: z.string().optional(),
    tags: z.string().optional(),
  }),
  overwrite: z.boolean().default(false),
});

export type ImportReport = {
  created: number;
  updated: number;
  invalid: { row: number; value: string; reason: string }[];
  duplicatesInFile: number;
};

/**
 * Upsert por teléfono E.164. Sin `overwrite` solo completa campos vacíos; con
 * `overwrite` reemplaza con los valores del archivo (nunca borra con vacíos).
 */
export async function importContacts(
  input: z.input<typeof importSchema>,
): Promise<ActionResult<ImportReport>> {
  const session = await requirePermission("contacts.import");
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Datos inválidos");

  // Se normaliza de nuevo en el servidor: el navegador solo hizo la vista previa.
  const prepared = prepareContactImport(parsed.data.rows, parsed.data.mapping);
  const overwrite = parsed.data.overwrite;
  let created = 0;
  let updated = 0;

  try {
    await asUser(session.claims, async (tx) => {
      // Etiquetas: crea las que falten (por nombre) y arma el mapa nombre → id.
      const tagNames = [...new Set(prepared.contacts.flatMap((c) => c.tags))];
      const tagIds = new Map<string, string>();
      if (tagNames.length) {
        await tx
          .insert(s.tags)
          .values(tagNames.map((name) => ({ organizationId: session.org.id, name })))
          .onConflictDoNothing();
        const rows = await tx
          .select({ id: s.tags.id, name: s.tags.name })
          .from(s.tags)
          .where(and(eq(s.tags.organizationId, session.org.id), inArray(s.tags.name, tagNames)));
        rows.forEach((t) => tagIds.set(t.name, t.id));
      }

      const pick = (col: "name" | "email" | "city" | "state" | "notes") => {
        const current = sql.raw(`"contacts"."${col}"`);
        const incoming = sql.raw(`excluded."${col}"`);
        return overwrite
          ? sql`coalesce(${incoming}, ${current})`
          : sql`coalesce(${current}, ${incoming})`;
      };

      for (let i = 0; i < prepared.contacts.length; i += 500) {
        const chunk: ImportContact[] = prepared.contacts.slice(i, i + 500);
        const result = await tx
          .insert(s.contacts)
          .values(
            chunk.map((c) => ({
              organizationId: session.org.id,
              phoneE164: c.phoneE164,
              name: c.name,
              email: c.email,
              city: c.city,
              state: c.state,
              notes: c.notes,
              // RLS: un asesor solo puede crear contactos propios (la importación es de gerentes).
              ownerMembershipId: session.role === "agent" ? session.membershipId : null,
            })),
          )
          .onConflictDoUpdate({
            target: [s.contacts.organizationId, s.contacts.phoneE164],
            set: {
              name: pick("name"),
              email: pick("email"),
              city: pick("city"),
              state: pick("state"),
              notes: pick("notes"),
            },
          })
          .returning({
            id: s.contacts.id,
            phone: s.contacts.phoneE164,
            inserted: sql<boolean>`(xmax = 0)`,
          });

        for (const r of result) {
          if (r.inserted) created += 1;
          else updated += 1;
        }

        const links = result.flatMap((r) => {
          const contact = chunk.find((c) => c.phoneE164 === r.phone);
          return (contact?.tags ?? [])
            .map((name) => tagIds.get(name))
            .filter((id): id is string => Boolean(id))
            .map((tagId) => ({ organizationId: session.org.id, contactId: r.id, tagId }));
        });
        if (links.length) await tx.insert(s.contactTags).values(links).onConflictDoNothing();
      }
    });
  } catch (error) {
    return fail(dbErrorMessage(error, "No se pudo importar el archivo"));
  }

  revalidatePath("/contacts");
  return {
    ok: true,
    data: {
      created,
      updated,
      invalid: prepared.invalid.slice(0, 200),
      duplicatesInFile: prepared.duplicatesInFile,
    },
  };
}
