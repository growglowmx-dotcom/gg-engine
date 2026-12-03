import "server-only";

import { and, asc, desc, eq, gt, isNull } from "drizzle-orm";

import type { Tx } from "@/server/db/client";
import { invitations, memberships, profiles } from "@/server/db/schema";

export async function listMembers(tx: Tx, organizationId: string) {
  return tx
    .select({
      id: memberships.id,
      userId: memberships.userId,
      role: memberships.role,
      isActive: memberships.isActive,
      isAvailable: memberships.isAvailable,
      fullName: profiles.fullName,
      email: profiles.email,
      createdAt: memberships.createdAt,
    })
    .from(memberships)
    .leftJoin(profiles, eq(profiles.id, memberships.userId))
    .where(eq(memberships.organizationId, organizationId))
    .orderBy(desc(memberships.isActive), asc(memberships.role), asc(profiles.fullName));
}

/** Invitaciones pendientes (RLS: solo admins las ven). */
export async function listPendingInvitations(tx: Tx, organizationId: string) {
  return tx
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      token: invitations.token,
      expiresAt: invitations.expiresAt,
    })
    .from(invitations)
    .where(
      and(
        eq(invitations.organizationId, organizationId),
        isNull(invitations.acceptedAt),
        gt(invitations.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(invitations.createdAt));
}
