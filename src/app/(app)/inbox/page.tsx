import type { Metadata } from "next";
import { MessageCircle } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Inbox" };

export default async function Page() {
  await requirePermission("inbox.view");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Inbox"
        description="Bandeja compartida de WhatsApp en tiempo real: conversaciones, chat y ficha del lead."
      />
      <EmptyState
        icon={MessageCircle}
        title="Inbox aún no está disponible"
        description="Bandeja compartida de WhatsApp en tiempo real: conversaciones, chat y ficha del lead."
        phase={2}
      />
    </div>
  );
}
