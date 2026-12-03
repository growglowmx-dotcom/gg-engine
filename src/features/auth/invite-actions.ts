"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ACTIVE_ORG_COOKIE, getClaims } from "@/server/auth/session";
import { acceptInvitation } from "@/server/services/invitations";

export type AcceptState = { error?: string } | undefined;

export async function acceptInvite(_prev: AcceptState, formData: FormData): Promise<AcceptState> {
  const token = z.string().min(10).safeParse(formData.get("token"));
  if (!token.success) return { error: "Invitación inválida" };

  const claims = await getClaims();
  if (!claims) redirect(`/login?next=/invite/${token.data}`);

  const password = formData.get("password");
  if (typeof password === "string" && password.length > 0) {
    if (password.length < 8) return { error: "La contraseña debe tener al menos 8 caracteres" };
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { error: "No se pudo guardar la contraseña" };
  }

  const result = await acceptInvitation(token.data, {
    id: claims.sub,
    email: (claims.email as string | undefined) ?? null,
  });
  if (!result.ok) return { error: result.error };

  (await cookies()).set(ACTIVE_ORG_COOKIE, result.organizationId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect("/");
}
