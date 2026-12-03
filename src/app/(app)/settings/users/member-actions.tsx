"use client";

import { Copy, MoreHorizontal, Trash2, UserCheck, UserX } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  revokeInvitation,
  setMemberActive,
  updateMemberRole,
  type ActionResult,
} from "@/features/settings/users-actions";
import { ROLE_LABELS, ROLES, type Role } from "@/server/auth/permissions";

function notify(result: ActionResult, success: string) {
  if (result.ok) toast.success(success);
  else toast.error(result.error);
}

export function MemberActions({
  membershipId,
  role,
  isActive,
  isSelf,
}: {
  membershipId: string;
  role: Role;
  isActive: boolean;
  isSelf: boolean;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" disabled={pending} aria-label="Acciones del miembro">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Cambiar rol</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={role}
          onValueChange={(value) =>
            startTransition(async () =>
              notify(await updateMemberRole(membershipId, value), "Rol actualizado"),
            )
          }
        >
          {ROLES.map((r) => (
            <DropdownMenuRadioItem key={r} value={r}>
              {ROLE_LABELS[r]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {!isSelf && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant={isActive ? "destructive" : "default"}
              onSelect={() =>
                startTransition(async () =>
                  notify(
                    await setMemberActive(membershipId, !isActive),
                    isActive ? "Acceso desactivado" : "Acceso reactivado",
                  ),
                )
              }
            >
              {isActive ? <UserX /> : <UserCheck />}
              {isActive ? "Desactivar acceso" : "Reactivar acceso"}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RevokeInvitationButton({
  invitationId,
  token,
}: {
  invitationId: string;
  token: string;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex gap-1">
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          void navigator.clipboard.writeText(`${window.location.origin}/invite/${token}`);
          toast.success("Enlace copiado");
        }}
      >
        <Copy /> Copiar enlace
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        aria-label="Revocar invitación"
        onClick={() =>
          startTransition(async () =>
            notify(await revokeInvitation(invitationId), "Invitación revocada"),
          )
        }
      >
        <Trash2 />
      </Button>
    </div>
  );
}
