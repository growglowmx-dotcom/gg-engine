import { describe, expect, it } from "vitest";

import { can, permissionsFor } from "@/server/auth/permissions";

describe("matriz de permisos de UI", () => {
  it("admin puede todo", () => {
    expect(permissionsFor("admin").size).toBeGreaterThan(15);
    expect(can("admin", "settings.users")).toBe(true);
    expect(can("admin", "settings.ai")).toBe(true);
  });

  it("gerente ve reportes y reasigna, pero no configura integraciones", () => {
    expect(can("manager", "analytics.team")).toBe(true);
    expect(can("manager", "leads.reassign")).toBe(true);
    expect(can("manager", "settings.whatsapp")).toBe(false);
    expect(can("manager", "settings.users")).toBe(false);
  });

  it("asesor ve inbox, pipeline y tareas; no analítica ni equipo", () => {
    expect(can("agent", "inbox.view")).toBe(true);
    expect(can("agent", "pipeline.view")).toBe(true);
    expect(can("agent", "tasks.view")).toBe(true);
    expect(can("agent", "analytics.view")).toBe(false);
    expect(can("agent", "team.view")).toBe(false);
    expect(can("agent", "settings.view")).toBe(false);
    expect(can("agent", "contacts.import")).toBe(false);
    expect(can("agent", "contacts.export")).toBe(false);
  });

  it("importar y exportar contactos es de gerentes y admin", () => {
    for (const role of ["admin", "manager"] as const) {
      expect(can(role, "contacts.import")).toBe(true);
      expect(can(role, "contacts.export")).toBe(true);
    }
    expect(can("marketing", "contacts.export", { marketingCanViewConversations: true })).toBe(
      false,
    );
  });

  it("marketing ve analítica sin conversaciones (configurable)", () => {
    expect(can("marketing", "analytics.view")).toBe(true);
    expect(can("marketing", "inbox.view")).toBe(false);
    expect(can("marketing", "contacts.view")).toBe(false);
    expect(can("marketing", "inbox.view", { marketingCanViewConversations: true })).toBe(true);
    expect(can("marketing", "pipeline.view", { marketingCanViewConversations: true })).toBe(false);
  });
});
