import { Bot, CheckSquare, DollarSign, MessageCircle, Users } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getHomeSummary } from "@/features/dashboard/queries";
import { formatInTz } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can, ROLE_LABELS } from "@/server/auth/permissions";
import { withSession } from "@/server/auth/session";

export const metadata: Metadata = { title: "Inicio" };

export default async function HomePage() {
  const { summary, session } = await withSession(async (tx, session) => ({
    summary: await getHomeSummary(tx, session.membershipId),
    session,
  }));
  const seesLeads = can(session.role, "inbox.view", session.org.flags);
  const firstName = (session.fullName ?? "").split(" ")[0] || "hola";
  const { currency, locale, timezone } = session.org;

  const cards = [
    seesLeads && {
      key: "conversations",
      label: "Conversaciones abiertas",
      value: summary.openConversations.toLocaleString(locale),
      hint: `${summary.unreadMessages} mensajes sin leer`,
      icon: MessageCircle,
    },
    seesLeads && {
      key: "ai",
      label: "En manos de la IA",
      value: summary.conversationsWithAi.toLocaleString(locale),
      hint: "Conversaciones que atiende el agente",
      icon: Bot,
    },
    seesLeads && {
      key: "contacts",
      label: "Contactos",
      value: summary.contacts.toLocaleString(locale),
      hint: "Visibles para ti",
      icon: Users,
    },
    can(session.role, "pipeline.view") && {
      key: "pipeline",
      label: "Pipeline abierto",
      value: formatMoney(summary.pipelineValue, currency, locale, { compact: true }),
      hint: `${summary.openOpportunities} oportunidades`,
      icon: DollarSign,
    },
    {
      key: "tasks",
      label: "Mis tareas pendientes",
      value: summary.myOpenTasks.toLocaleString(locale),
      hint: "Asignadas a ti",
      icon: CheckSquare,
    },
  ].filter(Boolean) as {
    key: string;
    label: string;
    value: string;
    hint: string;
    icon: typeof Users;
  }[];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`¡Hola, ${firstName}!`}
        description={
          <>
            {ROLE_LABELS[session.role]} ·{" "}
            {formatInTz(new Date(), timezone, "EEEE d 'de' MMMM, HH:mm")} ({timezone})
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" data-testid="home-kpis">
        {cards.map((card) => (
          <Card key={card.key} className="gap-2 py-4" data-testid={`kpi-${card.key}`}>
            <CardHeader className="flex flex-row items-center justify-between px-4">
              <CardDescription>{card.label}</CardDescription>
              <card.icon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent className="px-4">
              <div className="text-2xl font-semibold tabular-nums" data-testid="kpi-value">
                {card.value}
              </div>
              <p className="text-xs text-muted-foreground">{card.hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Fase 1 lista: la base del CRM</CardTitle>
          <CardDescription>
            Autenticación, roles con seguridad a nivel de fila, el modelo de datos completo y datos
            de prueba. Los números de arriba ya respetan tus permisos: cada rol ve solo lo suyo. Los
            módulos se activan fase por fase.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
