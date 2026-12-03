import type { Metadata } from "next";
import { KanbanSquare } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Pipeline" };

export default async function Page() {
  await requirePermission("pipeline.view");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Pipeline"
        description="Kanban de oportunidades con etapas configurables, valor, probabilidad y motivos de pérdida."
      />
      <EmptyState
        icon={KanbanSquare}
        title="Pipeline aún no está disponible"
        description="Kanban de oportunidades con etapas configurables, valor, probabilidad y motivos de pérdida."
        phase={5}
      />
    </div>
  );
}
