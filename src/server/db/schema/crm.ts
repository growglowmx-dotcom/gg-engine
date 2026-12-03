import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

import { pk, timestamps, tstz } from "./_helpers";
import {
  adPlatform,
  attributionMethod,
  customFieldEntity,
  customFieldType,
  optInStatus,
  touchType,
} from "./enums";
import { conversations, whatsappAccounts } from "./inbox";
import { memberships, organizations } from "./tenancy";

const orgId = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

// ── Etiquetas y campos personalizados ───────────────────────────────────────

export const tags = pgTable(
  "tags",
  {
    id: pk(),
    organizationId: orgId(),
    name: text("name").notNull(),
    color: text("color").notNull().default("gray"),
    ...timestamps,
  },
  (t) => [uniqueIndex("tags_org_name_uq").on(t.organizationId, t.name)],
);

export const customFieldDefinitions = pgTable(
  "custom_field_definitions",
  {
    id: pk(),
    organizationId: orgId(),
    entity: customFieldEntity("entity").notNull(),
    key: text("key").notNull(),
    label: text("label").notNull(),
    type: customFieldType("type").notNull().default("text"),
    options: jsonb("options").$type<string[]>(),
    isRequired: boolean("is_required").notNull().default(false),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("custom_fields_org_entity_key_uq").on(t.organizationId, t.entity, t.key)],
);

// ── Contactos ───────────────────────────────────────────────────────────────

export const contacts = pgTable(
  "contacts",
  {
    id: pk(),
    organizationId: orgId(),
    /** Teléfono normalizado E.164 (+5216641234567 → +526641234567). Clave de deduplicación. */
    phoneE164: text("phone_e164").notNull(),
    /** wa_id tal como lo manda WhatsApp (puede diferir del E.164, ej. MX con "1"). */
    waId: text("wa_id"),
    name: text("name"),
    /** Nombre del perfil de WhatsApp (puede cambiar; `name` lo edita el equipo). */
    profileName: text("profile_name"),
    email: text("email"),
    city: text("city"),
    state: text("state"),
    language: text("language").default("es"),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().notNull().default({}),
    ownerMembershipId: uuid("owner_membership_id").references(() => memberships.id, {
      onDelete: "set null",
    }),
    optInStatus: optInStatus("opt_in_status").notNull().default("unknown"),
    optInAt: tstz("opt_in_at"),
    firstAttributionId: uuid("first_attribution_id").references(
      (): AnyPgColumn => attributions.id,
      { onDelete: "set null" },
    ),
    lastAttributionId: uuid("last_attribution_id").references((): AnyPgColumn => attributions.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("contacts_org_phone_uq").on(t.organizationId, t.phoneE164),
    index("contacts_org_owner_idx").on(t.organizationId, t.ownerMembershipId),
    index("contacts_org_created_idx").on(t.organizationId, t.createdAt),
  ],
);

export const contactTags = pgTable(
  "contact_tags",
  {
    organizationId: orgId(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.contactId, t.tagId] }),
    index("contact_tags_tag_idx").on(t.tagId),
  ],
);

// ── Campañas (jerarquía compartida por atribución, gasto y ROI) ─────────────

export const campaigns = pgTable(
  "campaigns",
  {
    id: pk(),
    organizationId: orgId(),
    platform: adPlatform("platform").notNull(),
    /** ID de la campaña en la plataforma (null si se creó a mano). */
    externalId: text("external_id"),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("campaigns_org_platform_ext_uq").on(t.organizationId, t.platform, t.externalId),
    index("campaigns_org_platform_idx").on(t.organizationId, t.platform),
  ],
);

export const adSets = pgTable(
  "ad_sets",
  {
    id: pk(),
    organizationId: orgId(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    externalId: text("external_id"),
    name: text("name").notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("ad_sets_campaign_ext_uq").on(t.campaignId, t.externalId),
    index("ad_sets_org_idx").on(t.organizationId),
  ],
);

export const ads = pgTable(
  "ads",
  {
    id: pk(),
    organizationId: orgId(),
    adSetId: uuid("ad_set_id")
      .notNull()
      .references(() => adSets.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    /** Para Meta CTWA es el `source_id` del referral. */
    externalId: text("external_id"),
    name: text("name").notNull(),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("ads_adset_ext_uq").on(t.adSetId, t.externalId),
    index("ads_org_ext_idx").on(t.organizationId, t.externalId),
  ],
);

// ── Links rastreables (Google / TikTok / otros) ─────────────────────────────

export const trackingLinks = pgTable(
  "tracking_links",
  {
    id: pk(),
    organizationId: orgId(),
    /** Slug público: /l/{slug}. */
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    platform: adPlatform("platform").notNull(),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    adSetId: uuid("ad_set_id").references(() => adSets.id, { onDelete: "set null" }),
    adId: uuid("ad_id").references(() => ads.id, { onDelete: "set null" }),
    whatsappAccountId: uuid("whatsapp_account_id").references(() => whatsappAccounts.id, {
      onDelete: "set null",
    }),
    /** Texto prellenado; `{code}` se reemplaza por el código del clic. */
    prefillTemplate: text("prefill_template").notNull().default("Hola, quiero información #{code}"),
    defaultUtm: jsonb("default_utm").$type<Record<string, string>>().notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("tracking_links_org_idx").on(t.organizationId)],
);

export const trackingClicks = pgTable(
  "tracking_clicks",
  {
    id: pk(),
    organizationId: orgId(),
    linkId: uuid("link_id")
      .notNull()
      .references(() => trackingLinks.id, { onDelete: "cascade" }),
    /** Código corto único por clic (ej. "G7K2") que viaja en el mensaje prellenado. */
    refCode: text("ref_code").notNull(),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    utmTerm: text("utm_term"),
    gclid: text("gclid"),
    gbraid: text("gbraid"),
    wbraid: text("wbraid"),
    ttclid: text("ttclid"),
    fbclid: text("fbclid"),
    referrer: text("referrer"),
    ipHash: text("ip_hash"),
    userAgent: text("user_agent"),
    clickedAt: tstz("clicked_at").notNull().defaultNow(),
    matchedContactId: uuid("matched_contact_id").references(() => contacts.id, {
      onDelete: "set null",
    }),
    matchedAt: tstz("matched_at"),
  },
  (t) => [
    uniqueIndex("tracking_clicks_org_code_uq").on(t.organizationId, t.refCode),
    index("tracking_clicks_link_idx").on(t.linkId, t.clickedAt),
  ],
);

// ── Atribución (un registro por "toque") ────────────────────────────────────

export const attributions = pgTable(
  "attributions",
  {
    id: pk(),
    organizationId: orgId(),
    contactId: uuid("contact_id")
      .notNull()
      .references((): AnyPgColumn => contacts.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references((): AnyPgColumn => conversations.id, {
      onDelete: "set null",
    }),
    touch: touchType("touch").notNull().default("other"),
    method: attributionMethod("method").notNull(),
    platform: adPlatform("platform").notNull(),
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    adSetId: uuid("ad_set_id").references(() => adSets.id, { onDelete: "set null" }),
    adId: uuid("ad_id").references(() => ads.id, { onDelete: "set null" }),
    trackingClickId: uuid("tracking_click_id").references(() => trackingClicks.id, {
      onDelete: "set null",
    }),
    // Datos crudos de Meta CTWA (objeto `referral`)
    sourceId: text("source_id"),
    sourceType: text("source_type"),
    sourceUrl: text("source_url"),
    headline: text("headline"),
    ctwaClid: text("ctwa_clid"),
    // Click IDs y UTM (links rastreables)
    gclid: text("gclid"),
    ttclid: text("ttclid"),
    fbclid: text("fbclid"),
    utmSource: text("utm_source"),
    utmMedium: text("utm_medium"),
    utmCampaign: text("utm_campaign"),
    utmContent: text("utm_content"),
    utmTerm: text("utm_term"),
    raw: jsonb("raw"),
    occurredAt: tstz("occurred_at").notNull().defaultNow(),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("attributions_org_contact_idx").on(t.organizationId, t.contactId),
    index("attributions_org_campaign_idx").on(t.organizationId, t.campaignId, t.occurredAt),
    index("attributions_org_ad_idx").on(t.organizationId, t.adId),
  ],
);
