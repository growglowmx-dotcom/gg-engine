import type { Metadata } from "next";
import { Target } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Metas" };

export default async function Page() {
  await requirePermission("goals.view");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Metas"
        description="Metas por persona y por equipo con progreso automático desde el CRM."
      />
      <EmptyState
        icon={Target}
        title="Metas aún no está disponible"
        description="Metas por persona y por equipo con progreso automático desde el CRM."
        phase={7}
      />
    </div>
  );
}
