import { pgEnum } from "drizzle-orm/pg-core";

export const memberRole = pgEnum("member_role", ["admin", "manager", "agent", "marketing"]);
export const actorType = pgEnum("actor_type", ["user", "ai", "system"]);

// WhatsApp / inbox
export const waAccountStatus = pgEnum("wa_account_status", [
  "pending",
  "connected",
  "disconnected",
  "error",
]);
export const templateStatus = pgEnum("template_status", [
  "approved",
  "pending",
  "rejected",
  "paused",
  "disabled",
]);
export const templateCategory = pgEnum("template_category", [
  "marketing",
  "utility",
  "authentication",
]);
export const optInStatus = pgEnum("opt_in_status", ["unknown", "opted_in", "opted_out"]);
export const conversationStatus = pgEnum("conversation_status", ["open", "snoozed", "closed"]);
export const conversationHandler = pgEnum("conversation_handler", ["ai", "human", "none"]);
export const messageDirection = pgEnum("message_direction", ["inbound", "outbound"]);
export const messageSender = pgEnum("message_sender", ["contact", "ai", "user", "system"]);
export const messageType = pgEnum("message_type", [
  "text",
  "image",
  "audio",
  "video",
  "document",
  "sticker",
  "location",
  "contacts",
  "interactive",
  "button",
  "reaction",
  "template",
  "unsupported",
]);
export const messageStatus = pgEnum("message_status", [
  "received",
  "queued",
  "sent",
  "delivered",
  "read",
  "failed",
]);

// Atribución
export const adPlatform = pgEnum("ad_platform", ["meta", "google", "tiktok", "organic", "other"]);
export const attributionMethod = pgEnum("attribution_method", [
  "ctwa_referral",
  "tracking_code",
  "manual",
  "none",
]);
export const touchType = pgEnum("touch_type", ["first", "last", "other"]);

// Ventas
export const stageKind = pgEnum("stage_kind", ["open", "won", "lost"]);
export const leadTemperature = pgEnum("lead_temperature", ["cold", "warm", "hot"]);
export const automationTrigger = pgEnum("automation_trigger", ["on_enter", "on_exit"]);
export const automationAction = pgEnum("automation_action", [
  "create_task",
  "notify",
  "send_template",
]);
export const customFieldEntity = pgEnum("custom_field_entity", ["contact", "opportunity"]);
export const customFieldType = pgEnum("custom_field_type", [
  "text",
  "number",
  "date",
  "select",
  "multiselect",
  "boolean",
]);

// IA y asignación
export const aiMode = pgEnum("ai_mode", ["autonomous", "suggest"]);
export const aiDecision = pgEnum("ai_decision", ["reply", "suggest", "handoff", "noop", "error"]);
export const suggestionStatus = pgEnum("suggestion_status", [
  "pending",
  "approved",
  "edited",
  "rejected",
  "expired",
]);
export const kbCategory = pgEnum("kb_category", [
  "product",
  "price",
  "faq",
  "hours",
  "zone",
  "policy",
  "other",
]);
export const assignmentStrategy = pgEnum("assignment_strategy", [
  "round_robin",
  "least_loaded",
  "rules",
]);
export const assignedBy = pgEnum("assigned_by", ["ai", "user", "rule", "system"]);

// Gasto y conversiones
export const spendSource = pgEnum("spend_source", ["manual", "csv", "api"]);
export const conversionStatus = pgEnum("conversion_status", [
  "pending",
  "sent",
  "failed",
  "skipped",
]);

// Tareas y metas
export const taskStatus = pgEnum("task_status", [
  "todo",
  "in_progress",
  "blocked",
  "done",
  "cancelled",
]);
export const taskPriority = pgEnum("task_priority", ["low", "normal", "high", "urgent"]);
export const taskSource = pgEnum("task_source", ["manual", "automation", "recurrence", "ai"]);
export const goalScope = pgEnum("goal_scope", ["person", "team", "org"]);
export const goalMetric = pgEnum("goal_metric", [
  "sales_amount",
  "sales_count",
  "leads_handled",
  "qualified_leads",
  "calls",
  "custom",
]);
export const goalTracking = pgEnum("goal_tracking", ["auto", "manual"]);
export const progressSource = pgEnum("progress_source", ["auto", "manual"]);
