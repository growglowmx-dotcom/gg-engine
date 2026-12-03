"use client";

import { ArrowLeft, Bot, CircleCheck, PanelRight, RotateCcw, UserRound } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { formatPhone } from "@/lib/phone";
import { cn, initials } from "@/lib/utils";

import { assignConversation, setConversationHandler, setConversationStatus } from "../actions";
import type { ConversationDetail, InboxCatalogs } from "../queries";
import type { OrgFormat, Viewer } from "./chat-panel";
import { LeadPanel } from "./lead-panel";

export function ChatHeader({
  detail,
  catalogs,
  viewer,
  org,
}: {
  detail: ConversationDetail;
  catalogs: InboxCatalogs;
  viewer: Viewer;
  org: OrgFormat;
}) {
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const name =
    detail.contact.name ?? detail.contact.profileName ?? formatPhone(detail.contact.phone);

  const back = new URLSearchParams(searchParams);
  back.delete("c");
  const backHref = back.size ? `/inbox?${back}` : "/inbox";

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success?: string) =>
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) toast.error(res.error ?? "Algo salió mal");
      else if (success) toast.success(success);
    });

  const isAi = detail.handler === "ai";

  return (
    <header
      className="flex items-center gap-2 border-b px-2 py-2 sm:px-4"
      data-testid="chat-header"
    >
      <Button
        asChild
        variant="ghost"
        size="icon"
        className="md:hidden"
        aria-label="Volver a la lista"
      >
        <Link href={backHref} data-testid="chat-back">
          <ArrowLeft />
        </Link>
      </Button>
      <Avatar className="size-9">
        <AvatarFallback className="text-xs">{initials(name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold" data-testid="chat-contact-name">
          {name}
        </p>
        <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded px-1.5 py-px font-medium",
              isAi
                ? "bg-violet-500/15 text-violet-700 dark:text-violet-300"
                : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
            )}
            data-testid="handler-indicator"
          >
            {isAi ? <Bot className="size-3" /> : <UserRound className="size-3" />}
            {isAi ? "Responde la IA" : `Responde ${detail.assigneeName ?? "un asesor"}`}
          </span>
          <span className="hidden truncate sm:inline">{formatPhone(detail.contact.phone)}</span>
        </p>
      </div>

      {viewer.canWrite && (
        <div className="flex items-center gap-1.5">
          {viewer.canReassign && (
            <div className="hidden w-44 lg:block xl:hidden">
              <NativeSelect
                aria-label="Asignar a"
                data-testid="assign-select"
                value={detail.assignedMembershipId ?? ""}
                disabled={pending}
                onChange={(e) =>
                  run(
                    () =>
                      assignConversation({
                        conversationId: detail.id,
                        membershipId: e.target.value || null,
                      }),
                    "Conversación asignada",
                  )
                }
              >
                <option value="">Sin asignar</option>
                {catalogs.assignees.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name ?? a.email}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <Button
            size="sm"
            variant={isAi ? "default" : "outline"}
            disabled={pending}
            data-testid={isAi ? "take-control" : "return-to-ai"}
            onClick={() => run(() => setConversationHandler(detail.id, isAi ? "human" : "ai"))}
          >
            {isAi ? <UserRound /> : <Bot />}
            <span className="hidden sm:inline">{isAi ? "Tomar control" : "Devolver a la IA"}</span>
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={pending}
            aria-label={detail.status === "closed" ? "Reabrir" : "Cerrar conversación"}
            title={detail.status === "closed" ? "Reabrir" : "Cerrar conversación"}
            data-testid="toggle-status"
            onClick={() =>
              run(
                () =>
                  setConversationStatus(detail.id, detail.status === "closed" ? "open" : "closed"),
                detail.status === "closed" ? "Conversación reabierta" : "Conversación cerrada",
              )
            }
          >
            {detail.status === "closed" ? <RotateCcw /> : <CircleCheck />}
          </Button>
        </div>
      )}

      <Sheet>
        <SheetTrigger asChild>
          <Button
            size="icon"
            variant="ghost"
            className="xl:hidden"
            aria-label="Ficha del lead"
            data-testid="open-lead-panel"
          >
            <PanelRight />
          </Button>
        </SheetTrigger>
        <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-sm">
          <SheetTitle className="sr-only">Ficha del lead</SheetTitle>
          <LeadPanel detail={detail} catalogs={catalogs} viewer={viewer} org={org} inSheet />
        </SheetContent>
      </Sheet>
    </header>
  );
}
