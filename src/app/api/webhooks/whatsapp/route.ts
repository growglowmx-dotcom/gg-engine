import { timingSafeEqual } from "node:crypto";

import { serverEnv } from "@/lib/env";
import { LIMITS, rateLimit } from "@/server/services/rate-limit";
import { ingestWhatsAppWebhook, MAX_WEBHOOK_BYTES } from "@/server/whatsapp/ingest";

/** Verificación del webhook en Meta (hub.challenge). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  const expected = serverEnv().WHATSAPP_VERIFY_TOKEN ?? "";

  const ok =
    mode === "subscribe" &&
    expected.length > 0 &&
    token.length === expected.length &&
    timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  if (!ok) return new Response("Forbidden", { status: 403 });
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

/** Eventos de WhatsApp: firma → webhook_events (dedupe) → cola → 200 inmediato. */
export async function POST(request: Request) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_WEBHOOK_BYTES)
    return Response.json({ error: "Cuerpo demasiado grande" }, { status: 413 });

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!(await rateLimit(`webhook:wa:${ip}`, LIMITS.webhook.max, LIMITS.webhook.windowSeconds))) {
    return Response.json({ error: "Demasiadas peticiones" }, { status: 429 });
  }

  const raw = await request.text();
  const result = await ingestWhatsAppWebhook(raw, request.headers.get("x-hub-signature-256"));
  if (result.status !== 200)
    return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, duplicate: result.duplicate });
}
