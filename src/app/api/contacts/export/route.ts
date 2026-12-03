import { toCsv } from "@/domain/contacts-import";
import { listContacts, CONTACT_SORTS } from "@/features/contacts/queries";
import { formatInTz } from "@/lib/dates";
import { can } from "@/server/auth/permissions";
import { getSession } from "@/server/auth/session";
import { asUser } from "@/server/db/rls";
import { z } from "zod";

const OPT_IN = { opted_in: "Sí", opted_out: "Baja", unknown: "Sin confirmar" } as const;

const filtersSchema = z.object({
  q: z.string().max(100).optional().catch(undefined),
  tag: z.uuid().optional().catch(undefined),
  source: z.enum(["meta", "google", "tiktok", "organic", "other"]).optional().catch(undefined),
  owner: z
    .union([z.uuid(), z.literal("none")])
    .optional()
    .catch(undefined),
  optIn: z.enum(["opted_in", "opted_out", "unknown"]).optional().catch(undefined),
  sort: z.enum(CONTACT_SORTS).catch("recent").default("recent"),
});

/** Exporta a CSV los contactos que el usuario puede ver (RLS) con los filtros de la lista. */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return new Response("No autenticado", { status: 401 });
  if (!can(session.role, "contacts.export", session.org.flags)) {
    return new Response("Sin permiso", { status: 403 });
  }
  const filters = filtersSchema.parse(Object.fromEntries(new URL(request.url).searchParams));
  const { rows } = await asUser(session.claims, (tx) =>
    listContacts(tx, session, filters, { limit: 20_000, offset: 0 }),
  );

  const tz = session.org.timezone;
  const csv = toCsv(
    [
      "Nombre",
      "Nombre en WhatsApp",
      "Teléfono",
      "Email",
      "Ciudad",
      "Etiquetas",
      "Fuente",
      "Responsable",
      "Opt-in",
      "Creado",
      "Último mensaje",
    ],
    rows.map((r) => [
      r.name,
      r.profileName,
      r.phone,
      r.email,
      r.city,
      r.tags.join(", "),
      r.source ?? "orgánico",
      r.ownerName,
      OPT_IN[r.optInStatus],
      formatInTz(r.createdAt, tz, "yyyy-MM-dd HH:mm"),
      r.lastMessageAt ? formatInTz(r.lastMessageAt, tz, "yyyy-MM-dd HH:mm") : "",
    ]),
  );
  const date = formatInTz(new Date(), tz, "yyyy-MM-dd");
  // BOM para que Excel abra bien los acentos.
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="contactos-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
