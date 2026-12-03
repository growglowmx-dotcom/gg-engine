import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ImportWizard } from "@/features/contacts/components/import-wizard";
import { requirePermission } from "@/server/auth/session";

export const metadata: Metadata = { title: "Importar contactos" };

export default async function ImportContactsPage() {
  await requirePermission("contacts.import");
  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link href="/contacts">
          <ArrowLeft /> Contactos
        </Link>
      </Button>
      <PageHeader
        title="Importar contactos"
        description="Sube un CSV (por ejemplo, exportado de Excel o de tu CRM anterior). Se deduplica por teléfono."
      />
      <Card>
        <CardContent>
          <ImportWizard />
        </CardContent>
      </Card>
    </div>
  );
}
