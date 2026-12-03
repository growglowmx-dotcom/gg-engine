import postgres from "postgres";

import { requireEnv } from "./_env";

/**
 * Borra TODO el esquema de la app (public + app + historial de drizzle) y los usuarios de Auth.
 * Solo para desarrollo local: se niega a correr contra hosts que no sean locales.
 */
async function main() {
  const url = requireEnv("DATABASE_URL");
  const host = new URL(url).hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(host) && process.env.ALLOW_DB_RESET !== "1") {
    throw new Error(`db:reset solo corre en local (host actual: ${host}).`);
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(`
      drop schema if exists drizzle cascade;
      drop schema if exists app cascade;
      drop schema public cascade;
      create schema public;
      grant usage on schema public to postgres, anon, authenticated, service_role;
      grant all on schema public to postgres, service_role;
      alter default privileges in schema public grant all on tables to postgres, authenticated, service_role;
      alter default privileges in schema public grant all on functions to postgres, authenticated, service_role;
      alter default privileges in schema public grant all on sequences to postgres, authenticated, service_role;
      delete from auth.users;
    `);
    console.log("✓ Base de datos local reiniciada");
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
