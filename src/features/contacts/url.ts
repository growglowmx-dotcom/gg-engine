export type ContactParams = {
  q?: string | null;
  tag?: string | null;
  source?: string | null;
  owner?: string | null;
  optIn?: string | null;
  sort?: string | null;
  page?: number;
};

export function contactsQuery(base: ContactParams, overrides: ContactParams = {}): string {
  const merged = { ...base, ...overrides };
  const sp = new URLSearchParams();
  for (const key of ["q", "tag", "source", "owner", "optIn"] as const) {
    if (merged[key]) sp.set(key, merged[key]!);
  }
  if (merged.sort && merged.sort !== "recent") sp.set("sort", merged.sort);
  if (merged.page && merged.page > 1) sp.set("page", String(merged.page));
  return sp.toString();
}

export const contactsHref = (base: ContactParams, overrides: ContactParams = {}) => {
  const qs = contactsQuery(base, overrides);
  return qs ? `/contacts?${qs}` : "/contacts";
};

export const OPT_IN_LABELS: Record<string, string> = {
  opted_in: "Acepta mensajes",
  opted_out: "Pidió la baja",
  unknown: "Sin confirmar",
};
