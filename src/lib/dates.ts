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
