import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listMembers, listPendingInvitations } from "@/features/settings/users-queries";
import { formatInTz } from "@/lib/dates";
import { ROLE_LABELS } from "@/server/auth/permissions";
import { requirePermission } from "@/server/auth/session";
import { asUser } from "@/server/db/rls";
import { InviteForm } from "./invite-form";
import { MemberActions, RevokeInvitationButton } from "./member-actions";

export const metadata: Metadata = { title: "Usuarios y roles" };

export default async function UsersSettingsPage() {
  const session = await requirePermission("settings.users");
  const { members, pending } = await asUser(session.claims, async (tx) => ({
    members: await listMembers(tx, session.org.id),
    pending: await listPendingInvitations(tx, session.org.id),
  }));

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Invitar a alguien</CardTitle>
          <CardDescription>
            Le llegará un correo para unirse. También puedes copiar el enlace y mandárselo por
            WhatsApp.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <InviteForm />
        </CardContent>
      </Card>

      <Card className="gap-4">
        <CardHeader>
          <CardTitle>Equipo ({members.filter((m) => m.isActive).length} activos)</CardTitle>
          <CardDescription>
            Los permisos se aplican en la base de datos (RLS): cambiar el rol cambia lo que la
            persona puede ver de inmediato.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-2 sm:px-6">
          <Table data-testid="members-table">
            <TableHeader>
              <TableRow>
                <TableHead>Persona</TableHead>
                <TableHead className="hidden md:table-cell">Desde</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead className="w-12 text-right">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((m) => (
                <TableRow
                  key={m.id}
                  data-testid="member-row"
                  className={m.isActive ? "" : "opacity-60"}
                >
                  <TableCell className="max-w-48 sm:max-w-none">
                    <div className="truncate font-medium">
                      {m.fullName ?? m.email}
                      {m.userId === session.userId && (
                        <span className="ml-1 text-xs text-muted-foreground">(tú)</span>
                      )}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{m.email}</div>
                    {!m.isActive && (
                      <Badge variant="outline" className="mt-1">
                        Desactivado
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">
                    {formatInTz(m.createdAt, session.org.timezone, "d MMM yyyy")}
                  </TableCell>
                  <TableCell>
                    <Badge variant={m.role === "admin" ? "default" : "secondary"}>
                      {ROLE_LABELS[m.role]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <MemberActions
                      membershipId={m.id}
                      role={m.role}
                      isActive={m.isActive}
                      isSelf={m.userId === session.userId}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {pending.length > 0 && (
        <Card className="gap-4">
          <CardHeader>
            <CardTitle>Invitaciones pendientes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {pending.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{inv.email}</div>
                  <div className="text-xs text-muted-foreground">
                    {ROLE_LABELS[inv.role]} · vence{" "}
                    {formatInTz(inv.expiresAt, session.org.timezone, "d MMM, HH:mm")}
                  </div>
                </div>
                <RevokeInvitationButton invitationId={inv.id} token={inv.token} />
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
