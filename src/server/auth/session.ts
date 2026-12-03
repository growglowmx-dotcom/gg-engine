import "server-only";

import { and, asc, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { asUser, type JwtClaims } from "@/server/db/rls";
import { memberships, organizations, profiles } from "@/server/db/schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can, type OrgFlags, type Permission, type Role } from "./permissions";

export const ACTIVE_ORG_COOKIE = "gg_org";

export type SessionOrg = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  locale: string;
  flags: OrgFlags;
};

export type Session = {
  claims: JwtClaims;
  userId: string;
  email: string | null;
  fullName: string | null;
  avatarUrl: string | null;
  membershipId: string;
  role: Role;
  org: SessionOrg;
  orgs: { id: string; name: string; role: Role }[];
};

/** Lee y verifica el JWT del usuario (o null si no hay sesión). Deduplicado por request. */
export const getClaims = cache(async (): Promise<JwtClaims | null> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return data.claims as JwtClaims;
});

/**
 * Sesión completa: usuario + organización activa + rol. Las consultas pasan por RLS.
 * Devuelve null si no hay usuario o no pertenece a ninguna organización activa.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const claims = await getClaims();
  if (!claims) return null;

  const rows = await asUser(claims, async (tx) => {
    const orgRows = await tx
      .select({
        membershipId: memberships.id,
        role: memberships.role,
        org: organizations,
      })
      .from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
      .where(and(eq(memberships.userId, claims.sub), eq(memberships.isActive, true)))
      .orderBy(asc(organizations.name));
    const [profile] = await tx.select().from(profiles).where(eq(profiles.id, claims.sub));
    return { orgRows, profile };
  });

  const active = rows.orgRows;
  if (active.length === 0) return null;

  const preferred = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value;
  const current = active.find((r) => r.org.id === preferred) ?? active[0]!;
  const settings = current.org.settings ?? {};

  return {
    claims,
    userId: claims.sub,
    email: (claims.email as string | undefined) ?? rows.profile?.email ?? null,
    fullName: rows.profile?.fullName ?? null,
    avatarUrl: rows.profile?.avatarUrl ?? null,
    membershipId: current.membershipId,
    role: current.role,
    org: {
      id: current.org.id,
      name: current.org.name,
      slug: current.org.slug,
      timezone: current.org.timezone,
      currency: current.org.currency,
      locale: current.org.locale,
      flags: { marketingCanViewConversations: Boolean(settings.marketing_can_view_conversations) },
    },
    orgs: active.map((r) => ({ id: r.org.id, name: r.org.name, role: r.role })),
  };
});

/** Exige sesión; si no hay, redirige a /login (o a /sin-organizacion si no tiene membresía). */
export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (session) return session;
  const claims = await getClaims();
  redirect(claims ? "/sin-organizacion" : "/login");
}

/** Exige un permiso de UI; si no lo tiene, redirige a /sin-acceso. */
export async function requirePermission(permission: Permission): Promise<Session> {
  const session = await requireSession();
  if (!can(session.role, permission, session.org.flags)) {
    redirect("/sin-acceso");
  }
  return session;
}

/** Ejecuta consultas con RLS como el usuario de la sesión actual. */
export async function withSession<T>(
  fn: (tx: Parameters<Parameters<typeof asUser>[1]>[0], session: Session) => Promise<T>,
): Promise<T> {
  const session = await requireSession();
  return asUser(session.claims, (tx) => fn(tx, session));
}
