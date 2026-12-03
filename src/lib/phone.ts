import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

/**
 * Normaliza un teléfono a E.164 (clave de deduplicación de contactos).
 *
 * México: WhatsApp entrega los móviles como `521XXXXXXXXXX` (con el "1" histórico),
 * pero el E.164 vigente es `+52XXXXXXXXXX`. Quitamos ese "1" para que el mismo
 * contacto no se duplique según venga de WhatsApp, de un CSV o de captura manual.
 */
export function normalizePhone(
  input: string | null | undefined,
  defaultCountry: CountryCode = "MX",
): string | null {
  if (!input) return null;
  let raw = input.trim().replace(/[^\d+]/g, "");
  if (!raw) return null;
  if (raw.startsWith("00")) raw = `+${raw.slice(2)}`;

  // wa_id de WhatsApp: dígitos sin "+" que ya incluyen el código de país.
  const looksInternational = raw.startsWith("+") || (raw.length > 10 && !raw.startsWith("0"));
  if (!raw.startsWith("+") && looksInternational) raw = `+${raw}`;

  // +52 1 XXXXXXXXXX → +52 XXXXXXXXXX
  if (/^\+521\d{10}$/.test(raw)) raw = `+52${raw.slice(4)}`;

  const parsed = parsePhoneNumberFromString(raw, defaultCountry);
  if (!parsed || !parsed.isPossible()) return null;
  return parsed.number;
}

/** Convierte un E.164 al wa_id que espera la Cloud API (sin "+"). */
export function toWaId(e164: string): string {
  return e164.replace(/^\+/, "");
}

/** Formato legible para la UI: +52 664 123 4567. */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const parsed = parsePhoneNumberFromString(e164);
  return parsed ? parsed.formatInternational() : e164;
}
