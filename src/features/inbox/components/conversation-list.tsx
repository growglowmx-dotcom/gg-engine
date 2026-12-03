import Link from "next/link";
import { Bot, Inbox } from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { shortTime } from "@/lib/dates";
import { formatPhone } from "@/lib/phone";
import { cn, initials } from "@/lib/utils";

import type { ConversationListItem } from "../queries";
import { inboxHref, TEMPERATURE, type InboxParams } from "../url";
import { InboxFilters } from "./inbox-filters";

export function ConversationList({
  conversations,
  hasMore,
  selectedId,
  params,
  stages,
  timezone,
}: {
  conversations: ConversationListItem[];
  hasMore: boolean;
  selectedId: string | null;
  params: InboxParams;
  stages: { id: string; name: string }[];
  timezone: string;
}) {
  return (
    <>
      <InboxFilters params={params} stages={stages} />
      <ul className="min-h-0 flex-1 overflow-y-auto" data-testid="conversation-list">
        {conversations.length === 0 && (
          <li className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground">
            <Inbox className="size-6" />
            No hay conversaciones con estos filtros.
          </li>
        )}
        {conversations.map((c) => {
          const name = c.contactName ?? c.profileName ?? formatPhone(c.phone);
          const temp = c.temperature ? TEMPERATURE[c.temperature] : null;
          const active = c.id === selectedId;
          return (
            <li key={c.id}>
              <Link
                href={inboxHref(params, { c: c.id })}
                scroll={false}
                data-testid="conversation-item"
                data-conversation-id={c.id}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex gap-3 border-b px-3 py-3 transition-colors hover:bg-accent/60",
                  active && "bg-accent",
                )}
              >
                <Avatar className="size-10 shrink-0">
                  <AvatarFallback className="text-xs">{initials(name)}</AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <p
                      className={cn(
                        "min-w-0 flex-1 truncate text-sm",
                        c.unreadCount > 0 && "font-semibold",
                      )}
                      data-testid="conversation-name"
                    >
                      {name}
                    </p>
                    <span
                      className={cn(
                        "shrink-0 text-xs text-muted-foreground",
                        c.unreadCount > 0 && "font-medium text-primary",
                      )}
                    >
                      {shortTime(c.lastMessageAt, timezone)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <p
                      className="min-w-0 flex-1 truncate text-sm text-muted-foreground"
                      data-testid="conversation-preview"
                    >
                      {c.lastMessagePreview ?? "Sin mensajes"}
                    </p>
                    {c.unreadCount > 0 && (
                      <span
                        className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground"
                        data-testid="unread-count"
                      >
                        {c.unreadCount > 99 ? "99+" : c.unreadCount}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {c.handler === "ai" ? (
                      <span className="inline-flex items-center gap-1 rounded bg-violet-500/15 px-1.5 py-0.5 text-[11px] font-medium text-violet-700 dark:text-violet-300">
                        <Bot className="size-3" /> IA
                      </span>
                    ) : c.assigneeName ? (
                      <span
                        className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium"
                        title={c.assigneeName}
                      >
                        {initials(c.assigneeName)}
                      </span>
                    ) : (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        Sin asignar
                      </span>
                    )}
                    {c.stageName && (
                      <span className="truncate rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        {c.stageName}
                      </span>
                    )}
                    {temp && (
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[11px] font-medium",
                          temp.className,
                        )}
                      >
                        {temp.label}
                      </span>
                    )}
                    {c.status === "closed" && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        Cerrada
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            </li>
          );
        })}
        {hasMore && (
          <li className="p-3">
            <Link
              href={inboxHref(params, { c: selectedId, n: (params.n ?? 40) + 40 })}
              scroll={false}
              className="block rounded-md border py-2 text-center text-sm hover:bg-accent"
            >
              Cargar más
            </Link>
          </li>
        )}
      </ul>
    </>
  );
}
