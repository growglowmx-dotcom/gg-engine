"use client";

import {
  AlertCircle,
  Bot,
  Check,
  CheckCheck,
  Clock,
  FileText,
  MapPin,
  StickyNote,
} from "lucide-react";

import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";

import type { ChatMessage } from "../queries";

export type BubbleMessage = ChatMessage & { optimistic?: boolean };

function StatusIcon({ status }: { status: string }) {
  const common = "size-3.5 shrink-0";
  switch (status) {
    case "queued":
      return <Clock className={common} aria-label="En cola" />;
    case "sent":
      return <Check className={common} aria-label="Enviado" />;
    case "delivered":
      return <CheckCheck className={common} aria-label="Entregado" />;
    case "read":
      return <CheckCheck className={cn(common, "text-sky-500")} aria-label="Leído" />;
    case "failed":
      return <AlertCircle className={cn(common, "text-destructive")} aria-label="Falló" />;
    default:
      return null;
  }
}

function Media({ m }: { m: BubbleMessage }) {
  const src = `/api/media/${m.id}`;
  if (!m.hasMedia) return null;
  if (!m.mediaReady) {
    return <p className="text-xs text-muted-foreground italic">Descargando archivo…</p>;
  }
  if (m.type === "image" || m.type === "sticker") {
    return (
      <Dialog>
        <DialogTrigger asChild>
          <button
            type="button"
            className="block overflow-hidden rounded-md"
            aria-label="Ver imagen"
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada y privada */}
            <img
              src={src}
              alt={m.body ?? "Imagen"}
              className="max-h-72 w-full object-cover"
              loading="lazy"
            />
          </button>
        </DialogTrigger>
        <DialogContent className="max-w-3xl p-2 sm:max-w-3xl">
          <DialogTitle className="sr-only">Imagen</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={m.body ?? "Imagen"} className="max-h-[80dvh] w-full object-contain" />
        </DialogContent>
      </Dialog>
    );
  }
  if (m.type === "audio") {
    return <audio controls src={src} className="w-64 max-w-full" preload="none" />;
  }
  if (m.type === "video") {
    return <video controls src={src} className="max-h-72 w-full rounded-md" preload="metadata" />;
  }
  return (
    <a
      href={src}
      target="_blank"
      rel="noopener"
      className="flex items-center gap-2 rounded-md border bg-background/60 p-2 text-sm hover:underline"
    >
      <FileText className="size-5 shrink-0" />
      <span className="truncate">{m.mediaFilename ?? "Documento"}</span>
    </a>
  );
}

export function MessageBubble({ m, timezone }: { m: BubbleMessage; timezone: string }) {
  const time = formatInTz(m.createdAt, timezone, "HH:mm");

  // Notas internas y eventos de sistema: centradas, en amarillo.
  if (m.isInternalNote) {
    return (
      <div className="flex justify-center" data-testid="internal-note">
        <div className="max-w-[85%] rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <p className="mb-0.5 flex items-center gap-1 text-[11px] font-medium opacity-80">
            <StickyNote className="size-3" />
            {m.senderType === "system" ? "Sistema" : `Nota interna · ${m.senderName ?? "Equipo"}`}
            <span className="font-normal">· {time}</span>
          </p>
          <p className="whitespace-pre-wrap">{m.body}</p>
        </div>
      </div>
    );
  }

  const outbound = m.direction === "outbound";
  if (m.type === "reaction") {
    return (
      <div className={cn("flex", outbound ? "justify-end" : "justify-start")}>
        <span className="rounded-full border bg-background px-2 py-0.5 text-sm" title="Reacción">
          {m.body || "∅"}
        </span>
      </div>
    );
  }

  const author =
    m.senderType === "ai"
      ? "IA"
      : m.senderType === "user"
        ? (m.senderName ?? "Asesor")
        : m.senderType === "system"
          ? "Sistema"
          : null;

  return (
    <div className={cn("flex", outbound ? "justify-end" : "justify-start")}>
      <div
        data-testid="message"
        data-direction={m.direction}
        data-status={m.status}
        className={cn(
          "max-w-[85%] space-y-1 rounded-lg px-3 py-2 text-sm shadow-xs sm:max-w-[70%]",
          outbound
            ? m.senderType === "ai"
              ? "bg-violet-100 text-violet-950 dark:bg-violet-500/20 dark:text-violet-50"
              : "bg-emerald-100 text-emerald-950 dark:bg-emerald-600/25 dark:text-emerald-50"
            : "border bg-card text-card-foreground",
          m.optimistic && "opacity-70",
        )}
      >
        {outbound && author && (
          <p
            className="flex items-center gap-1 text-[11px] font-semibold opacity-75"
            data-testid="message-author"
          >
            {m.senderType === "ai" && <Bot className="size-3" />}
            {author}
          </p>
        )}
        {m.type === "template" && (
          <p className="text-[11px] font-medium uppercase opacity-60">
            Plantilla · {m.templateName}
          </p>
        )}
        <Media m={m} />
        {m.type === "location" && (
          <p className="flex items-center gap-1 font-medium">
            <MapPin className="size-4" /> Ubicación
          </p>
        )}
        {m.type === "unsupported" && (
          <p className="italic opacity-70">Mensaje no soportado por WhatsApp</p>
        )}
        {m.body && m.type !== "document" && (
          <p className="break-words whitespace-pre-wrap">{m.body}</p>
        )}
        {m.type === "document" && m.body && m.body !== m.mediaFilename && (
          <p className="break-words whitespace-pre-wrap">{m.body}</p>
        )}
        <div className="flex items-center justify-end gap-1 text-[11px] opacity-60">
          <span>{time}</span>
          {outbound && <StatusIcon status={m.status} />}
        </div>
        {m.status === "failed" && (
          <p className="text-[11px] text-destructive">
            No se envió: {(m.error as { message?: string } | null)?.message ?? "error de WhatsApp"}
          </p>
        )}
      </div>
    </div>
  );
}
