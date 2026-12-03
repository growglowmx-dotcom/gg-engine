import { describe, expect, it } from "vitest";

import { csvCell, guessMapping, prepareContactImport, toCsv } from "@/domain/contacts-import";

describe("guessMapping", () => {
  it("reconoce encabezados comunes en español e inglés", () => {
    expect(guessMapping(["Nombre", "Teléfono", "Correo", "Ciudad", "Etiquetas", "Otro"])).toEqual({
      name: "Nombre",
      phone: "Teléfono",
      email: "Correo",
      city: "Ciudad",
      tags: "Etiquetas",
    });
    expect(guessMapping(["Full name", "WhatsApp", "E-mail"])).toMatchObject({
      name: "Full name",
      phone: "WhatsApp",
      email: "E-mail",
    });
  });
});

describe("prepareContactImport", () => {
  const mapping = { phone: "tel", name: "nombre", email: "email", tags: "tags" };

  it("normaliza a E.164 y deduplica el mismo número en distintos formatos", () => {
    const r = prepareContactImport(
      [
        { tel: "664 111 2233", nombre: "Karla", email: "KARLA@example.com", tags: "VIP" },
        { tel: "+52 1 664 111 2233", nombre: "", email: "", tags: "Promo, VIP" },
        { tel: "5216641112233", nombre: "Karla Ruiz", email: "", tags: "" },
      ],
      mapping,
    );
    expect(r.contacts).toHaveLength(1);
    expect(r.duplicatesInFile).toBe(2);
    expect(r.contacts[0]).toEqual({
      phoneE164: "+526641112233",
      name: "Karla Ruiz",
      email: "karla@example.com",
      city: null,
      state: null,
      notes: null,
      tags: ["VIP", "Promo"],
    });
  });

  it("reporta filas sin teléfono o con teléfono inválido (número de fila del CSV)", () => {
    const r = prepareContactImport([{ tel: "" }, { tel: "12" }, { tel: "6865551234" }], mapping);
    expect(r.invalid).toEqual([
      { row: 2, value: "", reason: "Sin teléfono" },
      { row: 3, value: "12", reason: "Teléfono inválido" },
    ]);
    expect(r.contacts.map((c) => c.phoneE164)).toEqual(["+526865551234"]);
  });

  it("descarta emails inválidos sin descartar el contacto", () => {
    const r = prepareContactImport([{ tel: "6641112233", email: "no-es-email" }], mapping);
    expect(r.contacts[0]?.email).toBeNull();
  });
});

describe("CSV", () => {
  it("escapa comillas, comas y saltos de línea", () => {
    expect(csvCell('Ana "la jefa", TJ')).toBe('"Ana ""la jefa"", TJ"');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell(null)).toBe("");
  });
  it("neutraliza fórmulas pero no teléfonos E.164", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("+526641112233")).toBe("+526641112233");
  });
  it("arma filas con CRLF", () => {
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe("a,b\r\n1,x");
  });
});
