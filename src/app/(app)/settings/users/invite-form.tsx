"use client";

import { Copy, Loader2, UserPlus } from "lucide-react";
import { useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { inviteMember, type InviteState } from "@/features/settings/users-actions";
import { ROLE_LABELS, ROLES } from "@/server/auth/permissions";

export function InviteForm() {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteMember, undefined);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success(
        state.emailSent
          ? `Invitación enviada a ${state.email}`
          : `Invitación creada. ${state.email} ya tiene cuenta: compártele el enlace.`,
      );
      formRef.current?.reset();
    } else {
      toast.error(state.error);
    }
  }, [state]);

  return (
    <div className="space-y-4">
      <form
        ref={formRef}
        action={action}
        className="grid gap-3 sm:grid-cols-[1fr_1fr_12rem_auto] sm:items-end"
      >
        <div className="grid gap-1.5">
          <Label htmlFor="invite-email">Correo</Label>
          <Input
            id="invite-email"
            name="email"
            type="email"
            required
            placeholder="asesor@empresa.com"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="invite-name">Nombre (opcional)</Label>
          <Input id="invite-name" name="fullName" placeholder="Nombre y apellido" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="invite-role">Rol</Label>
          <NativeSelect id="invite-role" name="role" defaultValue="agent">
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <UserPlus />}
          Invitar
        </Button>
      </form>
      {state?.ok && (
        <div className="flex items-center gap-2 rounded-md bg-muted p-2 text-sm">
          <code className="min-w-0 flex-1 truncate">{state.url}</code>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              void navigator.clipboard.writeText(state.url);
              toast.success("Enlace copiado");
            }}
          >
            <Copy /> Copiar
          </Button>
        </div>
      )}
    </div>
  );
}
