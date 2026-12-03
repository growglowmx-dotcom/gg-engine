import { boolean, index, integer, jsonb, pgTable, smallint, text, uuid } from "drizzle-orm/pg-core";

import { pk, timestamps, tstz } from "./_helpers";
import {
  aiDecision,
  aiMode,
  assignedBy,
  assignmentStrategy,
  kbCategory,
  leadTemperature,
  suggestionStatus,
} from "./enums";
import { conversations, messages } from "./inbox";
import { opportunities } from "./sales";
import { memberships, organizations, teams } from "./tenancy";

const orgId = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

export type QualificationField = {
  key: string;
  label: string;
  /** Pregunta sugerida que la IA adapta a su tono. */
  question: string;
  type: "text" | "number" | "select" | "boolean";
  options?: string[];
  weight: number;
  required: boolean;
};

export type HandoffRules = {
  onQualified: boolean;
  onHumanRequest: boolean;
  onNegativeSentiment: boolean;
  onOutOfScope: boolean;
  maxAiMessages: number | null;
};

export const aiAgents = pgTable(
  "ai_agents",
  {
    id: pk(),
    organizationId: orgId(),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    mode: aiMode("mode").notNull().default("autonomous"),
    tone: text("tone").notNull().default("Cálido, profesional y breve. Tutea al cliente."),
    systemPrompt: text("system_prompt").notNull().default(""),
    /** Si es null se usa ANTHROPIC_MODEL. */
    modelOverride: text("model_override"),
    qualificationFields: jsonb("qualification_fields")
      .$type<QualificationField[]>()
      .notNull()
      .default([]),
    handoffRules: jsonb("handoff_rules").$type<HandoffRules>().notNull(),
    /** Umbrales de temperatura: score >= hot → caliente, >= warm → tibio. */
    scoreThresholds: jsonb("score_thresholds")
      .$type<{ warm: number; hot: number }>()
      .notNull()
      .default({ warm: 40, hot: 70 }),
    ...timestamps,
  },
  (t) => [index("ai_agents_org_idx").on(t.organizationId)],
);

export const knowledgeBaseEntries = pgTable(
  "knowledge_base_entries",
  {
    id: pk(),
    organizationId: orgId(),
    agentId: uuid("agent_id").references(() => aiAgents.id, { onDelete: "cascade" }),
    category: kbCategory("category").notNull().default("faq"),
    title: text("title").notNull(),
    content: text("content").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("kb_org_agent_idx").on(t.organizationId, t.agentId)],
);

/** Log auditable de cada ejecución de la IA. */
export const aiRuns = pgTable(
  "ai_runs",
  {
    id: pk(),
    organizationId: orgId(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => aiAgents.id, { onDelete: "set null" }),
    triggerMessageId: uuid("trigger_message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    model: text("model").notNull(),
    decision: aiDecision("decision").notNull(),
    /** Por qué decidió lo que decidió (explicación breve generada por el modelo). */
    reasoning: text("reasoning"),
    extracted: jsonb("extracted").$type<Record<string, unknown>>(),
    score: smallint("score"),
    temperature: leadTemperature("temperature"),
    toolCalls: jsonb("tool_calls"),
    replyMessageId: uuid("reply_message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    cacheReadTokens: integer("cache_read_tokens"),
    latencyMs: integer("latency_ms"),
    error: text("error"),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("ai_runs_conversation_idx").on(t.conversationId, t.createdAt),
    index("ai_runs_org_created_idx").on(t.organizationId, t.createdAt),
  ],
);

/** Modo "solo sugerencias": la IA propone y el asesor aprueba. */
export const aiSuggestions = pgTable(
  "ai_suggestions",
  {
    id: pk(),
    organizationId: orgId(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => aiRuns.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    status: suggestionStatus("status").notNull().default("pending"),
    finalBody: text("final_body"),
    reviewedByMembershipId: uuid("reviewed_by_membership_id").references(() => memberships.id, {
      onDelete: "set null",
    }),
    reviewedAt: tstz("reviewed_at"),
    ...timestamps,
  },
  (t) => [index("ai_suggestions_conversation_idx").on(t.conversationId, t.status)],
);

export type AssignmentConditions = {
  products?: string[];
  zones?: string[];
  languages?: string[];
  platforms?: string[];
  minScore?: number;
};

export const assignmentRules = pgTable(
  "assignment_rules",
  {
    id: pk(),
    organizationId: orgId(),
    name: text("name").notNull(),
    priority: integer("priority").notNull().default(100),
    strategy: assignmentStrategy("strategy").notNull().default("round_robin"),
    conditions: jsonb("conditions").$type<AssignmentConditions>().notNull().default({}),
    /** Pool de candidatos: memberships explícitos o un equipo. */
    poolMembershipIds: uuid("pool_membership_ids").array(),
    poolTeamId: uuid("pool_team_id").references(() => teams.id, { onDelete: "set null" }),
    respectWorkingHours: boolean("respect_working_hours").notNull().default(true),
    /** Estado mutable (ej. cursor del round-robin). */
    state: jsonb("state").$type<{ lastMembershipId?: string }>().notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("assignment_rules_org_priority_idx").on(t.organizationId, t.priority)],
);

/** Historial de asignaciones (quién tuvo el lead, cuándo y por qué). */
export const assignments = pgTable(
  "assignments",
  {
    id: pk(),
    organizationId: orgId(),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "cascade",
    }),
    opportunityId: uuid("opportunity_id").references(() => opportunities.id, {
      onDelete: "cascade",
    }),
    assignedMembershipId: uuid("assigned_membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    assignedBy: assignedBy("assigned_by").notNull(),
    assignedByUserId: uuid("assigned_by_user_id"),
    ruleId: uuid("rule_id").references(() => assignmentRules.id, { onDelete: "set null" }),
    reason: text("reason"),
    startedAt: tstz("started_at").notNull().defaultNow(),
    endedAt: tstz("ended_at"),
  },
  (t) => [
    index("assignments_org_member_idx").on(t.organizationId, t.assignedMembershipId, t.startedAt),
    index("assignments_conversation_idx").on(t.conversationId),
  ],
);
