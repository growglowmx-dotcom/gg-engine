import { TZDate } from "@date-fns/tz";
import { endOfDay, format, formatDistanceToNowStrict, startOfDay } from "date-fns";
import { es } from "date-fns/locale";

/**
 * Todas las fechas se guardan en UTC (timestamptz) y se muestran en la zona horaria
 * de la organización (por defecto America/Tijuana).
 */

export function inTz(date: Date | string | number, timeZone: string): TZDate {
  return new TZDate(new Date(date).getTime(), timeZone);
}

/** Formatea en la TZ de la organización. Patrones de date-fns: "d MMM yyyy, HH:mm". */
export function formatInTz(
  date: Date | string | number | null | undefined,
  timeZone: string,
  pattern = "d MMM yyyy, HH:mm",
): string {
  if (date == null) return "";
  return format(inTz(date, timeZone), pattern, { locale: es });
}

/** "hace 5 min" */
export function timeAgo(date: Date | string | number | null | undefined): string {
  if (date == null) return "";
  return formatDistanceToNowStrict(new Date(date), { locale: es, addSuffix: true });
}

/** Fecha calendario (YYYY-MM-DD) de un instante en la TZ de la organización. */
export function localDateKey(date: Date | string | number, timeZone: string): string {
  return format(inTz(date, timeZone), "yyyy-MM-dd");
}

/** Rango [inicio, fin] en UTC que cubre un día calendario completo en la TZ de la organización. */
export function dayRangeUtc(dateKey: string, timeZone: string): { start: Date; end: Date } {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  const local = new TZDate(y, m - 1, d, timeZone);
  return { start: new Date(startOfDay(local).getTime()), end: new Date(endOfDay(local).getTime()) };
}

/** Hora corta estilo WhatsApp: "14:05" hoy, "ayer", "lun" esta semana, "3/11/26" antes. */
export function shortTime(
  date: Date | string | number | null | undefined,
  timeZone: string,
  now: Date = new Date(),
): string {
  if (date == null) return "";
  const key = localDateKey(date, timeZone);
  const today = localDateKey(now, timeZone);
  if (key === today) return formatInTz(date, timeZone, "HH:mm");
  const yesterday = localDateKey(now.getTime() - 86_400_000, timeZone);
  if (key === yesterday) return "ayer";
  if (now.getTime() - new Date(date).getTime() < 6 * 86_400_000) {
    return formatInTz(date, timeZone, "EEE");
  }
  return formatInTz(date, timeZone, "d/M/yy");
}

/** Separador de día en el chat: "Hoy", "Ayer" o "lunes 3 de noviembre". */
export function dayLabel(date: Date | string | number, timeZone: string, now: Date = new Date()) {
  const key = localDateKey(date, timeZone);
  if (key === localDateKey(now, timeZone)) return "Hoy";
  if (key === localDateKey(now.getTime() - 86_400_000, timeZone)) return "Ayer";
  return formatInTz(date, timeZone, "EEEE d 'de' MMMM yyyy");
}
