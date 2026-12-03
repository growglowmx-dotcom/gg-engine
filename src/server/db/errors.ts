/** Extrae un mensaje legible de errores de Postgres (incluye los RAISE EXCEPTION en español). */
export function dbErrorMessage(error: unknown, fallback = "No se pudo guardar el cambio"): string {
  const pg = findPgError(error);
  if (!pg) return fallback;
  // 42501: RLS / permisos insuficientes
  if (pg.code === "42501") {
    return pg.message?.startsWith("new row violates") || pg.message?.includes("permission denied")
      ? "No tienes permiso para hacer esto"
      : (pg.message ?? fallback);
  }
  // 23514 / P0001: reglas de negocio lanzadas por triggers (mensajes ya en español)
  if (pg.code === "23514" || pg.code === "P0001") return pg.message ?? fallback;
  if (pg.code === "23505") return "Ya existe un registro con esos datos";
  return fallback;
}

type PgLike = { code?: string; message?: string };

function findPgError(error: unknown, depth = 0): PgLike | null {
  if (!error || typeof error !== "object" || depth > 4) return null;
  const e = error as PgLike & { cause?: unknown };
  if (typeof e.code === "string" && /^[0-9A-Z]{5}$/.test(e.code)) return e;
  return findPgError(e.cause, depth + 1);
}
