import { z } from "zod";

/**
 * Variables de entorno validadas con Zod.
 * - `publicEnv`: seguras para el navegador (prefijo NEXT_PUBLIC_).
 * - `serverEnv()`: solo servidor; se valida en el primer uso para no romper el build.
 * Documentadas en `.env.example`.
 */

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
});

const serverSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-5-5"),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_GRAPH_API_VERSION: z.string().default("v23.0"),
  /** auto = cloud si hay WHATSAPP_ACCESS_TOKEN, mock si no. */
  WHATSAPP_MODE: z.enum(["auto", "cloud", "mock"]).default("auto"),
  INNGEST_EVENT_KEY: z.string().optional(),
  INNGEST_SIGNING_KEY: z.string().optional(),
  /** auto = inngest si hay INNGEST_EVENT_KEY o INNGEST_DEV, inline (after()) si no. */
  QUEUE_MODE: z.enum(["auto", "inline", "inngest"]).default("auto"),
  INNGEST_DEV: z.string().optional(),
  NODE_ENV: z.string().default("development"),
});

// Next.js solo inyecta NEXT_PUBLIC_* en el cliente si se leen de forma literal.
export const publicEnv = publicSchema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || undefined,
});

let cachedServerEnv: z.infer<typeof serverSchema> | undefined;

export function serverEnv() {
  if (typeof window !== "undefined") {
    throw new Error("serverEnv() no puede usarse en el navegador");
  }
  cachedServerEnv ??= serverSchema.parse(process.env);
  return cachedServerEnv;
}

/** Cliente de WhatsApp efectivo: la Graph API real o el mock local. */
export function whatsappMode(): "cloud" | "mock" {
  const env = serverEnv();
  if (env.WHATSAPP_MODE !== "auto") return env.WHATSAPP_MODE;
  return env.WHATSAPP_ACCESS_TOKEN ? "cloud" : "mock";
}

/** Cola efectiva: Inngest o inline (after() de Next en el mismo proceso). */
export function queueMode(): "inline" | "inngest" {
  const env = serverEnv();
  if (env.QUEUE_MODE !== "auto") return env.QUEUE_MODE;
  return env.INNGEST_EVENT_KEY || env.INNGEST_DEV ? "inngest" : "inline";
}

/** Secreto con el que Meta firma los webhooks (X-Hub-Signature-256). */
export function whatsappAppSecret(): string | null {
  const env = serverEnv();
  if (env.WHATSAPP_APP_SECRET) return env.WHATSAPP_APP_SECRET;
  // Solo en desarrollo y en modo mock: secreto conocido para el simulador.
  if (env.NODE_ENV !== "production" && whatsappMode() === "mock") return DEV_WHATSAPP_APP_SECRET;
  return null;
}

/** Secreto de desarrollo para el simulador (nunca se acepta en producción). */
export const DEV_WHATSAPP_APP_SECRET = "dev-only-whatsapp-app-secret";

/** El simulador de WhatsApp solo existe en desarrollo o en modo mock (nunca contra un número real). */
export function simulatorEnabled(): boolean {
  return serverEnv().NODE_ENV !== "production" || whatsappMode() === "mock";
}
