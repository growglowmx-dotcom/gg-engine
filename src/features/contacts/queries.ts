import "server-only";

import { aliasedTable, and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";

import type { Session } from "@/server/auth/session";
import type { Tx } from "@/server/db/client";
import * as s from "@/server/db/schema";

export const CONTACT_SORTS = ["recent", "name", "last_message"] as const;
export type ContactSort = (typeof CONTACT_SORTS)[number];

export type ContactFilters = {
  q?: string | null;
  tag?: string | null;
  source?: string | null;
  owner?: string | null;
  optIn?: "opted_in" | "opted_out" | "unknown" | null;
  sort?: ContactSort;
};

const ownerProfile = aliasedTable(s.profiles, "owner_profile");
const ownerMembership = aliasedTable(s.memberships, "owner_membership");

function whereFor(session: Session, f: ContactFilters): SQL {
  const c = s.contacts;
  const where: SQL[] = [eq(c.organizationId, session.org.id)];
  const q = f.q?.trim();
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    const digits = q.replace(/\D/g, "");
    where.push(
      or(
        ilike(c.name, like),
        ilike(c.profileName, like),
        ilike(c.email, like),
        digits.length >= 3 ? ilike(c.phoneE164, `%${digits}%`) : undefined,
      )!,
    );
  }
  if (f.tag) {
    where.push(
      sql`exists (select 1 from ${s.contactTags} ct where ct.contact_id = ${c.id} and ct.tag_id = ${f.tag})`,
    );
  }
  if (f.source === "organic") {
    where.push(sql`not exists (select 1 from ${s.attributions} a where a.contact_id = ${c.id})`);
  } else if (f.source) {
    where.push(
      sql`exists (select 1 from ${s.attributions} a where a.contact_id = ${c.id} and a.platform::text = ${f.source})`,
    );
  }
  if (f.owner === "none") where.push(sql`${c.ownerMembershipId} is null`);
  else if (f.owner) where.push(eq(c.ownerMembershipId, f.owner));
  if (f.optIn) where.push(eq(c.optInStatus, f.optIn));
  return and(...where)!;
}

const lastMessageAt = sql<Date | null>`(select max(cv.last_message_at) from ${s.conversations} cv where cv.contact_id = ${s.contacts.id})`;

export async function listContacts(
  tx: Tx,
  session: Session,
  f: ContactFilters,
  page: { limit: number; offset: number },
) {
  const order =
    f.sort === "name"
      ? [
          sql`coalesce(${s.contacts.name}, ${s.contacts.profileName}) asc nulls last`,
          asc(s.contacts.id),
        ]
      : f.sort === "last_message"
        ? [sql`${lastMessageAt} desc nulls last`, desc(s.contacts.id)]
        : [desc(s.contacts.createdAt), desc(s.contacts.id)];

  const rows = await tx
    .select({
      id: s.contacts.id,
      name: s.contacts.name,
      profileName: s.contacts.profileName,
      phone: s.contacts.phoneE164,
      email: s.contacts.email,
      city: s.contacts.city,
      optInStatus: s.contacts.optInStatus,
      createdAt: s.contacts.createdAt,
      ownerName: ownerProfile.fullName,
      lastMessageAt: lastMessageAt.mapWith((v) => (v ? new Date(v as string) : null)),
      tags: sql<
        string[]
      >`coalesce((select array_agg(t.name order by t.name) from ${s.contactTags} ct join ${s.tags} t on t.id = ct.tag_id where ct.contact_id = ${s.contacts.id}), '{}')`,
      source: sql<
        string | null
      >`(select a.platform::text from ${s.attributions} a where a.contact_id = ${s.contacts.id} order by a.created_at asc limit 1)`,
    })
    .from(s.contacts)
    .leftJoin(ownerMembership, eq(ownerMembership.id, s.contacts.ownerMembershipId))
    .leftJoin(ownerProfile, eq(ownerProfile.id, ownerMembership.userId))
    .where(whereFor(session, f))
    .orderBy(...order)
    .limit(page.limit)
    .offset(page.offset);

  const [{ total } = { total: 0 }] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(s.contacts)
    .where(whereFor(session, f));

  return { rows, total };
}

export type ContactRow = Awaited<ReturnType<typeof listContacts>>["rows"][number];

export async function getContactFilterCatalogs(tx: Tx, session: Session) {
  const [tags, owners] = await Promise.all([
    tx
      .select({ id: s.tags.id, name: s.tags.name })
      .from(s.tags)
      .where(eq(s.tags.organizationId, session.org.id))
      .orderBy(asc(s.tags.name)),
    tx
      .select({ id: s.memberships.id, name: s.profiles.fullName, email: s.profiles.email })
      .from(s.memberships)
      .innerJoin(s.profiles, eq(s.profiles.id, s.memberships.userId))
      .where(
        and(eq(s.memberships.organizationId, session.org.id), eq(s.memberships.isActive, true)),
      )
      .orderBy(asc(s.profiles.fullName)),
  ]);
  return { tags, owners };
}

export async function getContactDetail(tx: Tx, session: Session, contactId: string) {
  const [contact] = await tx
    .select({
      id: s.contacts.id,
      name: s.contacts.name,
      profileName: s.contacts.profileName,
      phone: s.contacts.phoneE164,
      waId: s.contacts.waId,
      email: s.contacts.email,
      city: s.contacts.city,
      state: s.contacts.state,
      notes: s.contacts.notes,
      customFields: s.contacts.customFields,
      optInStatus: s.contacts.optInStatus,
      optInAt: s.contacts.optInAt,
      ownerMembershipId: s.contacts.ownerMembershipId,
      ownerName: ownerProfile.fullName,
      createdAt: s.contacts.createdAt,
    })
    .from(s.contacts)
    .leftJoin(ownerMembership, eq(ownerMembership.id, s.contacts.ownerMembershipId))
    .leftJoin(ownerProfile, eq(ownerProfile.id, ownerMembership.userId))
    .where(and(eq(s.contacts.id, contactId), eq(s.contacts.organizationId, session.org.id)));
  if (!contact) return null;

  const [fields, tagRows, allTags, conversations, opportunities, tasks, attributions] =
    await Promise.all([
      tx
        .select({
          key: s.customFieldDefinitions.key,
          label: s.customFieldDefinitions.label,
          type: s.customFieldDefinitions.type,
          options: s.customFieldDefinitions.options,
          isRequired: s.customFieldDefinitions.isRequired,
        })
        .from(s.customFieldDefinitions)
        .where(
          and(
            eq(s.customFieldDefinitions.organizationId, session.org.id),
            eq(s.customFieldDefinitions.entity, "contact"),
          ),
        )
        .orderBy(asc(s.customFieldDefinitions.position)),
      tx
        .select({ id: s.contactTags.tagId })
        .from(s.contactTags)
        .where(eq(s.contactTags.contactId, contactId)),
      tx
        .select({ id: s.tags.id, name: s.tags.name })
        .from(s.tags)
        .where(eq(s.tags.organizationId, session.org.id))
        .orderBy(asc(s.tags.name)),
      tx
        .select({
          id: s.conversations.id,
          status: s.conversations.status,
          handler: s.conversations.handler,
          lastMessageAt: s.conversations.lastMessageAt,
          lastMessagePreview: s.conversations.lastMessagePreview,
        })
        .from(s.conversations)
        .where(eq(s.conversations.contactId, contactId))
        .orderBy(sql`${s.conversations.lastMessageAt} desc nulls last`),
      tx
        .select({
          id: s.opportunities.id,
          title: s.opportunities.title,
          amount: s.opportunities.amount,
          currency: s.opportunities.currency,
          stageName: s.stages.name,
          stageKind: s.stages.kind,
          createdAt: s.opportunities.createdAt,
        })
        .from(s.opportunities)
        .innerJoin(s.stages, eq(s.stages.id, s.opportunities.stageId))
        .where(eq(s.opportunities.contactId, contactId))
        .orderBy(desc(s.opportunities.createdAt)),
      tx
        .select({
          id: s.tasks.id,
          title: s.tasks.title,
          status: s.tasks.status,
          dueAt: s.tasks.dueAt,
        })
        .from(s.tasks)
        .where(eq(s.tasks.contactId, contactId))
        .orderBy(sql`${s.tasks.dueAt} asc nulls last`)
        .limit(20),
      tx
        .select({
          touch: s.attributions.touch,
          platform: s.attributions.platform,
          method: s.attributions.method,
          headline: s.attributions.headline,
          utmSource: s.attributions.utmSource,
          createdAt: s.attributions.createdAt,
          campaign: s.campaigns.name,
          ad: s.ads.name,
        })
        .from(s.attributions)
        .leftJoin(s.campaigns, eq(s.campaigns.id, s.attributions.campaignId))
        .leftJoin(s.ads, eq(s.ads.id, s.attributions.adId))
        .where(eq(s.attributions.contactId, contactId))
        .orderBy(asc(s.attributions.createdAt)),
    ]);

  return {
    contact,
    fields,
    tagIds: tagRows.map((t) => t.id),
    allTags,
    conversations,
    opportunities,
    tasks,
    attributions,
  };
}

export type ContactDetail = NonNullable<Awaited<ReturnType<typeof getContactDetail>>>;
