import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import { money, pk, timestamps, tstz } from "./_helpers";
import { attributions, contacts } from "./crm";
import { automationAction, automationTrigger, leadTemperature, stageKind } from "./enums";
import { conversations } from "./inbox";
import { memberships, organizations } from "./tenancy";

const orgId = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

export const pipelines = pgTable(
  "pipelines",
  {
    id: pk(),
    organizationId: orgId(),
    name: text("name").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("pipelines_org_idx").on(t.organizationId)],
);

export const stages = pgTable(
  "stages",
  {
    id: pk(),
    organizationId: orgId(),
    pipelineId: uuid("pipeline_id")
      .notNull()
      .references(() => pipelines.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    /** Probabilidad por defecto (0-100) de las oportunidades en esta etapa. */
    probability: smallint("probability").notNull().default(0),
    kind: stageKind("kind").notNull().default("open"),
    color: text("color").notNull().default("gray"),
    ...timestamps,
  },
  (t) => [
    index("stages_pipeline_idx").on(t.pipelineId, t.position),
    check("stages_probability_range", sql`${t.probability} between 0 and 100`),
  ],
);

export const lostReasons = pgTable(
  "lost_reasons",
  {
    id: pk(),
    organizationId: orgId(),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [uniqueIndex("lost_reasons_org_name_uq").on(t.organizationId, t.name)],
);

/** Oportunidad / lead en el pipeline. La calificación de la IA vive aquí. */
export const opportunities = pgTable(
  "opportunities",
  {
    id: pk(),
    organizationId: orgId(),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    pipelineId: uuid("pipeline_id")
      .notNull()
      .references(() => pipelines.id, { onDelete: "restrict" }),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => stages.id, { onDelete: "restrict" }),
    ownerMembershipId: uuid("owner_membership_id").references(() => memberships.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    amount: money("amount").notNull().default(0),
    currency: text("currency").notNull().default("MXN"),
    probability: smallint("probability"),
    expectedCloseDate: date("expected_close_date", { mode: "string" }),
    lostReasonId: uuid("lost_reason_id").references(() => lostReasons.id, {
      onDelete: "set null",
    }),
    lostNote: text("lost_note"),
    wonAt: tstz("won_at"),
    lostAt: tstz("lost_at"),
    stageChangedAt: tstz("stage_changed_at").notNull().defaultNow(),
    // Calificación (IA o manual)
    score: smallint("score"),
    temperature: leadTemperature("temperature"),
    qualification: jsonb("qualification").$type<Record<string, unknown>>().notNull().default({}),
    qualifiedAt: tstz("qualified_at"),
    aiSummary: text("ai_summary"),
    attributionId: uuid("attribution_id").references(() => attributions.id, {
      onDelete: "set null",
    }),
    customFields: jsonb("custom_fields").$type<Record<string, unknown>>().notNull().default({}),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index("opportunities_org_stage_idx").on(t.organizationId, t.pipelineId, t.stageId),
    index("opportunities_org_owner_idx").on(t.organizationId, t.ownerMembershipId),
    index("opportunities_contact_idx").on(t.contactId),
    index("opportunities_org_created_idx").on(t.organizationId, t.createdAt),
    check("opportunities_score_range", sql`${t.score} is null or ${t.score} between 0 and 100`),
    check(
      "opportunities_probability_range",
      sql`${t.probability} is null or ${t.probability} between 0 and 100`,
    ),
  ],
);

export const opportunityStageHistory = pgTable(
  "opportunity_stage_history",
  {
    id: pk(),
    organizationId: orgId(),
    opportunityId: uuid("opportunity_id")
      .notNull()
      .references(() => opportunities.id, { onDelete: "cascade" }),
    fromStageId: uuid("from_stage_id").references(() => stages.id, { onDelete: "set null" }),
    toStageId: uuid("to_stage_id")
      .notNull()
      .references(() => stages.id, { onDelete: "cascade" }),
    changedByUserId: uuid("changed_by_user_id"),
    changedAt: tstz("changed_at").notNull().defaultNow(),
  },
  (t) => [
    index("stage_history_opp_idx").on(t.opportunityId, t.changedAt),
    index("stage_history_org_to_idx").on(t.organizationId, t.toStageId, t.changedAt),
  ],
);

/** Venta cerrada (una oportunidad ganada puede tener una o más ventas). */
export const sales = pgTable(
  "sales",
  {
    id: pk(),
    organizationId: orgId(),
    opportunityId: uuid("opportunity_id").references(() => opportunities.id, {
      onDelete: "set null",
    }),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    ownerMembershipId: uuid("owner_membership_id").references(() => memberships.id, {
      onDelete: "set null",
    }),
    amount: money("amount").notNull(),
    currency: text("currency").notNull().default("MXN"),
    soldAt: tstz("sold_at").notNull().defaultNow(),
    attributionId: uuid("attribution_id").references(() => attributions.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    ...timestamps,
  },
  (t) => [
    index("sales_org_sold_idx").on(t.organizationId, t.soldAt),
    index("sales_org_owner_idx").on(t.organizationId, t.ownerMembershipId, t.soldAt),
  ],
);

export const stageAutomations = pgTable(
  "stage_automations",
  {
    id: pk(),
    organizationId: orgId(),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => stages.id, { onDelete: "cascade" }),
    trigger: automationTrigger("trigger").notNull().default("on_enter"),
    action: automationAction("action").notNull(),
    /** Ej. create_task: { title, due_in_hours, assignee: "owner" }. */
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("stage_automations_stage_idx").on(t.stageId)],
);
