import { describe, expect, it } from "vitest";

import { formatPhone, normalizePhone, toWaId } from "@/lib/phone";

describe("normalizePhone", () => {
  it.each([
    ["5216641234567", "+526641234567"], // wa_id de WhatsApp con el "1" de México
    ["+52 1 664 123 4567", "+526641234567"],
    ["526641234567", "+526641234567"],
    ["+52 (664) 123-4567", "+526641234567"],
    ["664 123 4567", "+526641234567"], // número local, país por defecto MX
    ["0052 664 123 4567", "+526641234567"],
    ["+1 (619) 555-0123", "+16195550123"], // San Diego
    ["16195550123", "+16195550123"],
  ])("%s → %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it("respeta el país por defecto para números locales", () => {
    expect(normalizePhone("(619) 555-0123", "US")).toBe("+16195550123");
  });

  it.each(["", "   ", null, undefined, "abc", "123"])("rechaza %j", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });

  it("deduplica las variantes del mismo contacto", () => {
    const variants = ["5216641234567", "526641234567", "+52 664 123 4567", "6641234567"];
    expect(new Set(variants.map((v) => normalizePhone(v))).size).toBe(1);
  });
});

describe("toWaId / formatPhone", () => {
  it("quita el + para la Cloud API", () => {
    expect(toWaId("+526641234567")).toBe("526641234567");
  });
  it("formatea para la UI", () => {
    expect(formatPhone("+526641234567")).toBe("+52 664 123 4567");
    expect(formatPhone(null)).toBe("");
  });
});
