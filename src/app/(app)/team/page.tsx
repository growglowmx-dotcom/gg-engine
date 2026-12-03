import type { Metadata } from "next";
import { UsersRound } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Equipo" };

export default async function Page() {
  await requirePermission("team.view");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Equipo"
        description="Carga de trabajo del equipo: qué tiene cada persona hoy, esta semana y vencido."
      />
      <EmptyState
        icon={UsersRound}
        title="Equipo aún no está disponible"
        description="Carga de trabajo del equipo: qué tiene cada persona hoy, esta semana y vencido."
        phase={7}
      />
    </div>
  );
}
