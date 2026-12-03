import { date, index, integer, jsonb, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";

import { money, pk, timestamps, tstz } from "./_helpers";
import { adSets, ads, campaigns } from "./crm";
import { adPlatform, conversionStatus, spendSource } from "./enums";
import { opportunities, sales } from "./sales";
import { organizations } from "./tenancy";

const orgId = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** Gasto diario por campaña / conjunto / anuncio (manual, CSV o API). */
export const adSpend = pgTable(
  "ad_spend",
  {
    id: pk(),
    organizationId: orgId(),
    /** Día en la zona horaria de la organización. */
    date: date("date", { mode: "string" }).notNull(),
    platform: adPlatform("platform").notNull(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    adSetId: uuid("ad_set_id").references(() => adSets.id, { onDelete: "cascade" }),
    adId: uuid("ad_id").references(() => ads.id, { onDelete: "cascade" }),
    spend: money("spend").notNull(),
    currency: text("currency").notNull().default("MXN"),
    impressions: integer("impressions"),
    clicks: integer("clicks"),
    source: spendSource("source").notNull().default("manual"),
    ...timestamps,
  },
  (t) => [
    // NULLS NOT DISTINCT: un solo registro por día/campaña aunque adset/ad sean null.
    unique("ad_spend_daily_uq")
      .on(t.organizationId, t.date, t.platform, t.campaignId, t.adSetId, t.adId)
      .nullsNotDistinct(),
    index("ad_spend_org_date_idx").on(t.organizationId, t.date),
  ],
);

/** Conversiones devueltas a Meta CAPI / Google offline / TikTok Events (Fase 8). */
export const conversionEvents = pgTable(
  "conversion_events",
  {
    id: pk(),
    organizationId: orgId(),
    platform: adPlatform("platform").notNull(),
    eventName: text("event_name").notNull(),
    saleId: uuid("sale_id").references(() => sales.id, { onDelete: "cascade" }),
    opportunityId: uuid("opportunity_id").references(() => opportunities.id, {
      onDelete: "cascade",
    }),
    status: conversionStatus("status").notNull().default("pending"),
    payload: jsonb("payload").notNull(),
    response: jsonb("response"),
    attempts: integer("attempts").notNull().default(0),
    sentAt: tstz("sent_at"),
    ...timestamps,
  },
  (t) => [index("conversion_events_org_status_idx").on(t.organizationId, t.status)],
);
