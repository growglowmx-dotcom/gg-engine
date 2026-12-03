import { Building2 } from "lucide-react";
import type { Metadata } from "next";
import { signOut } from "@/features/auth/actions";

import { EmptyState } from "@/components/layout/empty-state";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Aún no perteneces a ninguna organización" };

export default function Page() {
  return (
    <EmptyState
      icon={Building2}
      title="Aún no perteneces a ninguna organización"
      description="Tu cuenta está activa, pero un administrador debe invitarte a su equipo. Revisa tu correo o pide una invitación."
      className="w-full max-w-lg bg-background"
    >
      <form action={signOut}>
        <Button type="submit" variant="outline">
          Cerrar sesión
        </Button>
      </form>
    </EmptyState>
  );
}
