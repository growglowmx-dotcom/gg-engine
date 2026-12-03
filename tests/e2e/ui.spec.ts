import { expect, test } from "@playwright/test";

import { login } from "./helpers";

test("modo oscuro se aplica y persiste al navegar", async ({ page }) => {
  await login(page, "admin");
  await page.getByTestId("theme-toggle").click();
  await page.getByTestId("theme-dark").click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByTestId("app-sidebar").getByTestId("nav-tasks").click();
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("admin ve el equipo y puede crear una invitación", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/settings/users");
  await expect(page.getByTestId("member-row")).toHaveCount(9);

  const email = `e2e-${Date.now()}@growglow.test`;
  await page.getByLabel("Correo").fill(email);
  await page.getByLabel("Rol").selectOption("agent");
  await page.getByRole("button", { name: "Invitar" }).click();
  await expect(page.getByText(`Invitación enviada a ${email}`)).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
});

test("los módulos pendientes muestran su fase", async ({ page }) => {
  await login(page, "manager");
  await page.goto("/pipeline");
  await expect(page.getByText("Disponible en la Fase 5")).toBeVisible();
});
