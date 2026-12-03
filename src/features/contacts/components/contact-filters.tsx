"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { SOURCE_LABELS } from "@/features/inbox/url";
import { cn } from "@/lib/utils";

import { contactsHref, OPT_IN_LABELS, type ContactParams } from "../url";

export function ContactFilters({
  params,
  tags,
  owners,
}: {
  params: ContactParams;
  tags: { id: string; name: string }[];
  owners: { id: string; name: string | null; email: string | null }[];
}) {
  const router = useRouter();
  const [q, setQ] = useState(params.q ?? "");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if ((params.q ?? "") === q) return;
    const t = setTimeout(
      () => startTransition(() => router.replace(contactsHref(params, { q: q || null, page: 1 }))),
      300,
    );
    return () => clearTimeout(t);
  }, [q, params, router]);

  const go = (overrides: ContactParams) =>
    startTransition(() => router.replace(contactsHref(params, { ...overrides, page: 1 })));

  return (
    <div className={cn("grid gap-2 sm:grid-cols-2 lg:grid-cols-6", pending && "opacity-80")}>
      <div className="relative sm:col-span-2">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar nombre, teléfono o email"
          className="pl-8"
          aria-label="Buscar contactos"
          data-testid="contacts-search"
        />
      </div>
      <NativeSelect
        aria-label="Etiqueta"
        value={params.tag ?? ""}
        onChange={(e) => go({ tag: e.target.value || null })}
      >
        <option value="">Todas las etiquetas</option>
        {tags.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label="Fuente"
        value={params.source ?? ""}
        onChange={(e) => go({ source: e.target.value || null })}
      >
        <option value="">Todas las fuentes</option>
        {Object.entries(SOURCE_LABELS).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect
        aria-label="Responsable"
        value={params.owner ?? ""}
        onChange={(e) => go({ owner: e.target.value || null })}
      >
        <option value="">Cualquier responsable</option>
        <option value="none">Sin responsable</option>
        {owners.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name ?? o.email}
          </option>
        ))}
      </NativeSelect>
      <div className="grid grid-cols-2 gap-2">
        <NativeSelect
          aria-label="Opt-in"
          value={params.optIn ?? ""}
          onChange={(e) => go({ optIn: e.target.value || null })}
        >
          <option value="">Opt-in</option>
          {Object.entries(OPT_IN_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          aria-label="Orden"
          value={params.sort ?? "recent"}
          onChange={(e) => go({ sort: e.target.value })}
        >
          <option value="recent">Recientes</option>
          <option value="last_message">Último mensaje</option>
          <option value="name">Nombre</option>
        </NativeSelect>
      </div>
    </div>
  );
}
