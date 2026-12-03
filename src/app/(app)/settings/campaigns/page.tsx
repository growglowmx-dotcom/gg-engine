import type { Metadata } from "next";
import { Megaphone } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Campañas y fuentes" };

export default async function Page() {
  await requirePermission("settings.campaigns");
  return (
    <EmptyState
      icon={Megaphone}
      title="Campañas y fuentes"
      description="Campañas, conjuntos, anuncios y links rastreables para Google y TikTok."
      phase={3}
    />
  );
}
