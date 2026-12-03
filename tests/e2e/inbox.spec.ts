import { expect, test } from "@playwright/test";

import { login, randomWaId, receiveWhatsApp } from "./helpers";

/** Abre la conversación de un contacto buscándolo por teléfono. */
async function openConversation(page: import("@playwright/test").Page, waId: string) {
  await page.goto(`/inbox?q=${waId.slice(-7)}`);
  const item = page.getByTestId("conversation-item").first();
  await expect(item).toBeVisible();
  await item.click();
  await expect(page.getByTestId("chat-messages")).toBeVisible();
}

test("un mensaje entrante aparece en el inbox en tiempo real, sin recargar", async ({
  page,
  request,
}) => {
  await login(page, "manager", "/inbox");
  await expect(page.getByTestId("conversation-list")).toBeVisible();
  // Esperamos a que el canal de Realtime esté suscrito antes de mandar el webhook.
  await expect(page.locator("html")).toHaveAttribute("data-realtime", "SUBSCRIBED");

  const from = randomWaId();
  const name = `Realtime ${from.slice(-4)}`;
  await receiveWhatsApp(request, {
    from,
    name,
    content: { type: "text", body: "Hola, ¿tienen promoción?" },
  });

  const item = page.getByTestId("conversation-item").filter({ hasText: name });
  await expect(item).toBeVisible({ timeout: 15_000 });
  await expect(item.getByTestId("conversation-preview")).toHaveText("Hola, ¿tienen promoción?");
  await expect(item.getByTestId("unread-count")).toHaveText("1");
  await expect(item).toContainText("IA");
});

test("el gerente asigna, el asesor toma control y responde con su nombre y estado", async ({
  browser,
  request,
}) => {
  const from = randomWaId();
  const name = `Asignación ${from.slice(-4)}`;
  await receiveWhatsApp(request, { from, name, content: { type: "text", body: "Quiero agendar" } });

  // Gerente: asigna a Ana desde la ficha del lead.
  const managerPage = await (await browser.newContext()).newPage();
  await login(managerPage, "manager");
  await openConversation(managerPage, from);
  await managerPage
    .getByTestId("lead-panel")
    .getByLabel("Asignar conversación")
    .selectOption({ label: "Ana López" });
  await expect(managerPage.getByText("Conversación asignada")).toBeVisible();

  // Asesora: la ve (está asignada a ella), toma control y responde.
  const agentPage = await (await browser.newContext()).newPage();
  await login(agentPage, "agent");
  await openConversation(agentPage, from);
  await expect(agentPage.getByTestId("handler-indicator")).toHaveText(/Responde la IA/);
  await agentPage.getByTestId("take-control").click();
  await expect(agentPage.getByTestId("handler-indicator")).toHaveText(/Responde Ana López/);
  await expect(agentPage.getByTestId("internal-note").last()).toContainText("Tomó el control");

  await agentPage.getByTestId("composer-input").fill("¡Hola! Te ayudo a agendar 😊");
  await agentPage.getByTestId("composer-send").click();
  const sent = agentPage.getByTestId("message").filter({ hasText: "Te ayudo a agendar" }).last();
  await expect(sent.getByTestId("message-author")).toHaveText("Ana López");
  // El cliente simulado marca entregado y luego leído.
  await expect(sent).toHaveAttribute("data-status", /delivered|read/, { timeout: 15_000 });

  // El gerente lo ve llegar en tiempo real.
  await expect(
    managerPage.getByTestId("message").filter({ hasText: "Te ayudo a agendar" }),
  ).toBeVisible({
    timeout: 15_000,
  });
});

test("con la ventana de 24 h cerrada solo se permiten plantillas", async ({ page, request }) => {
  const from = randomWaId();
  await receiveWhatsApp(request, {
    from,
    name: "Ventana Cerrada",
    content: { type: "text", body: "Hola (hace 2 días)" },
    timestamp: new Date(Date.now() - 2 * 24 * 3600 * 1000),
  });
  await login(page, "manager");
  await openConversation(page, from);

  await expect(page.getByTestId("window-closed")).toBeVisible();
  await expect(page.getByTestId("composer-input")).toBeDisabled();

  await page.getByTestId("open-templates-banner").click();
  await page.getByTestId("template-option").filter({ hasText: "bienvenida" }).click();
  await expect(page.getByTestId("template-param-0")).toHaveValue("Ventana");
  await page.getByTestId("template-send").click();
  await expect(page.getByText("Plantilla enviada")).toBeVisible();
  await expect(
    page.getByTestId("message").filter({ hasText: "¡Hola Ventana! Gracias por escribir" }),
  ).toBeVisible();
});

test("notas internas: se guardan en amarillo y no se envían", async ({ page, request }) => {
  const from = randomWaId();
  await receiveWhatsApp(request, {
    from,
    name: "Con Nota",
    content: { type: "text", body: "Hola" },
  });
  await login(page, "manager");
  await openConversation(page, from);

  await page.getByTestId("toggle-note").click();
  await page.getByTestId("composer-input").fill("Prefiere que le llamen por la tarde");
  await page.getByTestId("composer-send").click();
  await expect(
    page.getByTestId("internal-note").filter({ hasText: "Prefiere que le llamen" }),
  ).toBeVisible();
  await expect(
    page.getByTestId("message").filter({ hasText: "Prefiere que le llamen" }),
  ).toHaveCount(0);
});

test("el asesor no ve conversaciones que no le asignaron", async ({ page, request }) => {
  const from = randomWaId();
  await receiveWhatsApp(request, {
    from,
    name: "No Asignada",
    content: { type: "text", body: "Hola" },
  });
  await login(page, "agent");
  await page.goto(`/inbox?q=${from.slice(-7)}`);
  await expect(page.getByText("No hay conversaciones con estos filtros.")).toBeVisible();
});
