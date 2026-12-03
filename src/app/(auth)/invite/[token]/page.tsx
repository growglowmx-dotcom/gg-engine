import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ROLE_LABELS } from "@/server/auth/permissions";
import { getClaims } from "@/server/auth/session";
import { getInvitationPreview } from "@/server/services/invitations";
import { AcceptInviteForm } from "./accept-form";

export const metadata: Metadata = { title: "Invitación" };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const [invite, claims] = await Promise.all([getInvitationPreview(token), getClaims()]);

  if (!invite || invite.status !== "valid") {
    return (
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Invitación no disponible</CardTitle>
          <CardDescription>
            {invite?.status === "accepted"
              ? "Esta invitación ya fue aceptada."
              : invite?.status === "expired"
                ? "Esta invitación expiró. Pide una nueva a tu administrador."
                : "El enlace no es válido."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild className="w-full">
            <Link href="/">Ir al inicio</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Únete a {invite.organizationName}</CardTitle>
        <CardDescription>
          Te invitaron como <strong>{ROLE_LABELS[invite.role]}</strong> ({invite.email}).
        </CardDescription>
      </CardHeader>
      <CardContent>
        {claims ? (
          <AcceptInviteForm token={token} />
        ) : (
          <Button asChild className="w-full">
            <Link href={`/login?next=/invite/${token}`}>Inicia sesión para aceptar</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
