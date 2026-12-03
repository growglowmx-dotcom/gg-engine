import { describe, expect, it } from "vitest";

import {
  canSend,
  extensionForMime,
  isOptInKeyword,
  isOptOutKeyword,
  isWindowOpen,
  messagePreview,
  renderTemplate,
  shouldApplyStatus,
  templateBodyText,
  templateParamCount,
  windowClosesAt,
} from "@/domain/whatsapp";

const NOW = new Date("2026-06-15T18:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

describe("ventana de 24 h", () => {
  it("abierta si el contacto escribió hace menos de 24 h", () => {
    expect(isWindowOpen(hoursAgo(1), NOW)).toBe(true);
    expect(isWindowOpen(hoursAgo(23.99), NOW)).toBe(true);
  });
  it("cerrada a las 24 h exactas, después o si nunca escribió", () => {
    expect(isWindowOpen(hoursAgo(24), NOW)).toBe(false);
    expect(isWindowOpen(hoursAgo(72), NOW)).toBe(false);
    expect(isWindowOpen(null, NOW)).toBe(false);
  });
  it("calcula el cierre", () => {
    expect(windowClosesAt(hoursAgo(2))?.toISOString()).toBe(
      new Date(NOW.getTime() + 22 * 3_600_000).toISOString(),
    );
    expect(windowClosesAt(undefined)).toBeNull();
  });
});

describe("canSend", () => {
  const base = { optInStatus: "opted_in" as const, now: NOW };

  it("texto y medios solo con la ventana abierta", () => {
    expect(canSend({ ...base, kind: "text", lastInboundAt: hoursAgo(2) })).toEqual({ ok: true });
    const closed = canSend({ ...base, kind: "media", lastInboundAt: hoursAgo(30) });
    expect(closed.ok).toBe(false);
    expect(!closed.ok && closed.reason).toMatch(/plantillas/);
  });
  it("plantillas aprobadas fuera de la ventana", () => {
    expect(
      canSend({
        ...base,
        kind: "template",
        lastInboundAt: hoursAgo(300),
        templateCategory: "utility",
        templateStatus: "approved",
      }),
    ).toEqual({ ok: true });
    expect(
      canSend({ ...base, kind: "template", lastInboundAt: null, templateStatus: "pending" }).ok,
    ).toBe(false);
  });
  it("no manda marketing a quien pidió la baja, pero sí servicio", () => {
    const optedOut = {
      ...base,
      optInStatus: "opted_out" as const,
      lastInboundAt: null,
      templateStatus: "approved",
    };
    expect(canSend({ ...optedOut, kind: "template", templateCategory: "marketing" }).ok).toBe(
      false,
    );
    expect(canSend({ ...optedOut, kind: "template", templateCategory: "utility" }).ok).toBe(true);
  });
  it("conversación cerrada bloquea todo menos notas", () => {
    const closed = { ...base, lastInboundAt: hoursAgo(1), conversationStatus: "closed" as const };
    expect(canSend({ ...closed, kind: "text" }).ok).toBe(false);
    expect(canSend({ ...closed, kind: "note" }).ok).toBe(true);
  });
});

describe("orden de estados", () => {
  it("solo avanza", () => {
    expect(shouldApplyStatus("queued", "sent")).toBe(true);
    expect(shouldApplyStatus("sent", "delivered")).toBe(true);
    expect(shouldApplyStatus("delivered", "read")).toBe(true);
    expect(shouldApplyStatus("sent", "read")).toBe(true);
    expect(shouldApplyStatus("read", "delivered")).toBe(false);
    expect(shouldApplyStatus("delivered", "sent")).toBe(false);
    expect(shouldApplyStatus("read", "read")).toBe(false);
  });
  it("failed solo antes de entregarse", () => {
    expect(shouldApplyStatus("sent", "failed")).toBe(true);
    expect(shouldApplyStatus("queued", "failed")).toBe(true);
    expect(shouldApplyStatus("delivered", "failed")).toBe(false);
    expect(shouldApplyStatus("read", "failed")).toBe(false);
  });
});

describe("palabras clave de baja / alta", () => {
  it.each(["BAJA", "baja", " Stop ", "alto.", "ALTO!", "Cancelar suscripción"])(
    "%s es baja",
    (t) => {
      expect(isOptOutKeyword(t)).toBe(true);
    },
  );
  it.each(["dame de baja el precio", "no quiero parar", "", null])("%s no es baja", (t) => {
    expect(isOptOutKeyword(t)).toBe(false);
  });
  it("alta", () => {
    expect(isOptInKeyword("ALTA")).toBe(true);
    expect(isOptInKeyword("hola")).toBe(false);
  });
});

describe("vista previa y plantillas", () => {
  it("vista previa por tipo", () => {
    expect(messagePreview("text", "Hola\n\nqué tal")).toBe("Hola qué tal");
    expect(messagePreview("image", null)).toBe("📷 Foto");
    expect(messagePreview("image", "mi piel")).toBe("📷 Foto: mi piel");
    expect(messagePreview("reaction", "👍")).toBe("Reaccionó 👍");
    expect(messagePreview("text", "x".repeat(200)).length).toBe(120);
  });
  it("extensiones", () => {
    expect(extensionForMime("audio/ogg; codecs=opus")).toBe("ogg");
    expect(extensionForMime("application/pdf", "Cotización.PDF")).toBe("pdf");
    expect(extensionForMime("application/x-raro")).toBe("bin");
  });
  it("variables", () => {
    const components = [
      { type: "HEADER", text: "x" },
      { type: "BODY", text: "Hola {{1}}, tu cita es el {{2}}" },
    ];
    const text = templateBodyText(components);
    expect(templateParamCount(text)).toBe(2);
    expect(renderTemplate(text, ["Ana", "lunes"])).toBe("Hola Ana, tu cita es el lunes");
    expect(renderTemplate(text, ["Ana"])).toBe("Hola Ana, tu cita es el {{2}}");
    expect(templateBodyText(null)).toBe("");
  });
});
