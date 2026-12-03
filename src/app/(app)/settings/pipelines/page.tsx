import type { Metadata } from "next";
import { KanbanSquare } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Pipelines" };

export default async function Page() {
  await requirePermission("settings.pipelines");
  return (
    <EmptyState
      icon={KanbanSquare}
      title="Pipelines"
      description="Pipelines, etapas, probabilidades, motivos de pérdida y automatizaciones por etapa."
      phase={5}
    />
  );
}
