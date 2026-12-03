import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { login, randomWaId, receiveWhatsApp } from "./helpers";

test("contactos: buscar, editar y exportar CSV", async ({ page, request }) => {
  const from = randomWaId();
  await receiveWhatsApp(request, {
    from,
    name: "Editable",
    content: { type: "text", body: "Hola" },
  });

  await login(page, "manager", "/contacts");
  await expect(page.getByTestId("contacts-table")).toBeVisible();
  await page.getByTestId("contacts-search").fill(from.slice(-7));
  await expect(page.getByTestId("contact-row")).toHaveCount(1);
  await page.getByTestId("contact-row").getByRole("link").click();

  await expect(page.getByTestId("contact-form")).toBeVisible();
  await page.getByLabel("Nombre").fill("Valentina Editada");
  await page.getByLabel("Ciudad").fill("Rosarito");
  await page.getByTestId("contact-save").click();
  await expect(page.getByText("Contacto guardado")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Valentina Editada" })).toBeVisible();

  await page.goto(`/contacts?q=${from.slice(-7)}`);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("contacts-export").click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^contactos-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = await readFile((await download.path())!, "utf8");
  const lines = csv.trim().split("\r\n");
  expect(lines[0]).toContain("Teléfono");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toContain("Valentina Editada");
  expect(lines[1]).toContain("Rosarito");
});

test("contactos: importar CSV con normalización y deduplicación", async ({ page }) => {
  await login(page, "manager", "/contacts/import");
  await page.getByTestId("import-file").setInputFiles("tests/e2e/fixtures/contacts.csv");
  await expect(page.getByTestId("import-summary")).toHaveText(
    "2 contactos válidos · 2 inválidos · 1 repetidos en el archivo",
  );
  await page.getByTestId("import-submit").click();
  const report = page.getByTestId("import-report");
  await expect(report).toBeVisible();
  // Puede correr varias veces sobre la misma BD: creados + actualizados = 2.
  const created = Number(await page.getByTestId("import-creados").innerText());
  const updated = Number(await page.getByTestId("import-actualizados").innerText());
  expect(created + updated).toBe(2);
  await expect(page.getByTestId("import-inválidos")).toHaveText("2");
});

test("el asesor no puede importar ni exportar", async ({ page }) => {
  await login(page, "agent", "/contacts");
  await expect(page.getByTestId("contacts-table")).toBeVisible();
  await expect(page.getByTestId("contacts-import")).toHaveCount(0);
  await expect(page.getByTestId("contacts-export")).toHaveCount(0);
  const res = await page.request.get("/api/contacts/export");
  expect(res.status()).toBe(403);
});
