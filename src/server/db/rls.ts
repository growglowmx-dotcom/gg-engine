import "server-only";

import { sql } from "drizzle-orm";

import { getDb, type Tx } from "./client";

export type JwtClaims = {
  sub: string;
  role?: string;
  email?: string;
  [key: string]: unknown;
};

/**
 * Ejecuta `fn` dentro de una transacción con el rol `authenticated` y los claims
 * del usuario: **RLS aplica** a todas las consultas Drizzle dentro de `fn`.
 *
 * Es la forma por defecto de tocar la BD desde Server Components y Server Actions.
 */
export async function asUser<T>(claims: JwtClaims, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const fullClaims = { role: "authenticated", ...claims };
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`
      select
        set_config('request.jwt.claims', ${JSON.stringify(fullClaims)}, true),
        set_config('request.jwt.claim.sub', ${fullClaims.sub}, true),
        set_config('role', 'authenticated', true)
    `);
    return fn(tx);
  });
}
