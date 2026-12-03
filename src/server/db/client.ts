import "server-only";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { serverEnv } from "@/lib/env";
import * as schema from "./schema";

export type Database = ReturnType<typeof createDatabase>;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

function createDatabase() {
  const client = postgres(serverEnv().DATABASE_URL, {
    // Supavisor en modo transacción no soporta prepared statements.
    prepare: false,
    max: process.env.NODE_ENV === "production" ? 5 : 10,
    onnotice: () => {},
  });
  return drizzle(client, { schema });
}

// Reutiliza la conexión entre recargas en desarrollo.
const globalForDb = globalThis as unknown as { __ggDb?: Database };

export function getDb(): Database {
  globalForDb.__ggDb ??= createDatabase();
  return globalForDb.__ggDb;
}
