import type { Metadata } from "next";
import { MessageCircle } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "WhatsApp" };

export default async function Page() {
  await requirePermission("settings.whatsapp");
  return (
    <EmptyState
      icon={MessageCircle}
      title="WhatsApp"
      description="Conecta tu número de WhatsApp Business (Cloud API) y sincroniza tus plantillas aprobadas."
      phase={2}
    />
  );
}
