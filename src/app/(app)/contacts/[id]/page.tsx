import type { Metadata } from "next";
import { ArrowLeft, MessageCircle } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ContactForm, ContactTags } from "@/features/contacts/components/contact-form";
import { getContactDetail } from "@/features/contacts/queries";
import { OPT_IN_LABELS } from "@/features/contacts/url";
import { SOURCE_LABELS } from "@/features/inbox/url";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { requirePermission } from "@/server/auth/session";
import { asUser } from "@/server/db/rls";

export const metadata: Metadata = { title: "Contacto" };

const TASK_STATUS: Record<string, string> = {
  todo: "Por hacer",
  in_progress: "En curso",
  done: "Hecha",
  cancelled: "Cancelada",
  blocked: "Bloqueada",
};

export default async function ContactPage({ params }: PageProps<"/contacts/[id]">) {
  const session = await requirePermission("contacts.view");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const detail = await asUser(session.claims, (tx) => getContactDetail(tx, session, id));
  if (!detail) notFound();

  const c = detail.contact;
  const tz = session.org.timezone;
  const readOnly = session.role === "marketing";
  const openConversation =
    detail.conversations.find((cv) => cv.status !== "closed") ?? detail.conversations[0];

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/contacts">
          <ArrowLeft /> Contactos
        </Link>
      </Button>
      <PageHeader
        title={c.name ?? c.profileName ?? formatPhone(c.phone)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>{formatPhone(c.phone)}</span>
            {c.profileName && c.name && <span>· WhatsApp: {c.profileName}</span>}
            <Badge variant={c.optInStatus === "opted_out" ? "destructive" : "secondary"}>
              {OPT_IN_LABELS[c.optInStatus]}
            </Badge>
          </span>
        }
        actions={
          openConversation && (
            <Button asChild size="sm">
              <Link href={`/inbox?c=${openConversation.id}`}>
                <MessageCircle /> Abrir chat
              </Link>
            </Button>
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Datos</CardTitle>
            </CardHeader>
            <CardContent>
              <ContactForm detail={detail} readOnly={readOnly} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Conversaciones</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {detail.conversations.length === 0 && (
                <p className="text-sm text-muted-foreground">Sin conversaciones.</p>
              )}
              {detail.conversations.map((cv) => (
                <Link
                  key={cv.id}
                  href={`/inbox?c=${cv.id}`}
                  className="flex items-center gap-3 rounded-md border p-3 text-sm hover:bg-accent"
                >
                  <MessageCircle className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">
                    {cv.lastMessagePreview ?? "Sin mensajes"}
                  </span>
                  <Badge variant={cv.status === "closed" ? "outline" : "secondary"}>
                    {cv.status === "closed" ? "Cerrada" : cv.handler === "ai" ? "IA" : "Asesor"}
                  </Badge>
                  <span className="hidden text-xs text-muted-foreground sm:inline">
                    {formatInTz(cv.lastMessageAt, tz, "d MMM, HH:mm")}
                  </span>
                </Link>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Oportunidades</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {detail.opportunities.length === 0 && (
                <p className="text-sm text-muted-foreground">Sin oportunidades.</p>
              )}
              {detail.opportunities.map((o) => (
                <div key={o.id} className="flex items-center gap-3 rounded-md border p-3 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium">{o.title}</span>
                  <Badge
                    variant={
                      o.stageKind === "won"
                        ? "success"
                        : o.stageKind === "lost"
                          ? "outline"
                          : "secondary"
                    }
                  >
                    {o.stageName}
                  </Badge>
                  <span className="tabular-nums">
                    {formatMoney(Number(o.amount), o.currency, session.org.locale)}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Etiquetas</CardTitle>
            </CardHeader>
            <CardContent>
              <ContactTags detail={detail} readOnly={readOnly} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Atribución</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {detail.attributions.length === 0 && (
                <p className="text-muted-foreground">Orgánico / sin datos.</p>
              )}
              {detail.attributions.map((a, i) => (
                <div key={i} className="rounded-md border p-2.5">
                  <p className="font-medium">
                    {a.touch === "first"
                      ? "Primer toque"
                      : a.touch === "last"
                        ? "Último toque"
                        : "Toque"}{" "}
                    · {SOURCE_LABELS[a.platform] ?? a.platform}
                  </p>
                  {(a.campaign || a.ad) && (
                    <p className="text-xs text-muted-foreground">
                      {[a.campaign, a.ad].filter(Boolean).join(" › ")}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {formatInTz(a.createdAt, tz, "d MMM yyyy")}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tareas</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {detail.tasks.length === 0 && <p className="text-muted-foreground">Sin tareas.</p>}
              {detail.tasks.map((t) => (
                <div key={t.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  <Badge variant="outline">{TASK_STATUS[t.status] ?? t.status}</Badge>
                </div>
              ))}
            </CardContent>
          </Card>

          <p className="text-xs text-muted-foreground">
            Responsable: {c.ownerName ?? "sin asignar"} · Creado{" "}
            {formatInTz(c.createdAt, tz, "d MMM yyyy")}
          </p>
        </div>
      </div>
    </div>
  );
}
