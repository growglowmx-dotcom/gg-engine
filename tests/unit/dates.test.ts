import { describe, expect, it } from "vitest";

import { dayRangeUtc, formatInTz, localDateKey } from "@/lib/dates";

const TJ = "America/Tijuana";

describe("fechas en la zona horaria de la organización", () => {
  // 3 dic 2026 06:30 UTC = 2 dic 2026 22:30 en Tijuana (UTC-8 en invierno)
  const instant = new Date("2026-12-03T06:30:00Z");

  it("formatea en la TZ del negocio, no en la del servidor", () => {
    expect(formatInTz(instant, TJ, "yyyy-MM-dd HH:mm")).toBe("2026-12-02 22:30");
    expect(formatInTz(instant, "America/Mexico_City", "yyyy-MM-dd HH:mm")).toBe("2026-12-03 00:30");
  });

  it("usa español", () => {
    expect(formatInTz(instant, TJ, "EEEE d 'de' MMMM")).toBe("miércoles 2 de diciembre");
  });

  it("calcula el día calendario local", () => {
    expect(localDateKey(instant, TJ)).toBe("2026-12-02");
  });

  it("devuelve el rango UTC de un día local (horario de invierno)", () => {
    const { start, end } = dayRangeUtc("2026-12-02", TJ);
    expect(start.toISOString()).toBe("2026-12-02T08:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-03T07:59:59.999Z");
  });

  it("respeta el horario de verano", () => {
    const { start } = dayRangeUtc("2026-07-15", TJ);
    expect(start.toISOString()).toBe("2026-07-15T07:00:00.000Z");
  });

  it("acepta null", () => {
    expect(formatInTz(null, TJ)).toBe("");
  });
});
