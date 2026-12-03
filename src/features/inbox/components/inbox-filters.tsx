"use client";

import { Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

import { FILTER_LABELS, inboxHref, SOURCE_LABELS, type InboxParams } from "../url";

export function InboxFilters({
  params,
  stages,
}: {
  params: InboxParams;
  stages: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [q, setQ] = useState(params.q ?? "");
  const [showMore, setShowMore] = useState(Boolean(params.stage || params.source));
  const [pending, startTransition] = useTransition();

  // Búsqueda con debounce: actualiza la URL (y el Server Component) al dejar de escribir.
  useEffect(() => {
    if ((params.q ?? "") === q) return;
    const t = setTimeout(() => {
      startTransition(() =>
        router.replace(inboxHref(params, { q: q || null, n: 40 }), { scroll: false }),
      );
    }, 300);
    return () => clearTimeout(t);
  }, [q, params, router]);

  const go = (overrides: InboxParams) =>
    startTransition(() =>
      router.replace(inboxHref(params, { ...overrides, n: 40 }), { scroll: false }),
    );

  return (
    <div className={cn("space-y-2 border-b p-3", pending && "opacity-80")}>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar nombre o teléfono"
            className="pl-8"
            aria-label="Buscar conversaciones"
            data-testid="inbox-search"
          />
        </div>
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-md border hover:bg-accent",
            showMore && "bg-accent",
          )}
          aria-label="Más filtros"
          aria-expanded={showMore}
        >
          <SlidersHorizontal className="size-4" />
        </button>
      </div>
      <div
        className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5"
        role="tablist"
        aria-label="Filtros"
      >
        {Object.entries(FILTER_LABELS).map(([key, label]) => {
          const active = (params.f ?? "all") === key;
          return (
            <Link
              key={key}
              role="tab"
              aria-selected={active}
              href={inboxHref(params, { f: key, n: 40 })}
              scroll={false}
              data-testid={`filter-${key}`}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-xs transition-colors",
                active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
              )}
            >
              {label}
            </Link>
          );
        })}
      </div>
      {showMore && (
        <div className="grid grid-cols-2 gap-2">
          <NativeSelect
            aria-label="Etapa"
            value={params.stage ?? ""}
            onChange={(e) => go({ stage: e.target.value || null })}
          >
            <option value="">Todas las etapas</option>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label="Fuente"
            value={params.source ?? ""}
            onChange={(e) => go({ source: e.target.value || null })}
          >
            <option value="">Todas las fuentes</option>
            {Object.entries(SOURCE_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
    </div>
  );
}
