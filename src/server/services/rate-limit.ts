import "server-only";

import { sql } from "drizzle-orm";

import { adminDb } from "@/server/db/admin";

/**
 * Rate limit de ventana fija en Postgres (`app.rate_limit_hit`, drizzle/0003).
 * Funciona en serverless (sin memoria compartida). Devuelve true si se permite.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const rows = await adminDb().execute<{ allowed: boolean }>(
    sql`select app.rate_limit_hit(${key}, ${windowSeconds}, ${max}) as allowed`,
  );
  return rows[0]?.allowed ?? false;
}

export const LIMITS = {
  /** Mensajes enviados por usuario. */
  send: { max: 30, windowSeconds: 60 },
  /** Webhooks por IP (muy holgado: Meta manda ráfagas). */
  webhook: { max: 600, windowSeconds: 60 },
} as const;
