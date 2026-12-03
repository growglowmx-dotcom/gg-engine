import "server-only";

import {
  aliasedTable,
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import type { Session } from "@/server/auth/session";
import type { Tx } from "@/server/db/client";
import * as s from "@/server/db/schema";

/**
 * Consultas del inbox. Siempre corren con `withSession` (RLS del usuario) y
 * además filtran por organización, como pide la convención multi-empresa.
 */

export const INBOX_FILTERS = ["all", "unread", "mine", "unassigned", "ai", "closed"] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number];

export type InboxQuery = {
  filter: InboxFilter;
  stageId?: string | null;
  source?: string | null;
  q?: string | null;
  limit: number;
};

const assigneeProfile = aliasedTable(s.profiles, "assignee_profile");
const assigneeMembership = aliasedTable(s.memberships, "assignee_membership");

export async function listConversations(tx: Tx, session: Session, query: InboxQuery) {
  const c = s.conversations;
  const where: SQL[] = [eq(c.organizationId, session.org.id)];

  switch (query.filter) {
    case "closed":
      where.push(eq(c.status, "closed"));
      break;
    case "unread":
      where.push(ne(c.status, "closed"), sql`${c.unreadCount} > 0`);
      break;
    case "mine":
      where.push(ne(c.status, "closed"), eq(c.assignedMembershipId, session.membershipId));
      break;
    case "unassigned":
      where.push(ne(c.status, "closed"), isNull(c.assignedMembershipId));
      break;
    case "ai":
      where.push(ne(c.status, "closed"), eq(c.handler, "ai"));
      break;
    default:
      where.push(ne(c.status, "closed"));
  }
  if (query.stageId) {
    where.push(
      sql`exists (select 1 from ${s.opportunities} o where o.conversation_id = ${c.id} and o.stage_id = ${query.stageId})`,
    );
  }
  if (query.source === "organic") {
    where.push(
      sql`not exists (select 1 from ${s.attributions} a where a.contact_id = ${c.contactId})`,
    );
  } else if (query.source) {
    where.push(
      sql`exists (select 1 from ${s.attributions} a where a.contact_id = ${c.contactId} and a.platform::text = ${query.source})`,
    );
  }
  const q = query.q?.trim();
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    const digits = q.replace(/\D/g, "");
    where.push(
      or(
        ilike(s.contacts.name, like),
        ilike(s.contacts.profileName, like),
        digits.length >= 3 ? ilike(s.contacts.phoneE164, `%${digits}%`) : undefined,
      )!,
    );
  }

  const latestOpp = (column: SQL) =>
    sql`(select ${column} from ${s.opportunities} o left join ${s.stages} st on st.id = o.stage_id
         where o.conversation_id = ${c.id} order by o.created_at desc limit 1)`;

  return tx
    .select({
      id: c.id,
      status: c.status,
      handler: c.handler,
      unreadCount: c.unreadCount,
      lastMessageAt: c.lastMessageAt,
      lastMessagePreview: c.lastMessagePreview,
      lastInboundAt: c.lastInboundAt,
      assignedMembershipId: c.assignedMembershipId,
      assigneeName: assigneeProfile.fullName,
      contactId: s.contacts.id,
      contactName: s.contacts.name,
      profileName: s.contacts.profileName,
      phone: s.contacts.phoneE164,
      stageName: latestOpp(sql`st.name`).mapWith(String),
      stageColor: latestOpp(sql`st.color`).mapWith(String),
      temperature: latestOpp(sql`o.temperature::text`).mapWith(String),
      score: latestOpp(sql`o.score`).mapWith(Number),
    })
    .from(c)
    .innerJoin(s.contacts, eq(s.contacts.id, c.contactId))
    .leftJoin(assigneeMembership, eq(assigneeMembership.id, c.assignedMembershipId))
    .leftJoin(assigneeProfile, eq(assigneeProfile.id, assigneeMembership.userId))
    .where(and(...where))
    .orderBy(sql`${c.lastMessageAt} desc nulls last`, desc(c.id))
    .limit(query.limit + 1);
}

export type ConversationListItem = Awaited<ReturnType<typeof listConversations>>[number];

export async function getConversationDetail(tx: Tx, session: Session, conversationId: string) {
  const [row] = await tx
    .select({
      id: s.conversations.id,
      status: s.conversations.status,
      handler: s.conversations.handler,
      aiPaused: s.conversations.aiPaused,
      unreadCount: s.conversations.unreadCount,
      lastInboundAt: s.conversations.lastInboundAt,
      createdAt: s.conversations.createdAt,
      whatsappAccountId: s.conversations.whatsappAccountId,
      assignedMembershipId: s.conversations.assignedMembershipId,
      assigneeName: assigneeProfile.fullName,
      contact: {
        id: s.contacts.id,
        name: s.contacts.name,
        profileName: s.contacts.profileName,
        phone: s.contacts.phoneE164,
        email: s.contacts.email,
        city: s.contacts.city,
        optInStatus: s.contacts.optInStatus,
        createdAt: s.contacts.createdAt,
      },
      accountName: s.whatsappAccounts.name,
      accountPhone: s.whatsappAccounts.displayPhone,
    })
    .from(s.conversations)
    .innerJoin(s.contacts, eq(s.contacts.id, s.conversations.contactId))
    .leftJoin(s.whatsappAccounts, eq(s.whatsappAccounts.id, s.conversations.whatsappAccountId))
    .leftJoin(assigneeMembership, eq(assigneeMembership.id, s.conversations.assignedMembershipId))
    .leftJoin(assigneeProfile, eq(assigneeProfile.id, assigneeMembership.userId))
    .where(
      and(
        eq(s.conversations.id, conversationId),
        eq(s.conversations.organizationId, session.org.id),
      ),
    );
  if (!row) return null;

  const [opportunity] = await tx
    .select({
      id: s.opportunities.id,
      title: s.opportunities.title,
      amount: s.opportunities.amount,
      currency: s.opportunities.currency,
      score: s.opportunities.score,
      temperature: s.opportunities.temperature,
      aiSummary: s.opportunities.aiSummary,
      stageName: s.stages.name,
      stageKind: s.stages.kind,
      stageColor: s.stages.color,
    })
    .from(s.opportunities)
    .innerJoin(s.stages, eq(s.stages.id, s.opportunities.stageId))
    .where(
      and(
        eq(s.opportunities.organizationId, session.org.id),
        or(
          eq(s.opportunities.conversationId, conversationId),
          eq(s.opportunities.contactId, row.contact.id),
        ),
      ),
    )
    .orderBy(
      sql`(${s.opportunities.conversationId} = ${conversationId}) desc nulls last`,
      desc(s.opportunities.createdAt),
    )
    .limit(1);

  const tagRows = await tx
    .select({ id: s.tags.id })
    .from(s.conversationTags)
    .innerJoin(s.tags, eq(s.tags.id, s.conversationTags.tagId))
    .where(eq(s.conversationTags.conversationId, conversationId));

  // Atribución: toques registrados (Fase 3) y el referral crudo de Meta, si llegó.
  const attributionRows = await tx
    .select({
      touch: s.attributions.touch,
      platform: s.attributions.platform,
      method: s.attributions.method,
      headline: s.attributions.headline,
      sourceUrl: s.attributions.sourceUrl,
      createdAt: s.attributions.createdAt,
      campaign: s.campaigns.name,
      ad: s.ads.name,
    })
    .from(s.attributions)
    .leftJoin(s.campaigns, eq(s.campaigns.id, s.attributions.campaignId))
    .leftJoin(s.ads, eq(s.ads.id, s.attributions.adId))
    .where(
      and(
        eq(s.attributions.organizationId, session.org.id),
        eq(s.attributions.contactId, row.contact.id),
      ),
    )
    .orderBy(asc(s.attributions.createdAt))
    .limit(5);

  const [referralRow] = await tx
    .select({ referral: sql<Record<string, unknown> | null>`${s.messages.raw} -> 'referral'` })
    .from(s.messages)
    .where(and(eq(s.messages.conversationId, conversationId), sql`${s.messages.raw} ? 'referral'`))
    .orderBy(asc(s.messages.createdAt))
    .limit(1);

  return {
    ...row,
    opportunity: opportunity ?? null,
    tagIds: tagRows.map((t) => t.id),
    attributions: attributionRows,
    referral: referralRow?.referral ?? null,
  };
}

export type ConversationDetail = NonNullable<Awaited<ReturnType<typeof getConversationDetail>>>;

const senderProfile = aliasedTable(s.profiles, "sender_profile");
const senderMembership = aliasedTable(s.memberships, "sender_membership");

export const MESSAGE_PAGE = 200;

export async function listMessages(tx: Tx, session: Session, conversationId: string) {
  const rows = await tx
    .select({
      id: s.messages.id,
      direction: s.messages.direction,
      senderType: s.messages.senderType,
      senderName: senderProfile.fullName,
      type: s.messages.type,
      body: s.messages.body,
      hasMedia: sql<boolean>`(${s.messages.mediaPath} is not null or ${s.messages.mediaId} is not null)`,
      mediaReady: sql<boolean>`${s.messages.mediaPath} is not null`,
      mediaMime: s.messages.mediaMime,
      mediaFilename: s.messages.mediaFilename,
      templateName: s.messages.templateName,
      waMessageId: s.messages.waMessageId,
      replyToWaMessageId: s.messages.replyToWaMessageId,
      isInternalNote: s.messages.isInternalNote,
      status: s.messages.status,
      error: s.messages.error,
      createdAt: s.messages.createdAt,
    })
    .from(s.messages)
    .leftJoin(senderMembership, eq(senderMembership.id, s.messages.senderMembershipId))
    .leftJoin(senderProfile, eq(senderProfile.id, senderMembership.userId))
    .where(
      and(
        eq(s.messages.conversationId, conversationId),
        eq(s.messages.organizationId, session.org.id),
      ),
    )
    .orderBy(desc(s.messages.createdAt), desc(s.messages.id))
    .limit(MESSAGE_PAGE);
  return rows.reverse();
}

export type ChatMessage = Awaited<ReturnType<typeof listMessages>>[number];

/** Catálogos para filtros, compositor y ficha del lead. */
export async function getInboxCatalogs(tx: Tx, session: Session, accountId: string | null) {
  const [stages, tags, quickReplies, templates, assignees] = await Promise.all([
    tx
      .select({ id: s.stages.id, name: s.stages.name })
      .from(s.stages)
      .innerJoin(s.pipelines, eq(s.pipelines.id, s.stages.pipelineId))
      .where(and(eq(s.stages.organizationId, session.org.id), eq(s.pipelines.isDefault, true)))
      .orderBy(asc(s.stages.position)),
    tx
      .select({ id: s.tags.id, name: s.tags.name, color: s.tags.color })
      .from(s.tags)
      .where(eq(s.tags.organizationId, session.org.id))
      .orderBy(asc(s.tags.name)),
    tx
      .select({
        id: s.quickReplies.id,
        shortcut: s.quickReplies.shortcut,
        title: s.quickReplies.title,
        body: s.quickReplies.body,
      })
      .from(s.quickReplies)
      .where(eq(s.quickReplies.organizationId, session.org.id))
      .orderBy(asc(s.quickReplies.shortcut)),
    accountId
      ? tx
          .select({
            id: s.whatsappTemplates.id,
            name: s.whatsappTemplates.name,
            language: s.whatsappTemplates.language,
            category: s.whatsappTemplates.category,
            status: s.whatsappTemplates.status,
            components: s.whatsappTemplates.components,
          })
          .from(s.whatsappTemplates)
          .where(
            and(
              eq(s.whatsappTemplates.organizationId, session.org.id),
              eq(s.whatsappTemplates.whatsappAccountId, accountId),
            ),
          )
          .orderBy(asc(s.whatsappTemplates.name))
      : Promise.resolve([]),
    tx
      .select({
        id: s.memberships.id,
        name: s.profiles.fullName,
        email: s.profiles.email,
        role: s.memberships.role,
      })
      .from(s.memberships)
      .innerJoin(s.profiles, eq(s.profiles.id, s.memberships.userId))
      .where(
        and(
          eq(s.memberships.organizationId, session.org.id),
          eq(s.memberships.isActive, true),
          inArray(s.memberships.role, ["agent", "manager", "admin"]),
        ),
      )
      .orderBy(asc(s.profiles.fullName)),
  ]);
  return { stages, tags, quickReplies, templates, assignees };
}

export type InboxCatalogs = Awaited<ReturnType<typeof getInboxCatalogs>>;
