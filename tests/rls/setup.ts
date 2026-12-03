import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

if (!process.env.DATABASE_URL) {
  throw new Error("Tests RLS: falta DATABASE_URL (corre `pnpm supabase start` y `pnpm db:reset`).");
}
