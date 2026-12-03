import { expect, test } from "@playwright/test";

import { login } from "./helpers";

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
