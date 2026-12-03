import type { Metadata } from "next";
import { BarChart3 } from "lucide-react";

import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Analítica" };

export default async function Page() {
  await requirePermission("analytics.view");
  return (
    <div className="space-y-6">
      <PageHeader
        title="Analítica"
        description="Leads, ventas, CPL, CAC, ROAS y ROI por canal, campaña y anuncio."
      />
      <EmptyState
        icon={BarChart3}
        title="Analítica aún no está disponible"
        description="Leads, ventas, CPL, CAC, ROAS y ROI por canal, campaña y anuncio."
        phase={6}
      />
    </div>
  );
}
