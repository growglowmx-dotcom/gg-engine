import type { Metadata } from "next";
import { ListPlus } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Campos personalizados" };

export default async function Page() {
  await requirePermission("settings.fields");
  return (
    <EmptyState
      icon={ListPlus}
      title="Campos personalizados"
      description="Campos adicionales para contactos y oportunidades."
      phase={5}
    />
  );
}
