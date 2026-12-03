import type { Metadata } from "next";
import { CheckSquare } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Tareas" };

export default async function Page() {
  await requirePermission("tasks.view");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Tareas"
        description="Proyectos, listas y tareas con subtareas, vistas de lista, tablero y calendario."
      />
      <EmptyState
        icon={CheckSquare}
        title="Tareas aún no está disponible"
        description="Proyectos, listas y tareas con subtareas, vistas de lista, tablero y calendario."
        phase={7}
      />
    </div>
  );
}
