import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { config } from "dotenv";

import { inboundMessagePayload, type InboundContent } from "../../src/server/whatsapp/fixtures";
import { signPayload } from "../../src/server/whatsapp/signature";

config({ path: ".env.local", quiet: true });

export const PASSWORD = process.env.SEED_DEFAULT_PASSWORD ?? "GrowGlow2026!";

export const ROLE_USERS = {
  admin: { email: "admin@growglow.test", label: "Administrador" },
  manager: { email: "carlos@growglow.test", label: "Gerente de ventas" },
  agent: { email: "ana@growglow.test", label: "Asesor" },
  marketing: { email: "paola@growglow.test", label: "Marketing" },
} as const;

export type SeedRole = keyof typeof ROLE_USERS;

export async function login(page: Page, role: SeedRole, next?: string) {
  await page.goto(next ? `/login?next=${encodeURIComponent(next)}` : "/login");
  await page.getByLabel("Correo").fill(ROLE_USERS[role].email);
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("org-name")).toHaveText("GrowGlow MX");
}

// ── WhatsApp: webhooks firmados como los de Meta (mismo camino que producción) ──

/** Igual que src/lib/env.ts: sin WHATSAPP_APP_SECRET, en mock se usa el secreto de desarrollo. */
const WA_SECRET = process.env.WHATSAPP_APP_SECRET || "dev-only-whatsapp-app-secret";
export const SEED_PHONE_NUMBER_ID = "SEED_PHONE_NUMBER_ID";

/** wa_id único de Tijuana (521 664 …) para que cada prueba tenga su propio contacto. */
export function randomWaId() {
  return `5216648${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
}

export async function receiveWhatsApp(
  request: APIRequestContext,
  opts: { from: string; name: string; content: InboundContent; timestamp?: Date },
) {
  const payload = inboundMessagePayload(
    {
      phoneNumberId: SEED_PHONE_NUMBER_ID,
      from: opts.from,
      profileName: opts.name,
      timestamp: opts.timestamp,
    },
    opts.content,
  );
  const body = JSON.stringify(payload);
  const res = await request.post("/api/webhooks/whatsapp", {
    data: body,
    headers: {
      "Content-Type": "application/json",
      "X-Hub-Signature-256": signPayload(body, WA_SECRET),
    },
  });
  expect(res.status(), await res.text()).toBe(200);
}
