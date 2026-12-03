"use client";

import { RefreshCw, Send } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";

import {
  reprocessPendingWebhooks,
  simulateInbound,
  syncTemplates,
  updateWhatsAppAccount,
} from "../whatsapp-actions";

type Account = {
  id: string;
  name: string;
  displayPhone: string;
  phoneNumberId: string;
  wabaId: string;
};

export function AccountForm({ account }: { account: Account }) {
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      action={(fd) =>
        startTransition(async () => {
          const res = await updateWhatsAppAccount({
            id: account.id,
            name: String(fd.get("name")),
            displayPhone: String(fd.get("displayPhone")),
            phoneNumberId: String(fd.get("phoneNumberId")),
            wabaId: String(fd.get("wabaId")),
          });
          if (res.ok) toast.success("Número guardado");
          else toast.error(res.error);
        })
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="wa-name">Nombre interno</Label>
        <Input id="wa-name" name="name" defaultValue={account.name} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="wa-display">Teléfono visible</Label>
        <Input id="wa-display" name="displayPhone" defaultValue={account.displayPhone} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="wa-pnid">Phone number ID</Label>
        <Input
          id="wa-pnid"
          name="phoneNumberId"
          defaultValue={account.phoneNumberId}
          className="font-mono"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="wa-waba">WhatsApp Business Account ID</Label>
        <Input id="wa-waba" name="wabaId" defaultValue={account.wabaId} className="font-mono" />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending}>
          Guardar
        </Button>
      </div>
    </form>
  );
}

export function SyncTemplatesButton({ accountId }: { accountId: string }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await syncTemplates(accountId);
          if (res.ok) toast.success(`${res.data.count} plantillas sincronizadas`);
          else toast.error(res.error);
        })
      }
    >
      <RefreshCw className={pending ? "animate-spin" : undefined} /> Sincronizar plantillas
    </Button>
  );
}

export function ReprocessButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await reprocessPendingWebhooks();
          if (res.ok) toast.success(`${res.data.count} eventos reencolados`);
          else toast.error(res.error);
        })
      }
    >
      <RefreshCw className={pending ? "animate-spin" : undefined} /> Reprocesar pendientes
    </Button>
  );
}

const TYPES = [
  ["text", "Texto"],
  ["referral", "Texto desde anuncio (CTWA)"],
  ["image", "Imagen"],
  ["audio", "Audio"],
  ["document", "Documento"],
  ["location", "Ubicación"],
] as const;

export function SimulatorForm({
  accountId,
  ads,
}: {
  accountId: string;
  ads: { externalId: string; name: string }[];
}) {
  const [type, setType] = useState<(typeof TYPES)[number][0]>("text");
  const [pending, startTransition] = useTransition();
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      data-testid="wa-simulator"
      action={(fd) =>
        startTransition(async () => {
          const res = await simulateInbound({
            accountId,
            from: String(fd.get("from")),
            name: String(fd.get("name") || "Cliente de prueba"),
            type,
            body: String(fd.get("body") ?? ""),
            adId: String(fd.get("adId") ?? "") || undefined,
          });
          if (res.ok) toast.success("Mensaje recibido: revisa el inbox");
          else toast.error(res.error);
        })
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="sim-from">Teléfono del cliente (wa_id)</Label>
        <Input
          id="sim-from"
          name="from"
          defaultValue="5216641234567"
          inputMode="numeric"
          data-testid="sim-from"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="sim-name">Nombre de perfil</Label>
        <Input id="sim-name" name="name" defaultValue="Cliente de prueba" data-testid="sim-name" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="sim-type">Tipo</Label>
        <NativeSelect
          id="sim-type"
          value={type}
          onChange={(e) => setType(e.target.value as typeof type)}
          data-testid="sim-type"
        >
          {TYPES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </NativeSelect>
      </div>
      {type === "referral" ? (
        <div className="space-y-1.5">
          <Label htmlFor="sim-ad">Anuncio</Label>
          <NativeSelect id="sim-ad" name="adId">
            {ads.map((a) => (
              <option key={a.externalId} value={a.externalId}>
                {a.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      ) : (
        <div className="hidden sm:block" />
      )}
      {type !== "location" && type !== "audio" && (
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="sim-body">
            {type === "text" || type === "referral" ? "Mensaje" : "Pie de foto / descripción"}
          </Label>
          <Input
            id="sim-body"
            name="body"
            placeholder="Hola, ¿cuánto cuesta el facial?"
            data-testid="sim-body"
          />
        </div>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" disabled={pending} data-testid="sim-send">
          <Send /> Simular mensaje entrante
        </Button>
      </div>
    </form>
  );
}
