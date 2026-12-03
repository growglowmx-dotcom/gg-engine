import type { Metadata } from "next";
import { Bot } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Agente de IA" };

export default async function Page() {
  await requirePermission("settings.ai");
  return (
    <EmptyState
      icon={Bot}
      title="Agente de IA"
      description="Tono, base de conocimiento, preguntas de calificación, reglas de traspaso y modo de solo sugerencias."
      phase={4}
    />
  );
}
