import type { Metadata } from "next";
import { Users } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Contactos" };

export default async function Page() {
  await requirePermission("contacts.view");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Contactos"
        description="Ficha completa de cada contacto con su atribución, mensajes, oportunidades y tareas."
      />
      <EmptyState
        icon={Users}
        title="Contactos aún no está disponible"
        description="Ficha completa de cada contacto con su atribución, mensajes, oportunidades y tareas."
        phase={2}
      />
    </div>
  );
}
