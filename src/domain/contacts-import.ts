import { normalizePhone } from "@/lib/phone";

/**
 * Preparación pura de una importación CSV de contactos: mapeo de columnas,
 * normalización E.164, validación y deduplicación dentro del archivo.
 * El servidor vuelve a normalizar (nunca confía en el navegador).
 */

/** Máximo de filas por importación (el archivo se procesa en una sola petición). */
export const MAX_IMPORT_ROWS = 5000;

export const IMPORT_FIELDS = ["phone", "name", "email", "city", "state", "notes", "tags"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export type ColumnMapping = Partial<Record<ImportField, string>>;

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  phone: "Teléfono *",
  name: "Nombre",
  email: "Email",
  city: "Ciudad",
  state: "Estado",
  notes: "Notas",
  tags: "Etiquetas (separadas por coma)",
};

const HINTS: Record<ImportField, RegExp> = {
  phone: /^(tel(e|é)fono|telefono|phone|celular|cel|m(o|ó)vil|whats ?app|n(u|ú)mero)/i,
  name: /^(nombre|name|cliente|contacto|full ?name)/i,
  email: /^(e-?mail|correo)/i,
  city: /^(ciudad|city|municipio)/i,
  state: /^(estado|state|provincia)/i,
  notes: /^(notas?|notes?|comentarios?)/i,
  tags: /^(etiquetas?|tags?)/i,
};

/** Adivina qué columna del CSV corresponde a cada campo. */
export function guessMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  for (const field of IMPORT_FIELDS) {
    const match = headers.find(
      (h) => HINTS[field].test(h.trim()) && !Object.values(mapping).includes(h),
    );
    if (match) mapping[field] = match;
  }
  return mapping;
}

export type ImportContact = {
  phoneE164: string;
  name: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  notes: string | null;
  tags: string[];
};

export type ImportInvalid = { row: number; value: string; reason: string };

export type PreparedImport = {
  contacts: ImportContact[];
  invalid: ImportInvalid[];
  /** Filas repetidas (mismo teléfono) que se fusionaron. */
  duplicatesInFile: number;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const clean = (v: unknown, max = 200): string | null => {
  if (v == null) return null;
  const s = String(v).replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
};

export function prepareContactImport(
  rows: Record<string, unknown>[],
  mapping: ColumnMapping,
  defaultCountry: "MX" | "US" = "MX",
): PreparedImport {
  const byPhone = new Map<string, ImportContact>();
  const invalid: ImportInvalid[] = [];
  let duplicatesInFile = 0;

  rows.forEach((row, i) => {
    const rowNumber = i + 2; // +1 por el encabezado, +1 por base 1
    const get = (field: ImportField, max?: number) =>
      mapping[field] ? clean(row[mapping[field]!], max) : null;
    const rawPhone = get("phone", 40);
    if (!rawPhone) {
      invalid.push({ row: rowNumber, value: "", reason: "Sin teléfono" });
      return;
    }
    const phoneE164 = normalizePhone(rawPhone, defaultCountry);
    if (!phoneE164) {
      invalid.push({ row: rowNumber, value: rawPhone, reason: "Teléfono inválido" });
      return;
    }
    let email = get("email", 200)?.toLowerCase() ?? null;
    if (email && !EMAIL.test(email)) email = null;
    const tags = (get("tags", 500) ?? "")
      .split(/[,;|]/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 10)
      .map((t) => t.slice(0, 50));

    const next: ImportContact = {
      phoneE164,
      name: get("name"),
      email,
      city: get("city", 100),
      state: get("state", 100),
      notes: get("notes", 2000),
      tags,
    };

    const prev = byPhone.get(phoneE164);
    if (prev) {
      duplicatesInFile += 1;
      // Fusiona: lo que trae la fila nueva gana, sin borrar lo que ya había.
      byPhone.set(phoneE164, {
        phoneE164,
        name: next.name ?? prev.name,
        email: next.email ?? prev.email,
        city: next.city ?? prev.city,
        state: next.state ?? prev.state,
        notes: next.notes ?? prev.notes,
        tags: [...new Set([...prev.tags, ...next.tags])],
      });
    } else {
      byPhone.set(phoneE164, next);
    }
  });

  return { contacts: [...byPhone.values()], invalid, duplicatesInFile };
}

/** Escapa un valor para CSV (RFC 4180) y neutraliza fórmulas (=, +, -, @) al abrir en Excel. */
export function csvCell(value: unknown): string {
  if (value == null) return "";
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^\+\d/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
}
