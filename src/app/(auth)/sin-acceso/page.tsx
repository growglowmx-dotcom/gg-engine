import { ShieldX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/layout/empty-state";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "No tienes acceso a esta sección" };

export default function Page() {
  return (
    <EmptyState
      icon={ShieldX}
      title="No tienes acceso a esta sección"
      description="Tu rol no incluye este módulo. Si crees que es un error, pide a un administrador que revise tus permisos."
      className="w-full max-w-lg bg-background"
    >
      <Button asChild variant="outline">
        <Link href="/">Volver al inicio</Link>
      </Button>
    </EmptyState>
  );
}
