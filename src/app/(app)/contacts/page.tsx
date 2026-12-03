import type { Metadata } from "next";
import { Download, Upload, Users } from "lucide-react";
import Link from "next/link";
import { z } from "zod";

import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ContactFilters } from "@/features/contacts/components/contact-filters";
import { CONTACT_SORTS, getContactFilterCatalogs, listContacts } from "@/features/contacts/queries";
import { contactsHref, contactsQuery, OPT_IN_LABELS } from "@/features/contacts/url";
import { SOURCE_LABELS } from "@/features/inbox/url";
import { shortTime } from "@/lib/dates";
import { formatPhone } from "@/lib/phone";
import { can } from "@/server/auth/permissions";
import { requirePermission } from "@/server/auth/session";
import { asUser } from "@/server/db/rls";

export const metadata: Metadata = { title: "Contactos" };

const PAGE_SIZE = 50;

const searchSchema = z.object({
  q: z.string().max(100).optional().catch(undefined),
  tag: z.uuid().optional().catch(undefined),
  source: z.enum(["meta", "google", "tiktok", "organic", "other"]).optional().catch(undefined),
  owner: z
    .union([z.uuid(), z.literal("none")])
    .optional()
    .catch(undefined),
  optIn: z.enum(["opted_in", "opted_out", "unknown"]).optional().catch(undefined),
  sort: z.enum(CONTACT_SORTS).catch("recent").default("recent"),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});

export default async function ContactsPage({ searchParams }: PageProps<"/contacts">) {
  const session = await requirePermission("contacts.view");
  const params = searchSchema.parse(await searchParams);
  const { rows, total, catalogs } = await asUser(session.claims, async (tx) => ({
    ...(await listContacts(tx, session, params, {
      limit: PAGE_SIZE,
      offset: (params.page - 1) * PAGE_SIZE,
    })),
    catalogs: await getContactFilterCatalogs(tx, session),
  }));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const canImport = can(session.role, "contacts.import", session.org.flags);
  const canExport = can(session.role, "contacts.export", session.org.flags);
  const exportQs = contactsQuery({ ...params, page: 1 });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contactos"
        description={`${total.toLocaleString(session.org.locale)} contactos${session.role === "agent" ? " asignados a ti" : ""}.`}
        actions={
          <>
            {canImport && (
              <Button asChild variant="outline" size="sm">
                <Link href="/contacts/import" data-testid="contacts-import">
                  <Upload /> Importar CSV
                </Link>
              </Button>
            )}
            {canExport && (
              <Button asChild variant="outline" size="sm">
                <a
                  href={`/api/contacts/export${exportQs ? `?${exportQs}` : ""}`}
                  data-testid="contacts-export"
                  download
                >
                  <Download /> Exportar CSV
                </a>
              </Button>
            )}
          </>
        }
      />

      <ContactFilters params={params} tags={catalogs.tags} owners={catalogs.owners} />

      <Card className="py-0">
        <CardContent className="px-0">
          {rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
              <Users className="size-6" />
              No hay contactos con estos filtros.
            </div>
          ) : (
            <Table data-testid="contacts-table">
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Contacto</TableHead>
                  <TableHead className="hidden md:table-cell">Etiquetas</TableHead>
                  <TableHead className="hidden lg:table-cell">Fuente</TableHead>
                  <TableHead className="hidden lg:table-cell">Responsable</TableHead>
                  <TableHead className="hidden sm:table-cell">Opt-in</TableHead>
                  <TableHead className="pr-4 text-right">Último mensaje</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => (
                  <TableRow key={c.id} data-testid="contact-row">
                    <TableCell className="max-w-56 pl-4">
                      <Link
                        href={`/contacts/${c.id}`}
                        className="block truncate font-medium hover:underline"
                      >
                        {c.name ?? c.profileName ?? formatPhone(c.phone)}
                      </Link>
                      <span className="block truncate text-xs text-muted-foreground">
                        {formatPhone(c.phone)}
                      </span>
                    </TableCell>
                    <TableCell className="hidden max-w-48 md:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {c.tags.slice(0, 3).map((t) => (
                          <Badge key={t} variant="secondary">
                            {t}
                          </Badge>
                        ))}
                        {c.tags.length > 3 && <Badge variant="outline">+{c.tags.length - 3}</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      {c.source ? (SOURCE_LABELS[c.source] ?? c.source) : "Orgánico"}
                    </TableCell>
                    <TableCell className="hidden truncate lg:table-cell">
                      {c.ownerName ?? "—"}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <span
                        className={c.optInStatus === "opted_out" ? "text-destructive" : undefined}
                      >
                        {OPT_IN_LABELS[c.optInStatus]}
                      </span>
                    </TableCell>
                    <TableCell className="pr-4 text-right text-muted-foreground">
                      {shortTime(c.lastMessageAt, session.org.timezone) || "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {pages > 1 && (
        <nav className="flex items-center justify-between text-sm" aria-label="Paginación">
          <span className="text-muted-foreground">
            Página {params.page} de {pages}
          </span>
          <div className="flex gap-2">
            <Button asChild variant="outline" size="sm" disabled={params.page <= 1}>
              <Link
                href={contactsHref(params, { page: params.page - 1 })}
                aria-disabled={params.page <= 1}
                className={params.page <= 1 ? "pointer-events-none opacity-50" : undefined}
              >
                Anterior
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link
                href={contactsHref(params, { page: params.page + 1 })}
                aria-disabled={params.page >= pages}
                className={params.page >= pages ? "pointer-events-none opacity-50" : undefined}
              >
                Siguiente
              </Link>
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}
