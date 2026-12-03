import "server-only";

import { and, count, eq, inArray, isNull, ne, sql, sum } from "drizzle-orm";

import type { Tx } from "@/server/db/client";
import {
  contacts,
  conversations,
  opportunities,
  stages,
  taskAssignees,
  tasks,
} from "@/server/db/schema";

/**
 * Resumen del inicio. Todo corre con RLS (`asUser`), así que cada rol ve
 * automáticamente solo sus números: un asesor cuenta sus leads, un gerente todo.
 */
export async function getHomeSummary(tx: Tx, membershipId: string) {
  const [[contactsRow], [convRow], [oppRow], [taskRow]] = await Promise.all([
    tx.select({ value: count() }).from(contacts),
    tx
      .select({
        open: count(),
        unread: sql<number>`coalesce(sum(${conversations.unreadCount}), 0)::int`,
        withAi: sql<number>`count(*) filter (where ${conversations.handler} = 'ai')::int`,
      })
      .from(conversations)
      .where(ne(conversations.status, "closed")),
    tx
      .select({ open: count(), value: sum(opportunities.amount).mapWith(Number) })
      .from(opportunities)
      .innerJoin(stages, eq(stages.id, opportunities.stageId))
      .where(eq(stages.kind, "open")),
    tx
      .select({ value: count() })
      .from(tasks)
      .where(
        and(
          inArray(tasks.status, ["todo", "in_progress", "blocked"]),
          isNull(tasks.parentTaskId),
          inArray(
            tasks.id,
            tx
              .select({ id: taskAssignees.taskId })
              .from(taskAssignees)
              .where(eq(taskAssignees.membershipId, membershipId)),
          ),
        ),
      ),
  ]);

  return {
    contacts: contactsRow?.value ?? 0,
    openConversations: convRow?.open ?? 0,
    unreadMessages: convRow?.unread ?? 0,
    conversationsWithAi: convRow?.withAi ?? 0,
    openOpportunities: oppRow?.open ?? 0,
    pipelineValue: oppRow?.value ?? 0,
    myOpenTasks: taskRow?.value ?? 0,
  };
}
