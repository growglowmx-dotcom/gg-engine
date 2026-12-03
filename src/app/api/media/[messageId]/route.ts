import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { getSession } from "@/server/auth/session";
import { asUser } from "@/server/db/rls";
import { messages } from "@/server/db/schema";
import { signedMediaUrl } from "@/server/whatsapp/media";

/**
 * Sirve un medio del inbox: valida con RLS que el usuario vea la conversación y
 * redirige a una URL firmada de Storage que expira en 5 minutos.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/media/[messageId]">) {
  const { messageId } = await ctx.params;
  if (!z.uuid().safeParse(messageId).success) return new Response("No encontrado", { status: 404 });

  const session = await getSession();
  if (!session) return new Response("No autenticado", { status: 401 });

  const [msg] = await asUser(session.claims, (tx) =>
    tx
      .select({ path: messages.mediaPath })
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.organizationId, session.org.id))),
  );
  if (!msg) return new Response("No encontrado", { status: 404 });
  if (!msg.path) return new Response("El archivo aún se está descargando", { status: 202 });

  const url = await signedMediaUrl(msg.path);
  return new Response(null, {
    status: 302,
    headers: { Location: url, "Cache-Control": "private, max-age=240" },
  });
}
