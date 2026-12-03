"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { renderTemplate, templateBodyText, templateParamCount } from "@/domain/whatsapp";
import { cn } from "@/lib/utils";

import { sendTemplateMessage } from "../actions";
import type { ConversationDetail, InboxCatalogs } from "../queries";

const CATEGORY: Record<string, string> = {
  marketing: "Marketing",
  utility: "Servicio",
  authentication: "Autenticación",
};

export function TemplateDialog({
  open,
  onOpenChange,
  detail,
  templates,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  detail: ConversationDetail;
  templates: InboxCatalogs["templates"];
  onSent: (body: string, name: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [params, setParams] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  const selected = templates.find((t) => t.id === selectedId) ?? null;
  const text = selected ? templateBodyText(selected.components) : "";
  const count = templateParamCount(text);
  const optedOut = detail.contact.optInStatus === "opted_out";

  const choose = (id: string) => {
    const tpl = templates.find((t) => t.id === id)!;
    const n = templateParamCount(templateBodyText(tpl.components));
    const firstName = (detail.contact.name ?? detail.contact.profileName ?? "").split(" ")[0] ?? "";
    setSelectedId(id);
    setParams(Array.from({ length: n }, (_, i) => (i === 0 ? firstName : "")));
  };

  const send = () => {
    if (!selected) return;
    startTransition(async () => {
      const values = params.slice(0, count);
      const res = await sendTemplateMessage({
        conversationId: detail.id,
        templateId: selected.id,
        params: values,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      onSent(renderTemplate(text, values), selected.name);
      onOpenChange(false);
      setSelectedId(null);
      toast.success("Plantilla enviada");
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="template-dialog">
        <DialogHeader>
          <DialogTitle>Enviar plantilla</DialogTitle>
          <DialogDescription>
            Las plantillas aprobadas por Meta se pueden enviar aunque hayan pasado más de 24 h.
          </DialogDescription>
        </DialogHeader>

        {templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No hay plantillas para este número. Sincronízalas en Configuración → WhatsApp.
          </p>
        ) : (
          <ul className="max-h-56 space-y-1.5 overflow-y-auto">
            {templates.map((t) => {
              const disabled = t.status !== "approved" || (t.category === "marketing" && optedOut);
              return (
                <li key={t.id}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => choose(t.id)}
                    data-testid="template-option"
                    className={cn(
                      "w-full rounded-md border p-2.5 text-left text-sm transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50",
                      t.id === selectedId && "border-primary bg-accent",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="font-medium">{t.name}</span>
                      <Badge variant="secondary">{CATEGORY[t.category] ?? t.category}</Badge>
                      {t.status !== "approved" && <Badge variant="outline">{t.status}</Badge>}
                    </span>
                    <span className="mt-1 line-clamp-2 block text-xs text-muted-foreground">
                      {templateBodyText(t.components)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {optedOut && (
          <p className="text-xs text-muted-foreground">
            El contacto pidió la baja: las plantillas de marketing están deshabilitadas.
          </p>
        )}

        {selected && (
          <div className="space-y-3">
            {Array.from({ length: count }, (_, i) => (
              <div key={i} className="space-y-1">
                <Label htmlFor={`tpl-param-${i}`}>Variable {`{{${i + 1}}}`}</Label>
                <Input
                  id={`tpl-param-${i}`}
                  value={params[i] ?? ""}
                  onChange={(e) =>
                    setParams((p) => p.map((v, j) => (j === i ? e.target.value : v)))
                  }
                  data-testid={`template-param-${i}`}
                />
              </div>
            ))}
            <div className="rounded-md bg-emerald-100 p-3 text-sm whitespace-pre-wrap text-emerald-950 dark:bg-emerald-600/25 dark:text-emerald-50">
              {renderTemplate(text, params)}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            onClick={send}
            disabled={!selected || pending || params.slice(0, count).some((p) => !p.trim())}
            data-testid="template-send"
          >
            Enviar plantilla
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
