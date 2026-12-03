import "dotenv/config";
import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: ".env.local" });

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: { url: process.env.DATABASE_URL! },
  // Solo gestionamos `public`; auth/storage/realtime son de Supabase.
  schemaFilter: ["public"],
  strict: true,
  verbose: true,
});
