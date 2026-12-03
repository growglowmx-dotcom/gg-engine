import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

// Los tests de integración siempre usan el cliente simulado y la cola inline.
process.env.WHATSAPP_MODE = "mock";
process.env.QUEUE_MODE = "inline";
process.env.WHATSAPP_APP_SECRET = "integration-test-secret";

if (!process.env.DATABASE_URL) {
  throw new Error(
    "Tests de integración: falta DATABASE_URL (corre `pnpm supabase start` y `pnpm db:reset`).",
  );
}
