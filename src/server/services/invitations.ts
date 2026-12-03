import "server-only";

import { randomBytes } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";

import { publicEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Role } from "@/server/auth/permissions";
import type { Session } from "@/server/auth/session";
import { asSystem } from "@/server/db/admin";
import { asUser } from "@/server/db/rls";
import { invitations, memberships } from "@/server/db/schema";

const INVITE_TTL_DAYS = 7;

export function invitationUrl(token: string) {
  return `${publicEnv.NEXT_PUBLIC_APP_URL}/invite/${token}`;
}

/**
 * Crea una invitación. La inserción pasa por RLS (solo admins pueden), y luego se
 * envía el correo de invitación de Supabase Auth si la persona aún no tiene cuenta.
 */
export async function createInvitation(
  session: Session,
  input: { email: string; role: Role; fullName?: string },
): Promise<{ url: string; emailSent: boolean }> {
  const email = input.email.trim().toLowerCase();
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);

  await asUser(session.claims, (tx) =>
    tx.insert(invitations).values({
      organizationId: session.org.id,
      email,
      role: input.role,
      token,
      invitedBy: session.userId,
      expiresAt,
    }),
  );

  const url = invitationUrl(token);
  const supabase = createSupabaseAdminClient();
  const { error } = await supabase.auth.admin.inviteUserByEmail(email, {
    redirectTo: url,
    data: input.fullName ? { full_name: input.fullName } : undefined,
  });
  // Si ya tiene cuenta, Supabase responde email_exists: basta con compartirle el link.
  return { url, emailSent: !error };
}

export type InvitationPreview = {
  organizationName: string;
  role: Role;
  email: string;
  status: "valid" | "expired" | "accepted";
};

/** Lee una invitación por token (servicio privilegiado: el invitado aún no es miembro). */
export async function getInvitationPreview(token: string): Promise<InvitationPreview | null> {
  return asSystem("system", async (tx) => {
    const row = await tx.query.invitations.findFirst({
      where: eq(invitations.token, token),
    });
    if (!row) return null;
    const org = await tx.query.organizations.findFirst({
      where: (o, { eq: e }) => e(o.id, row.organizationId),
    });
    return {
      organizationName: org?.name ?? "",
      role: row.role,
      email: row.email,
      status: row.acceptedAt ? "accepted" : row.expiresAt < new Date() ? "expired" : "valid",
    };
  });
}

/**
 * Acepta una invitación: valida token, vigencia y que el correo coincida con el
 * usuario autenticado; crea (o reactiva) su membresía con el rol invitado.
 */
export async function acceptInvitation(
  token: string,
  user: { id: string; email: string | null },
): Promise<{ ok: true; organizationId: string } | { ok: false; error: string }> {
  return asSystem("system", async (tx) => {
    const [invite] = await tx
      .select()
      .from(invitations)
      .where(and(eq(invitations.token, token), isNull(invitations.acceptedAt)))
      .for("update");
    if (!invite) return { ok: false, error: "La invitación no existe o ya fue usada" };
    if (invite.expiresAt < new Date()) return { ok: false, error: "La invitación expiró" };
    if (!user.email || invite.email !== user.email.toLowerCase()) {
      return {
        ok: false,
        error: `Esta invitación es para ${invite.email}. Entra con esa cuenta para aceptarla.`,
      };
    }

    await tx
      .insert(memberships)
      .values({ organizationId: invite.organizationId, userId: user.id, role: invite.role })
      .onConflictDoUpdate({
        target: [memberships.organizationId, memberships.userId],
        set: { role: invite.role, isActive: true },
      });
    await tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(eq(invitations.id, invite.id));
    return { ok: true, organizationId: invite.organizationId };
  });
}
