"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { ROLES } from "@/server/auth/permissions";
import { requirePermission } from "@/server/auth/session";
import { dbErrorMessage } from "@/server/db/errors";
import { asUser } from "@/server/db/rls";
import { invitations, memberships } from "@/server/db/schema";
import { createInvitation } from "@/server/services/invitations";

import type { ActionResult } from "@/lib/action-result";

export type { ActionResult };

const roleSchema = z.enum(ROLES);

export async function updateMemberRole(membershipId: string, role: string): Promise<ActionResult> {
  const session = await requirePermission("settings.users");
  const parsed = roleSchema.safeParse(role);
  if (!parsed.success) return { ok: false, error: "Rol inválido" };
  try {
    // RLS: solo admins pueden actualizar memberships; el trigger protege al último admin.
    const updated = await asUser(session.claims, (tx) =>
      tx
        .update(memberships)
        .set({ role: parsed.data })
        .where(
          and(eq(memberships.id, membershipId), eq(memberships.organizationId, session.org.id)),
        )
        .returning({ id: memberships.id }),
    );
    if (updated.length === 0) return { ok: false, error: "No tienes permiso para hacer esto" };
  } catch (error) {
    return { ok: false, error: dbErrorMessage(error) };
  }
  revalidatePath("/settings/users");
  return { ok: true };
}

export async function setMemberActive(
  membershipId: string,
  isActive: boolean,
): Promise<ActionResult> {
  const session = await requirePermission("settings.users");
  try {
    const updated = await asUser(session.claims, (tx) =>
      tx
        .update(memberships)
        .set({ isActive })
        .where(
          and(eq(memberships.id, membershipId), eq(memberships.organizationId, session.org.id)),
        )
        .returning({ id: memberships.id }),
    );
    if (updated.length === 0) return { ok: false, error: "No tienes permiso para hacer esto" };
  } catch (error) {
    return { ok: false, error: dbErrorMessage(error) };
  }
  revalidatePath("/settings/users");
  return { ok: true };
}

const inviteSchema = z.object({
  email: z.email("Correo inválido"),
  role: roleSchema,
  fullName: z.string().trim().max(120).optional(),
});

export type InviteState =
  | { ok: true; url: string; emailSent: boolean; email: string }
  | { ok: false; error: string }
  | undefined;

export async function inviteMember(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const session = await requirePermission("settings.users");
  const parsed = inviteSchema.safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
    fullName: formData.get("fullName") || undefined,
  });
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  try {
    const result = await createInvitation(session, parsed.data);
    revalidatePath("/settings/users");
    return { ok: true, ...result, email: parsed.data.email };
  } catch (error) {
    return { ok: false, error: dbErrorMessage(error, "No se pudo crear la invitación") };
  }
}

export async function revokeInvitation(invitationId: string): Promise<ActionResult> {
  const session = await requirePermission("settings.users");
  try {
    await asUser(session.claims, (tx) =>
      tx
        .delete(invitations)
        .where(
          and(eq(invitations.id, invitationId), eq(invitations.organizationId, session.org.id)),
        ),
    );
  } catch (error) {
    return { ok: false, error: dbErrorMessage(error) };
  }
  revalidatePath("/settings/users");
  return { ok: true };
}
