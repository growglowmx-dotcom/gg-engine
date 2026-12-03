"use client";

import { ExternalLink, Megaphone } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import { isWindowOpen, windowClosesAt } from "@/domain/whatsapp";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

import { assignConversation, setConversationTags } from "../actions";
import type { ConversationDetail, InboxCatalogs } from "../queries";
import { SOURCE_LABELS, TEMPERATURE } from "../url";
import type { OrgFormat, Viewer } from "./chat-panel";

const OPT_IN: Record<string, string> = {
  opted_in: "Acepta mensajes",
  opted_out: "Pidió la baja",
  unknown: "Sin confirmar",
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-2 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export function LeadPanel({
  detail,
  catalogs,
  viewer,
  org,
  inSheet = false,
}: {
  detail: ConversationDetail;
  catalogs: InboxCatalogs;
  viewer: Viewer;
  org: OrgFormat;
  inSheet?: boolean;
}) {
  const [tagIds, setTagIds] = useState(detail.tagIds);
  const [pending, startTransition] = useTransition();
  const opp = detail.opportunity;
  const temp = opp?.temperature ? TEMPERATURE[opp.temperature] : null;
  const open = isWindowOpen(detail.lastInboundAt);
  const referral = detail.referral as {
    headline?: string;
    source_id?: string;
    source_url?: string;
  } | null;

  const toggleTag = (id: string) => {
    const next = tagIds.includes(id) ? tagIds.filter((t) => t !== id) : [...tagIds, id];
    setTagIds(next);
    startTransition(async () => {
      const res = await setConversationTags({ conversationId: detail.id, tagIds: next });
      if (!res.ok) {
        setTagIds(detail.tagIds);
        toast.error(res.error);
      }
    });
  };

  return (
    <div className={cn("space-y-5 p-4", inSheet && "pt-12")} data-testid="lead-panel">
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Contacto</h2>
        <dl className="space-y-1.5">
          <Row label="Nombre">{detail.contact.name ?? detail.contact.profileName ?? "—"}</Row>
          {detail.contact.profileName && detail.contact.name && (
            <Row label="Perfil WA">{detail.contact.profileName}</Row>
          )}
          <Row label="Teléfono">{formatPhone(detail.contact.phone)}</Row>
          {detail.contact.email && <Row label="Email">{detail.contact.email}</Row>}
          {detail.contact.city && <Row label="Ciudad">{detail.contact.city}</Row>}
          <Row label="Opt-in">
            <span className={cn(detail.contact.optInStatus === "opted_out" && "text-destructive")}>
              {OPT_IN[detail.contact.optInStatus]}
            </span>
          </Row>
          <Row label="Ventana 24 h">
            {open ? (
              <span className="text-emerald-600 dark:text-emerald-400">
                Abierta hasta{" "}
                {formatInTz(windowClosesAt(detail.lastInboundAt), org.timezone, "d MMM, HH:mm")}
              </span>
            ) : (
              <span className="text-muted-foreground">Cerrada</span>
            )}
          </Row>
        </dl>
        <Link
          href={`/contacts/${detail.contact.id}`}
          className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
        >
          Ver contacto <ExternalLink className="size-3.5" />
        </Link>
      </section>

      {viewer.canReassign && (
        <>
          <Separator />
          <section className="space-y-2">
            <h2 className="text-sm font-semibold">Asignación</h2>
            <NativeSelect
              aria-label="Asignar conversación"
              value={detail.assignedMembershipId ?? ""}
              disabled={pending}
              onChange={(e) =>
                startTransition(async () => {
                  const res = await assignConversation({
                    conversationId: detail.id,
                    membershipId: e.target.value || null,
                  });
                  if (!res.ok) toast.error(res.error);
                  else toast.success("Conversación asignada");
                })
              }
            >
              <option value="">Sin asignar</option>
              {catalogs.assignees.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name ?? a.email}
                </option>
              ))}
            </NativeSelect>
          </section>
        </>
      )}

      <Separator />
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Oportunidad</h2>
        {opp ? (
          <dl className="space-y-1.5">
            <Row label="Etapa">
              <Badge variant="outline">{opp.stageName}</Badge>
            </Row>
            <Row label="Valor">{formatMoney(Number(opp.amount), opp.currency, org.locale)}</Row>
            <Row label="Score">{opp.score ?? "—"}</Row>
            <Row label="Temperatura">
              {temp ? (
                <span className={cn("rounded px-1.5 py-0.5 text-xs font-medium", temp.className)}>
                  {temp.label}
                </span>
              ) : (
                "—"
              )}
            </Row>
            {opp.aiSummary && (
              <div className="rounded-md bg-muted p-2.5 text-sm">
                <p className="mb-1 text-xs font-medium text-muted-foreground">Resumen de la IA</p>
                {opp.aiSummary}
              </div>
            )}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">Sin oportunidad.</p>
        )}
      </section>

      <Separator />
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Atribución</h2>
        {detail.attributions.length > 0 ? (
          <ul className="space-y-2">
            {detail.attributions.map((a, i) => (
              <li key={i} className="rounded-md border p-2 text-sm">
                <p className="font-medium">
                  {SOURCE_LABELS[a.platform] ?? a.platform} ·{" "}
                  {a.touch === "first"
                    ? "primer toque"
                    : a.touch === "last"
                      ? "último toque"
                      : "toque"}
                </p>
                {(a.campaign || a.ad) && (
                  <p className="text-xs text-muted-foreground">
                    {[a.campaign, a.ad].filter(Boolean).join(" › ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : referral ? (
          <div className="rounded-md border p-2 text-sm">
            <p className="flex items-center gap-1 font-medium">
              <Megaphone className="size-3.5" /> Anuncio Click-to-WhatsApp
            </p>
            {referral.headline && <p className="text-muted-foreground">{referral.headline}</p>}
            {referral.source_id && (
              <p className="text-xs text-muted-foreground">Ad ID: {referral.source_id}</p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Orgánico / sin datos de anuncio.</p>
        )}
      </section>

      <Separator />
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Etiquetas</h2>
        <div className="flex flex-wrap gap-1.5" data-testid="conversation-tags">
          {catalogs.tags.map((t) => {
            const active = tagIds.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                disabled={!viewer.canWrite || pending}
                onClick={() => toggleTag(t.id)}
                aria-pressed={active}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs transition-colors disabled:opacity-60",
                  active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {t.name}
              </button>
            );
          })}
          {catalogs.tags.length === 0 && (
            <p className="text-sm text-muted-foreground">No hay etiquetas.</p>
          )}
        </div>
      </section>

      <p className="text-xs text-muted-foreground">
        Conversación desde {formatInTz(detail.createdAt, org.timezone, "d MMM yyyy")}
        {detail.accountName ? ` · ${detail.accountName}` : ""}
      </p>
    </div>
  );
}
