"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { setContactTags, updateContact } from "../actions";
import type { ContactDetail } from "../queries";

export function ContactForm({ detail, readOnly }: { detail: ContactDetail; readOnly: boolean }) {
  const c = detail.contact;
  const [pending, startTransition] = useTransition();
  const [custom, setCustom] = useState<Record<string, string | number | boolean | null>>(
    Object.fromEntries(
      detail.fields.map((f) => [
        f.key,
        (c.customFields[f.key] as string | number | boolean | null) ?? null,
      ]),
    ),
  );

  const onSubmit = (form: FormData) =>
    startTransition(async () => {
      const res = await updateContact({
        contactId: c.id,
        name: String(form.get("name") ?? ""),
        email: String(form.get("email") ?? ""),
        city: String(form.get("city") ?? ""),
        state: String(form.get("state") ?? ""),
        notes: String(form.get("notes") ?? ""),
        customFields: custom,
      });
      if (res.ok) toast.success("Contacto guardado");
      else toast.error(res.error);
    });

  return (
    <form action={onSubmit} className="grid gap-4 sm:grid-cols-2" data-testid="contact-form">
      <div className="space-y-1.5">
        <Label htmlFor="name">Nombre</Label>
        <Input
          id="name"
          name="name"
          defaultValue={c.name ?? ""}
          placeholder={c.profileName ?? ""}
          disabled={readOnly}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          defaultValue={c.email ?? ""}
          disabled={readOnly}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="city">Ciudad</Label>
        <Input id="city" name="city" defaultValue={c.city ?? ""} disabled={readOnly} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="state">Estado</Label>
        <Input id="state" name="state" defaultValue={c.state ?? ""} disabled={readOnly} />
      </div>
      {detail.fields.map((f) => {
        const id = `cf-${f.key}`;
        const value = custom[f.key];
        const set = (v: string | number | boolean | null) =>
          setCustom((prev) => ({ ...prev, [f.key]: v }));
        return (
          <div key={f.key} className="space-y-1.5">
            <Label htmlFor={id}>
              {f.label}
              {f.isRequired && " *"}
            </Label>
            {f.type === "select" ? (
              <NativeSelect
                id={id}
                value={String(value ?? "")}
                onChange={(e) => set(e.target.value || null)}
                disabled={readOnly}
              >
                <option value="">—</option>
                {(f.options ?? []).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </NativeSelect>
            ) : f.type === "boolean" ? (
              <NativeSelect
                id={id}
                value={value == null ? "" : value ? "1" : "0"}
                onChange={(e) => set(e.target.value === "" ? null : e.target.value === "1")}
                disabled={readOnly}
              >
                <option value="">—</option>
                <option value="1">Sí</option>
                <option value="0">No</option>
              </NativeSelect>
            ) : (
              <Input
                id={id}
                type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                value={value == null ? "" : String(value)}
                onChange={(e) =>
                  set(
                    e.target.value === ""
                      ? null
                      : f.type === "number"
                        ? Number(e.target.value)
                        : e.target.value,
                  )
                }
                disabled={readOnly}
              />
            )}
          </div>
        );
      })}
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="notes">Notas</Label>
        <Textarea
          id="notes"
          name="notes"
          defaultValue={c.notes ?? ""}
          rows={3}
          disabled={readOnly}
        />
      </div>
      {!readOnly && (
        <div className="sm:col-span-2">
          <Button type="submit" disabled={pending} data-testid="contact-save">
            Guardar cambios
          </Button>
        </div>
      )}
    </form>
  );
}

export function ContactTags({ detail, readOnly }: { detail: ContactDetail; readOnly: boolean }) {
  const [tagIds, setTagIds] = useState(detail.tagIds);
  const [pending, startTransition] = useTransition();
  const toggle = (id: string) => {
    const next = tagIds.includes(id) ? tagIds.filter((t) => t !== id) : [...tagIds, id];
    setTagIds(next);
    startTransition(async () => {
      const res = await setContactTags({ contactId: detail.contact.id, tagIds: next });
      if (!res.ok) {
        setTagIds(detail.tagIds);
        toast.error(res.error);
      }
    });
  };
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="contact-tags">
      {detail.allTags.map((t) => {
        const active = tagIds.includes(t.id);
        return (
          <button
            key={t.id}
            type="button"
            disabled={readOnly || pending}
            aria-pressed={active}
            onClick={() => toggle(t.id)}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-xs transition-colors disabled:opacity-60",
              active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
            )}
          >
            {t.name}
          </button>
        );
      })}
    </div>
  );
}
