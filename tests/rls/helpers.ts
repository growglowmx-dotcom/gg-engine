import postgres from "postgres";

/**
 * Helpers para probar RLS contra la BD local con seeds (`pnpm db:reset`).
 * Cada prueba corre en una transacción que SIEMPRE se revierte: no ensucia los datos.
 */
// Varias conexiones: las transacciones de prueba retienen una mientras se consulta el total con otra.
export const sql = postgres(process.env.DATABASE_URL!, { max: 4, onnotice: () => {} });

export type Tx = postgres.TransactionSql;

class Rollback extends Error {}

export const USERS = {
  admin: "admin@growglow.test",
  manager: "carlos@growglow.test",
  ana: "ana@growglow.test",
  jorge: "jorge@growglow.test",
  marketing: "paola@growglow.test",
  otherOrgAdmin: "admin@otra-empresa.test",
} as const;

export const ORG_SLUG = "growglow-mx";

const idCache = new Map<string, string>();

export async function userId(email: string): Promise<string> {
  const cached = idCache.get(email);
  if (cached) return cached;
  const [row] = await sql<{ id: string }[]>`select id from auth.users where email = ${email}`;
  if (!row) throw new Error(`Usuario ${email} no existe: corre pnpm db:seed`);
  idCache.set(email, row.id);
  return row.id;
}

export async function orgId(slug = ORG_SLUG): Promise<string> {
  const [row] = await sql<{ id: string }[]>`select id from organizations where slug = ${slug}`;
  return row!.id;
}

export async function membershipId(email: string, slug = ORG_SLUG): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    select m.id from memberships m
    join organizations o on o.id = m.organization_id
    where o.slug = ${slug} and m.user_id = ${await userId(email)}`;
  return row!.id;
}

/**
 * Ejecuta `fn` como el usuario indicado (rol authenticated + JWT claims), igual
 * que `asUser` en la app. `prepare` corre antes como superusuario dentro de la
 * misma transacción (para cambiar settings sin persistirlos).
 */
export async function asUser<T>(
  email: string | null,
  fn: (tx: Tx) => Promise<T>,
  prepare?: (tx: Tx) => Promise<unknown>,
): Promise<T> {
  const id = email ? await userId(email) : null;
  let result: T | undefined;
  try {
    await sql.begin(async (tx) => {
      if (prepare) await prepare(tx);
      if (id) {
        const claims = JSON.stringify({ sub: id, role: "authenticated", email });
        await tx`select set_config('request.jwt.claims', ${claims}, true),
                        set_config('request.jwt.claim.sub', ${id}, true)`;
        await tx`set local role authenticated`;
      } else {
        await tx`set local role anon`;
      }
      result = await fn(tx);
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  return result as T;
}

export async function count(tx: Tx, table: string, where = "true"): Promise<number> {
  const [row] = await tx.unsafe<{ n: number }[]>(
    `select count(*)::int as n from ${table} where ${where}`,
  );
  return row!.n;
}

/** Cuenta como superusuario (sin RLS) para comparar. */
export async function countAll(table: string, where = "true"): Promise<number> {
  const [row] = await sql.unsafe<{ n: number }[]>(
    `select count(*)::int as n from ${table} where ${where}`,
  );
  return row!.n;
}
