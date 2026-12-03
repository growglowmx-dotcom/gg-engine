"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useOptimistic, useRef } from "react";

import { dayLabel, localDateKey } from "@/lib/dates";

import { markConversationRead } from "../actions";
import type { ChatMessage, ConversationDetail, InboxCatalogs } from "../queries";
import { ChatHeader } from "./chat-header";
import { Composer } from "./composer";
import { LeadPanel } from "./lead-panel";
import { MessageBubble, type BubbleMessage } from "./message-bubble";

export type Viewer = {
  membershipId: string;
  role: string;
  name: string;
  canReassign: boolean;
  canWrite: boolean;
};

export type OrgFormat = { timezone: string; currency: string; locale: string };

export function ChatPanel({
  detail,
  messages,
  catalogs,
  viewer,
  org,
}: {
  detail: ConversationDetail;
  messages: ChatMessage[];
  catalogs: InboxCatalogs;
  viewer: Viewer;
  org: OrgFormat;
}) {
  const router = useRouter();
  const bottomRef = useRef<HTMLDivElement>(null);
  const [optimistic, addOptimistic] = useOptimistic<BubbleMessage[], BubbleMessage>(
    messages,
    (state, msg) => [...state, msg],
  );

  // Abrir la conversación la marca como leída (el realtime refresca la lista).
  useEffect(() => {
    if (detail.unreadCount > 0 && viewer.canWrite) {
      void markConversationRead(detail.id).then(() => router.refresh());
    }
  }, [detail.id, detail.unreadCount, viewer.canWrite, router]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [optimistic.length]);

  return (
    <div className="flex h-full min-h-0 w-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <ChatHeader detail={detail} catalogs={catalogs} viewer={viewer} org={org} />
        <div
          className="min-h-0 flex-1 overflow-y-auto bg-muted/40 px-3 py-4 sm:px-6"
          data-testid="chat-messages"
        >
          <div className="mx-auto flex max-w-3xl flex-col gap-2">
            {optimistic.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">Aún no hay mensajes.</p>
            )}
            {optimistic.map((m, i) => {
              const prev = optimistic[i - 1];
              const newDay =
                !prev ||
                localDateKey(prev.createdAt, org.timezone) !==
                  localDateKey(m.createdAt, org.timezone);
              return (
                <Fragment key={m.id}>
                  {newDay && (
                    <div className="my-2 flex justify-center">
                      <span className="rounded-md bg-background/90 px-2.5 py-1 text-xs text-muted-foreground shadow-xs first-letter:uppercase">
                        {dayLabel(m.createdAt, org.timezone)}
                      </span>
                    </div>
                  )}
                  <MessageBubble m={m} timezone={org.timezone} />
                </Fragment>
              );
            })}
            <div ref={bottomRef} />
          </div>
        </div>
        {viewer.canWrite ? (
          <Composer
            detail={detail}
            catalogs={catalogs}
            viewer={viewer}
            onOptimistic={addOptimistic}
          />
        ) : (
          <p className="border-t p-3 text-center text-sm text-muted-foreground">
            Tu rol solo puede leer esta conversación.
          </p>
        )}
      </div>
      <aside className="hidden w-80 shrink-0 overflow-y-auto border-l xl:block">
        <LeadPanel detail={detail} catalogs={catalogs} viewer={viewer} org={org} />
      </aside>
    </div>
  );
}
