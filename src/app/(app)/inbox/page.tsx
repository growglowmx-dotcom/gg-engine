import type { Metadata } from "next";
import { z } from "zod";

import { ChatPanel } from "@/features/inbox/components/chat-panel";
import { ConversationList } from "@/features/inbox/components/conversation-list";
import { InboxRealtime } from "@/features/inbox/components/inbox-realtime";
import { NoConversationSelected } from "@/features/inbox/components/no-conversation";
import {
  getConversationDetail,
  getInboxCatalogs,
  INBOX_FILTERS,
  listConversations,
  listMessages,
} from "@/features/inbox/queries";
import { cn } from "@/lib/utils";
import { can } from "@/server/auth/permissions";
import { requirePermission } from "@/server/auth/session";
import { asUser } from "@/server/db/rls";

export const metadata: Metadata = { title: "Inbox" };

const searchSchema = z.object({
  c: z.uuid().optional().catch(undefined),
  f: z.enum(INBOX_FILTERS).catch("all").default("all"),
  stage: z.uuid().optional().catch(undefined),
  source: z.enum(["meta", "google", "tiktok", "organic", "other"]).optional().catch(undefined),
  q: z.string().max(100).optional().catch(undefined),
  n: z.coerce.number().int().min(20).max(500).catch(40).default(40),
});

export default async function InboxPage({ searchParams }: PageProps<"/inbox">) {
  const session = await requirePermission("inbox.view");
  const params = searchSchema.parse(await searchParams);

  const data = await asUser(session.claims, async (tx) => {
    const rows = await listConversations(tx, session, {
      filter: params.f,
      stageId: params.stage,
      source: params.source,
      q: params.q,
      limit: params.n,
    });
    const detail = params.c ? await getConversationDetail(tx, session, params.c) : null;
    const messages = detail ? await listMessages(tx, session, detail.id) : [];
    const catalogs = await getInboxCatalogs(tx, session, detail?.whatsappAccountId ?? null);
    return { rows, detail, messages, catalogs };
  });

  const hasMore = data.rows.length > params.n;
  const conversations = data.rows.slice(0, params.n);
  const selected = Boolean(data.detail);

  return (
    <div data-fullbleed className="flex h-full min-h-0" data-testid="inbox">
      <InboxRealtime orgId={session.org.id} conversationId={data.detail?.id ?? null} />
      <aside
        className={cn(
          "flex w-full min-w-0 flex-col border-r md:w-80 md:shrink-0 lg:w-96",
          selected && "hidden md:flex",
        )}
      >
        <ConversationList
          conversations={conversations}
          hasMore={hasMore}
          selectedId={data.detail?.id ?? null}
          params={{
            f: params.f,
            stage: params.stage,
            source: params.source,
            q: params.q,
            n: params.n,
          }}
          stages={data.catalogs.stages}
          timezone={session.org.timezone}
        />
      </aside>
      <section className={cn("min-w-0 flex-1", !selected && "hidden md:flex")}>
        {data.detail ? (
          <ChatPanel
            key={data.detail.id}
            detail={data.detail}
            messages={data.messages}
            catalogs={data.catalogs}
            viewer={{
              membershipId: session.membershipId,
              role: session.role,
              name: session.fullName ?? session.email ?? "Asesor",
              canReassign: can(session.role, "leads.reassign", session.org.flags),
              canWrite: session.role !== "marketing",
            }}
            org={{
              timezone: session.org.timezone,
              currency: session.org.currency,
              locale: session.org.locale,
            }}
          />
        ) : (
          <NoConversationSelected missing={Boolean(params.c)} />
        )}
      </section>
    </div>
  );
}
