import "server-only";

import { sql } from "drizzle-orm";

import { getDb, type Tx } from "./client";

/**
 * Acceso SIN RLS (rol del dueño de la BD). Solo para:
 *   - webhooks (src/app/api/**), jobs de Inngest (src/server/jobs/**) y scripts.
 * ESLint prohíbe importarlo desde la UI. Cada escritura queda en audit_log con
 * `actor_type` = 'system' o 'ai' (ver `asSystem`).
 */
export const adminDb = () => getDb();

/** Transacción de sistema que marca el actor para la auditoría ('system' | 'ai'). */
export async function asSystem<T>(actor: "system" | "ai", fn: (tx: Tx) => Promise<T>): Promise<T> {
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.actor_type', ${actor}, true)`);
    return fn(tx);
  });
}
