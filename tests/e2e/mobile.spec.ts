import { expect, test } from "@playwright/test";

import { login, randomWaId, receiveWhatsApp } from "./helpers";

test("móvil: menú lateral, navegación y sin scroll horizontal", async ({ page }) => {
  await login(page, "agent");

  await expect(page.getByTestId("app-sidebar")).toBeHidden();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "Abrir menú" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("nav-inbox").click();
  await expect(page).toHaveURL(/\/inbox$/);
  await expect(dialog).toBeHidden();
});

test("móvil: inbox lista → chat → volver", async ({ page, request }) => {
  const from = randomWaId();
  await receiveWhatsApp(request, {
    from,
    name: "Móvil Prueba",
    content: { type: "text", body: "Hola desde el cel" },
  });
  await login(page, "manager", `/inbox?q=${from.slice(-7)}`);

  const item = page.getByTestId("conversation-item").first();
  await expect(item).toBeVisible();
  await item.click();
  await expect(page.getByTestId("chat-messages")).toBeVisible();
  await expect(page.getByTestId("conversation-list")).toBeHidden();
  await expect(page.getByTestId("message").filter({ hasText: "Hola desde el cel" })).toBeVisible();

  // Ficha del lead en panel lateral.
  await page.getByTestId("open-lead-panel").click();
  await expect(page.getByRole("dialog").getByTestId("lead-panel")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByTestId("chat-back").click();
  await expect(page.getByTestId("conversation-list")).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
