/** Formatea un monto en la moneda y locale de la organización. */
export function formatMoney(
  amount: number | null | undefined,
  currency = "MXN",
  locale = "es-MX",
  options: { compact?: boolean; decimals?: number } = {},
): string {
  const value = amount ?? 0;
  const decimals = options.decimals ?? (options.compact ? 1 : Number.isInteger(value) ? 0 : 2);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    notation: options.compact ? "compact" : "standard",
    minimumFractionDigits: options.compact ? 0 : decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

/** Redondeo a centavos sin errores de punto flotante típicos (0.1 + 0.2). */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** División segura para métricas (CPL, ROAS…): null cuando el denominador es 0. */
export function safeRatio(numerator: number, denominator: number): number | null {
  if (!denominator) return null;
  return numerator / denominator;
}
