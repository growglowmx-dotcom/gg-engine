"use client";

import { Building2, Check, LogOut } from "lucide-react";
import { useTransition } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut, switchOrganization } from "@/features/auth/actions";
import { initials } from "@/lib/utils";

export type UserMenuProps = {
  name: string;
  email: string | null;
  avatarUrl: string | null;
  roleLabel: string;
  currentOrgId: string;
  orgs: { id: string; name: string }[];
};

export function UserMenu({ name, email, avatarUrl, roleLabel, currentOrgId, orgs }: UserMenuProps) {
  const [pending, startTransition] = useTransition();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-9 gap-2 px-1.5 sm:px-2"
          aria-label="Menú de usuario"
          data-testid="user-menu"
        >
          <Avatar className="size-7">
            {avatarUrl && <AvatarImage src={avatarUrl} alt="" />}
            <AvatarFallback>{initials(name)}</AvatarFallback>
          </Avatar>
          <span className="hidden flex-col items-start leading-tight sm:flex">
            <span className="max-w-36 truncate text-sm font-medium">{name}</span>
            <span className="text-xs text-muted-foreground" data-testid="user-role">
              {roleLabel}
            </span>
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <div className="truncate font-medium">{name}</div>
          <div className="truncate text-xs text-muted-foreground">{email}</div>
          <div className="text-xs text-muted-foreground sm:hidden">{roleLabel}</div>
        </DropdownMenuLabel>
        {orgs.length > 1 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                Organizaciones
              </DropdownMenuLabel>
              {orgs.map((org) => (
                <DropdownMenuItem
                  key={org.id}
                  disabled={pending}
                  onSelect={() => startTransition(() => switchOrganization(org.id))}
                >
                  <Building2 />
                  <span className="flex-1 truncate">{org.name}</span>
                  {org.id === currentOrgId && <Check />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          disabled={pending}
          onSelect={() => startTransition(() => signOut())}
          data-testid="sign-out"
        >
          <LogOut /> Cerrar sesión
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
