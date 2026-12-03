import { describe, expect, it } from "vitest";

import { formatMoney, roundMoney, safeRatio } from "@/lib/money";

// Intl usa espacios no separables en algunos formatos: normalizamos para comparar.
const norm = (s: string) => s.replace(/\s/g, " ");

describe("formatMoney", () => {
  it("formatea MXN en es-MX", () => {
    expect(norm(formatMoney(1800, "MXN", "es-MX"))).toBe("$1,800");
    expect(norm(formatMoney(1234.5, "MXN", "es-MX"))).toBe("$1,234.50");
  });
  it("formatea USD", () => {
    expect(norm(formatMoney(99.9, "USD", "en-US"))).toBe("$99.90");
    expect(norm(formatMoney(1000, "USD", "es-MX"))).toBe("USD 1,000");
  });
  it("notación compacta para KPIs", () => {
    expect(norm(formatMoney(322_700, "MXN", "es-MX", { compact: true }))).toBe("$322.7 k");
  });
  it("trata null como 0", () => {
    expect(norm(formatMoney(null))).toBe("$0");
  });
});

describe("roundMoney / safeRatio", () => {
  it("redondea a centavos", () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(1.005)).toBe(1.01);
  });
  it("no divide entre cero", () => {
    expect(safeRatio(100, 0)).toBeNull();
    expect(safeRatio(300, 4)).toBe(75);
  });
});
