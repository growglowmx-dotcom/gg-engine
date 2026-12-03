"use client";

import { FileText, Loader2, Paperclip, Send, StickyNote, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  isWindowOpen,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  windowClosesAt,
} from "@/domain/whatsapp";
import { cn } from "@/lib/utils";

import { addInternalNote, sendMediaMessage, sendTextMessage } from "../actions";
import type { ConversationDetail, InboxCatalogs } from "../queries";
import type { BubbleMessage } from "./message-bubble";
import type { Viewer } from "./chat-panel";
import { TemplateDialog } from "./template-dialog";

export function Composer({
  detail,
  catalogs,
  viewer,
  onOptimistic,
}: {
  detail: ConversationDetail;
  catalogs: InboxCatalogs;
  viewer: Viewer;
  onOptimistic: (m: BubbleMessage) => void;
}) {
  const [text, setText] = useState("");
  const [noteMode, setNoteMode] = useState(false);
  const [pending, startTransition] = useTransition();
  const [templateOpen, setTemplateOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Reloj que avanza cada minuto: la ventana de 24 h puede cerrarse con el chat abierto.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const windowOpen = isWindowOpen(detail.lastInboundAt, new Date(now));
  const closed = detail.status === "closed";
  const canFreeText = windowOpen && !closed;
  const closesAt = windowClosesAt(detail.lastInboundAt);
  const hoursLeft = closesAt ? Math.max(0, Math.round((closesAt.getTime() - now) / 3_600_000)) : 0;

  // Respuestas rápidas: escribir "/" al inicio muestra las coincidencias.
  const slash = text.startsWith("/") && !text.includes(" ") ? text.toLowerCase() : null;
  const suggestions = useMemo(
    () =>
      slash === null
        ? []
        : catalogs.quickReplies.filter((q) => q.shortcut.toLowerCase().startsWith(slash)),
    [slash, catalogs.quickReplies],
  );

  const optimistic = (partial: Partial<BubbleMessage>): BubbleMessage => ({
    id: `tmp-${crypto.randomUUID()}`,
    direction: "outbound",
    senderType: "user",
    senderName: viewer.name,
    type: "text",
    body: null,
    hasMedia: false,
    mediaReady: false,
    mediaMime: null,
    mediaFilename: null,
    templateName: null,
    waMessageId: null,
    replyToWaMessageId: null,
    isInternalNote: false,
    status: "queued",
    error: null,
    createdAt: new Date(),
    optimistic: true,
    ...partial,
  });

  const submit = () => {
    const body = text.trim();
    if (!body || pending) return;
    if (!noteMode && !canFreeText) return;
    startTransition(async () => {
      onOptimistic(
        optimistic({ body, isInternalNote: noteMode, status: noteMode ? "sent" : "queued" }),
      );
      setText("");
      const res = noteMode
        ? await addInternalNote({ conversationId: detail.id, body })
        : await sendTextMessage({ conversationId: detail.id, body });
      if (!res.ok) {
        setText(body);
        toast.error(res.error);
      }
    });
  };

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error(`El archivo debe pesar menos de ${MAX_UPLOAD_LABEL}`);
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    const caption = text.trim();
    const fd = new FormData();
    fd.set("conversationId", detail.id);
    fd.set("file", file);
    if (caption) fd.set("caption", caption);
    startTransition(async () => {
      onOptimistic(
        optimistic({ type: "document", body: caption || file.name, mediaFilename: file.name }),
      );
      setText("");
      const res = await sendMediaMessage(fd);
      if (!res.ok) {
        setText(caption);
        toast.error(res.error);
      }
    });
    if (fileRef.current) fileRef.current.value = "";
  };

  const insertQuickReply = (body: string) =>
    setText(body.replaceAll("{asesor}", viewer.name.split(" ")[0] ?? viewer.name));

  return (
    <div className="border-t bg-background p-2 sm:p-3" data-testid="composer">
      {!noteMode && !canFreeText && (
        <div
          className="mb-2 flex flex-col gap-2 rounded-md border border-amber-300/60 bg-amber-50 p-2.5 text-sm text-amber-950 sm:flex-row sm:items-center dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100"
          data-testid="window-closed"
        >
          <p className="flex-1">
            {closed
              ? "La conversación está cerrada. Reábrela para responder."
              : "Pasaron más de 24 h desde el último mensaje del contacto. WhatsApp solo permite enviar plantillas aprobadas."}
          </p>
          {!closed && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setTemplateOpen(true)}
              data-testid="open-templates-banner"
            >
              <FileText /> Enviar plantilla
            </Button>
          )}
        </div>
      )}

      {suggestions.length > 0 && (
        <ul
          className="mb-2 max-h-48 overflow-y-auto rounded-md border bg-popover p-1 shadow-sm"
          data-testid="quick-replies"
        >
          {suggestions.map((q) => (
            <li key={q.id}>
              <button
                type="button"
                className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                onClick={() => insertQuickReply(q.body)}
              >
                <span className="font-mono text-xs text-muted-foreground">{q.shortcut}</span>{" "}
                <span className="font-medium">{q.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{q.body}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div
        className={cn(
          "flex items-end gap-1.5 rounded-lg border p-1.5",
          noteMode && "border-amber-400 bg-amber-50/60 dark:bg-amber-500/10",
        )}
      >
        <div className="flex shrink-0 gap-0.5">
          <Button
            type="button"
            size="icon"
            variant={noteMode ? "secondary" : "ghost"}
            aria-pressed={noteMode}
            aria-label="Nota interna"
            title="Nota interna (solo la ve el equipo)"
            data-testid="toggle-note"
            onClick={() => setNoteMode((v) => !v)}
          >
            <StickyNote />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Adjuntar archivo"
            title="Adjuntar archivo"
            disabled={noteMode || !canFreeText || pending}
            onClick={() => fileRef.current?.click()}
          >
            <Paperclip />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Plantillas"
            title="Plantillas de WhatsApp"
            disabled={noteMode || closed || pending}
            data-testid="open-templates"
            onClick={() => setTemplateOpen(true)}
          >
            <Zap />
          </Button>
          <input
            ref={fileRef}
            type="file"
            hidden
            accept="image/jpeg,image/png,image/webp,audio/*,video/mp4,application/pdf,.doc,.docx,.xls,.xlsx,.txt"
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </div>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (suggestions.length === 1) insertQuickReply(suggestions[0]!.body);
              else submit();
            }
          }}
          rows={1}
          disabled={!noteMode && !canFreeText}
          placeholder={
            noteMode
              ? "Nota interna para el equipo…"
              : canFreeText
                ? "Escribe un mensaje (/ atajos)"
                : "Solo plantillas"
          }
          className="max-h-40 min-h-9 resize-none border-0 bg-transparent px-2 py-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
          aria-label={noteMode ? "Nota interna" : "Mensaje"}
          data-testid="composer-input"
        />
        <Button
          type="button"
          size="icon"
          onClick={submit}
          disabled={pending || !text.trim() || (!noteMode && !canFreeText)}
          aria-label={noteMode ? "Guardar nota" : "Enviar"}
          data-testid="composer-send"
        >
          {pending ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </div>
      {!noteMode && canFreeText && hoursLeft <= 3 && (
        <p className="mt-1 px-1 text-xs text-muted-foreground">
          La ventana de 24 h cierra en {hoursLeft <= 0 ? "menos de 1 h" : `${hoursLeft} h`}.
        </p>
      )}

      <TemplateDialog
        open={templateOpen}
        onOpenChange={setTemplateOpen}
        detail={detail}
        templates={catalogs.templates}
        onSent={(body, name) =>
          onOptimistic(optimistic({ type: "template", body, templateName: name }))
        }
      />
    </div>
  );
}
