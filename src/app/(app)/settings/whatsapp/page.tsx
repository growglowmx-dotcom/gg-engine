import type { Metadata } from "next";
import { and, asc, desc, eq, isNotNull } from "drizzle-orm";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AccountForm,
  ReprocessButton,
  SimulatorForm,
  SyncTemplatesButton,
} from "@/features/settings/components/whatsapp-forms";
import { templateBodyText } from "@/domain/whatsapp";
import { formatInTz } from "@/lib/dates";
import { publicEnv, queueMode, serverEnv, simulatorEnabled, whatsappMode } from "@/lib/env";
import { requirePermission } from "@/server/auth/session";
import { asUser } from "@/server/db/rls";
import * as s from "@/server/db/schema";

export const metadata: Metadata = { title: "WhatsApp" };

const STATUS_LABEL: Record<string, string> = {
  approved: "Aprobada",
  pending: "En revisión",
  rejected: "Rechazada",
  paused: "Pausada",
  disabled: "Deshabilitada",
};

export default async function WhatsAppSettingsPage() {
  const session = await requirePermission("settings.whatsapp");
  const { accounts, templates, events, ads } = await asUser(session.claims, async (tx) => ({
    accounts: await tx
      .select()
      .from(s.whatsappAccounts)
      .where(eq(s.whatsappAccounts.organizationId, session.org.id))
      .orderBy(desc(s.whatsappAccounts.isDefault), asc(s.whatsappAccounts.createdAt)),
    templates: await tx
      .select()
      .from(s.whatsappTemplates)
      .where(eq(s.whatsappTemplates.organizationId, session.org.id))
      .orderBy(asc(s.whatsappTemplates.name)),
    events: await tx
      .select({
        id: s.webhookEvents.id,
        eventType: s.webhookEvents.eventType,
        receivedAt: s.webhookEvents.receivedAt,
        processedAt: s.webhookEvents.processedAt,
        attempts: s.webhookEvents.attempts,
        error: s.webhookEvents.error,
      })
      .from(s.webhookEvents)
      .where(eq(s.webhookEvents.organizationId, session.org.id))
      .orderBy(desc(s.webhookEvents.receivedAt))
      .limit(10),
    ads: await tx
      .select({ externalId: s.ads.externalId, name: s.ads.name })
      .from(s.ads)
      .where(and(eq(s.ads.organizationId, session.org.id), isNotNull(s.ads.externalId)))
      .orderBy(asc(s.ads.name)),
  }));

  const mode = whatsappMode();
  const env = serverEnv();
  const webhookUrl = `${publicEnv.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/api/webhooks/whatsapp`;
  const tz = session.org.timezone;
  const main = accounts[0];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            Conexión
            <Badge variant={mode === "cloud" ? "success" : "warning"} data-testid="wa-mode">
              {mode === "cloud" ? "Cloud API" : "Modo simulado"}
            </Badge>
            <Badge variant="outline">
              Cola: {queueMode() === "inngest" ? "Inngest" : "inline"}
            </Badge>
          </CardTitle>
          <CardDescription>
            {mode === "cloud"
              ? "Los mensajes salen por la WhatsApp Business Cloud API de Meta."
              : "No hay WHATSAPP_ACCESS_TOKEN: los envíos se simulan (wamids y estados falsos). Ideal para desarrollo."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="grid gap-1">
            <span className="text-muted-foreground">
              URL del webhook (pégala en Meta → WhatsApp → Configuración)
            </span>
            <code className="rounded bg-muted px-2 py-1 break-all">{webhookUrl}</code>
          </div>
          <ul className="grid gap-1 sm:grid-cols-3">
            <li>
              Verify token:{" "}
              {env.WHATSAPP_VERIFY_TOKEN ? "✅ configurado" : "⚠️ falta WHATSAPP_VERIFY_TOKEN"}
            </li>
            <li>
              App secret:{" "}
              {env.WHATSAPP_APP_SECRET
                ? "✅ configurado"
                : mode === "mock"
                  ? "secreto de desarrollo"
                  : "⚠️ falta"}
            </li>
            <li>Access token: {env.WHATSAPP_ACCESS_TOKEN ? "✅ configurado" : "—"}</li>
          </ul>
        </CardContent>
      </Card>

      {accounts.map((a) => (
        <Card key={a.id}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {a.name}
              <Badge variant={a.status === "connected" ? "success" : "outline"}>{a.status}</Badge>
            </CardTitle>
            <CardDescription>
              Cada webhook se enruta a la organización por su phone_number_id. El token por
              organización se guardará en Supabase Vault (Fase 8); por ahora se usa el de las
              variables de entorno.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AccountForm
              account={{
                id: a.id,
                name: a.name,
                displayPhone: a.displayPhone,
                phoneNumberId: a.phoneNumberId,
                wabaId: a.wabaId,
              }}
            />
          </CardContent>
        </Card>
      ))}

      <Card className="gap-4">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Plantillas ({templates.length})</CardTitle>
            <CardDescription>Se usan fuera de la ventana de 24 h.</CardDescription>
          </div>
          {main && <SyncTemplatesButton accountId={main.id} />}
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead className="hidden md:table-cell">Texto</TableHead>
                <TableHead>Categoría</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {templates.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-mono text-xs">
                    {t.name}
                    <span className="block text-muted-foreground">{t.language}</span>
                  </TableCell>
                  <TableCell className="hidden max-w-md truncate text-muted-foreground md:table-cell">
                    {templateBodyText(t.components)}
                  </TableCell>
                  <TableCell>{t.category}</TableCell>
                  <TableCell>
                    <Badge variant={t.status === "approved" ? "success" : "outline"}>
                      {STATUS_LABEL[t.status]}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {simulatorEnabled() && main && (
        <Card>
          <CardHeader>
            <CardTitle>Simulador de mensajes</CardTitle>
            <CardDescription>
              Genera un webhook firmado idéntico al de Meta, como si un cliente escribiera a{" "}
              {main.displayPhone}. Solo disponible en desarrollo o en modo simulado. También existe{" "}
              <code>pnpm wa:sim</code>.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SimulatorForm
              accountId={main.id}
              ads={ads.map((a) => ({ externalId: a.externalId!, name: a.name }))}
            />
          </CardContent>
        </Card>
      )}

      <Card className="gap-4">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Últimos webhooks</CardTitle>
            <CardDescription>
              Diagnóstico: cada evento se guarda antes de procesarse.
            </CardDescription>
          </div>
          <ReprocessButton />
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aún no llegan webhooks.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Recibido</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="hidden md:table-cell">Detalle</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>{formatInTz(e.receivedAt, tz, "d MMM, HH:mm:ss")}</TableCell>
                    <TableCell>{e.eventType ?? "—"}</TableCell>
                    <TableCell>
                      {e.processedAt ? (
                        <Badge variant="success">Procesado</Badge>
                      ) : (
                        <Badge variant="warning">Pendiente ({e.attempts})</Badge>
                      )}
                    </TableCell>
                    <TableCell className="hidden max-w-xs truncate text-xs text-muted-foreground md:table-cell">
                      {e.error ?? ""}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
