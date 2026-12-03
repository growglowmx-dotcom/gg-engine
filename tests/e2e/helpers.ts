import { expect, type Page } from "@playwright/test";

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
