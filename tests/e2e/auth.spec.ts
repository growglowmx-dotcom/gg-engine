import { expect, test } from "@playwright/test";

import { login, ROLE_USERS, type SeedRole } from "./helpers";

test("sin sesión redirige a /login conservando el destino", async ({ page }) => {
  await page.goto("/pipeline");
  await expect(page).toHaveURL(/\/login\?next=%2Fpipeline/);
  await expect(page.getByRole("heading", { name: "Inicia sesión" })).toBeVisible();
});

test("contraseña incorrecta muestra un error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Correo").fill(ROLE_USERS.admin.email);
  await page.getByLabel("Contraseña").fill("incorrecta123");
  await page.getByTestId("login-submit").click();
  await expect(page.getByText("Correo o contraseña incorrectos")).toBeVisible();
});

test("después de entrar regresa a la ruta solicitada", async ({ page }) => {
  await login(page, "manager", "/pipeline");
  await expect(page).toHaveURL(/\/pipeline$/);
});

const NAV: Record<SeedRole, { visible: string[]; hidden: string[]; forbidden: string }> = {
  admin: {
    visible: [
      "home",
      "inbox",
      "contacts",
      "pipeline",
      "analytics",
      "tasks",
      "team",
      "goals",
      "settings",
    ],
    hidden: [],
    forbidden: "",
  },
  manager: {
    visible: [
      "home",
      "inbox",
      "contacts",
      "pipeline",
      "analytics",
      "tasks",
      "team",
      "goals",
      "settings",
    ],
    hidden: [],
    forbidden: "/settings/users",
  },
  agent: {
    visible: ["home", "inbox", "contacts", "pipeline", "tasks", "goals"],
    hidden: ["analytics", "team", "settings"],
    forbidden: "/analytics",
  },
  marketing: {
    visible: ["home", "analytics", "tasks", "goals", "settings"],
    hidden: ["inbox", "contacts", "pipeline", "team"],
    forbidden: "/inbox",
  },
};

for (const role of Object.keys(NAV) as SeedRole[]) {
  test(`rol ${role}: menú y rutas según permisos`, async ({ page }) => {
    await login(page, role);
    await expect(page.getByTestId("user-role")).toHaveText(ROLE_USERS[role].label);

    const sidebar = page.getByTestId("app-sidebar");
    for (const item of NAV[role].visible) {
      await expect(sidebar.getByTestId(`nav-${item}`)).toBeVisible();
    }
    for (const item of NAV[role].hidden) {
      await expect(sidebar.getByTestId(`nav-${item}`)).toHaveCount(0);
    }

    if (NAV[role].forbidden) {
      await page.goto(NAV[role].forbidden);
      await expect(page).toHaveURL(/\/sin-acceso$/);
      await expect(page.getByText("No tienes acceso a esta sección")).toBeVisible();
    }
  });
}

test("los KPIs del inicio respetan RLS: un asesor ve menos contactos que el admin", async ({
  browser,
}) => {
  async function contactsFor(role: SeedRole) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await login(page, role);
    const value = await page.getByTestId("kpi-contacts").getByTestId("kpi-value").innerText();
    await context.close();
    return Number(value.replace(/\D/g, ""));
  }
  const admin = await contactsFor("admin");
  const agent = await contactsFor("agent");
  // Los seeds crean 120; otras pruebas e2e agregan contactos por webhook.
  expect(admin).toBeGreaterThanOrEqual(120);
  expect(agent).toBeGreaterThan(0);
  expect(agent).toBeLessThan(admin);
});

test("cerrar sesión", async ({ page }) => {
  await login(page, "agent");
  await page.getByTestId("user-menu").click();
  await page.getByTestId("sign-out").click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
});
