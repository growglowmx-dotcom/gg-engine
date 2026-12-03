import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uuid,
  numeric,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";

import { pk, timestamps, tstz } from "./_helpers";
import { contacts, tags } from "./crm";
import {
  goalMetric,
  goalScope,
  goalTracking,
  progressSource,
  taskPriority,
  taskSource,
  taskStatus,
} from "./enums";
import { conversations } from "./inbox";
import { opportunities } from "./sales";
import { memberships, organizations, teams } from "./tenancy";

const orgId = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });

/** Espacio / proyecto (nivel superior, tipo ClickUp "Space"). */
export const projects = pgTable(
  "projects",
  {
    id: pk(),
    organizationId: orgId(),
    name: text("name").notNull(),
    description: text("description"),
    color: text("color").notNull().default("emerald"),
    /** Compartido: todo el equipo ve sus tareas. Si no, solo responsables + gerentes. */
    isShared: boolean("is_shared").notNull().default(true),
    position: integer("position").notNull().default(0),
    archivedAt: tstz("archived_at"),
    ...timestamps,
  },
  (t) => [index("projects_org_idx").on(t.organizationId)],
);

export const taskLists = pgTable(
  "task_lists",
  {
    id: pk(),
    organizationId: orgId(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("task_lists_project_idx").on(t.projectId)],
);

/** Tarea. Las subtareas son tareas con parent_task_id (mismos estados, vistas y asignación). */
export const tasks = pgTable(
  "tasks",
  {
    id: pk(),
    organizationId: orgId(),
    listId: uuid("list_id").references(() => taskLists.id, { onDelete: "cascade" }),
    parentTaskId: uuid("parent_task_id").references((): AnyPgColumn => tasks.id, {
      onDelete: "cascade",
    }),
    title: text("title").notNull(),
    description: text("description"),
    status: taskStatus("status").notNull().default("todo"),
    priority: taskPriority("priority").notNull().default("normal"),
    startAt: tstz("start_at"),
    dueAt: tstz("due_at"),
    completedAt: tstz("completed_at"),
    position: integer("position").notNull().default(0),
    /** RRULE (RFC 5545), ej. "FREQ=WEEKLY;BYDAY=MO". */
    recurrenceRule: text("recurrence_rule"),
    recurrenceParentId: uuid("recurrence_parent_id").references((): AnyPgColumn => tasks.id, {
      onDelete: "set null",
    }),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    opportunityId: uuid("opportunity_id").references(() => opportunities.id, {
      onDelete: "set null",
    }),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    source: taskSource("source").notNull().default("manual"),
    createdByUserId: uuid("created_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (t) => [
    index("tasks_org_list_idx").on(t.organizationId, t.listId, t.position),
    index("tasks_org_due_idx").on(t.organizationId, t.dueAt),
    index("tasks_parent_idx").on(t.parentTaskId),
    index("tasks_opportunity_idx").on(t.opportunityId),
  ],
);

export const taskAssignees = pgTable(
  "task_assignees",
  {
    organizationId: orgId(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.taskId, t.membershipId] }),
    index("task_assignees_membership_idx").on(t.membershipId),
  ],
);

export const taskComments = pgTable(
  "task_comments",
  {
    id: pk(),
    organizationId: orgId(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    authorUserId: uuid("author_user_id").references(() => authUsers.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    ...timestamps,
  },
  (t) => [index("task_comments_task_idx").on(t.taskId, t.createdAt)],
);

export const taskAttachments = pgTable(
  "task_attachments",
  {
    id: pk(),
    organizationId: orgId(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    storagePath: text("storage_path").notNull(),
    filename: text("filename").notNull(),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes"),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [index("task_attachments_task_idx").on(t.taskId)],
);

export const taskChecklistItems = pgTable(
  "task_checklist_items",
  {
    id: pk(),
    organizationId: orgId(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    isDone: boolean("is_done").notNull().default(false),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("task_checklist_task_idx").on(t.taskId)],
);

export const taskTags = pgTable(
  "task_tags",
  {
    organizationId: orgId(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.tagId] })],
);

export const goals = pgTable(
  "goals",
  {
    id: pk(),
    organizationId: orgId(),
    name: text("name").notNull(),
    scope: goalScope("scope").notNull(),
    membershipId: uuid("membership_id").references(() => memberships.id, { onDelete: "cascade" }),
    teamId: uuid("team_id").references(() => teams.id, { onDelete: "cascade" }),
    metric: goalMetric("metric").notNull(),
    target: numeric("target", { precision: 14, scale: 2, mode: "number" }).notNull(),
    unit: text("unit"),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    tracking: goalTracking("tracking").notNull().default("auto"),
    ...timestamps,
  },
  (t) => [
    index("goals_org_period_idx").on(t.organizationId, t.periodStart, t.periodEnd),
    index("goals_membership_idx").on(t.membershipId),
  ],
);

export const goalProgress = pgTable(
  "goal_progress",
  {
    id: pk(),
    organizationId: orgId(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goals.id, { onDelete: "cascade" }),
    value: numeric("value", { precision: 14, scale: 2, mode: "number" }).notNull(),
    source: progressSource("source").notNull().default("manual"),
    note: text("note"),
    recordedByUserId: uuid("recorded_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    recordedAt: tstz("recorded_at").notNull().defaultNow(),
  },
  (t) => [index("goal_progress_goal_idx").on(t.goalId, t.recordedAt)],
);
