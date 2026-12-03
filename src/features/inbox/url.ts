/** Estado del inbox en la URL: ?c=<conversación>&f=<filtro>&stage=&source=&q=&n= */
export type InboxParams = {
  c?: string | null;
  f?: string;
  stage?: string | null;
  source?: string | null;
  q?: string | null;
  n?: number;
};

export function inboxHref(base: InboxParams, overrides: InboxParams = {}): string {
  const merged = { ...base, ...overrides };
  const sp = new URLSearchParams();
  if (merged.c) sp.set("c", merged.c);
  if (merged.f && merged.f !== "all") sp.set("f", merged.f);
  if (merged.stage) sp.set("stage", merged.stage);
  if (merged.source) sp.set("source", merged.source);
  if (merged.q) sp.set("q", merged.q);
  if (merged.n && merged.n !== 40) sp.set("n", String(merged.n));
  const qs = sp.toString();
  return qs ? `/inbox?${qs}` : "/inbox";
}

export const FILTER_LABELS: Record<string, string> = {
  all: "Todas",
  unread: "No leídas",
  mine: "Mías",
  unassigned: "Sin asignar",
  ai: "IA",
  closed: "Cerradas",
};

export const SOURCE_LABELS: Record<string, string> = {
  meta: "Meta",
  google: "Google",
  tiktok: "TikTok",
  organic: "Orgánico",
  other: "Otra",
};

export const TEMPERATURE: Record<string, { label: string; className: string }> = {
  hot: { label: "Caliente", className: "bg-red-500/15 text-red-700 dark:text-red-300" },
  warm: { label: "Tibio", className: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  cold: { label: "Frío", className: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
};
