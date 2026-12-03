import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";

import { pk, timestamps, tstz } from "./_helpers";
import { memberRole } from "./enums";

/** Configuración por organización (lo que no merece columna propia). */
export type OrganizationSettings = {
  /** Marketing puede leer conversaciones privadas. Default: false. */
  marketing_can_view_conversations?: boolean;
  /** Asesores ven conversaciones sin asignar (para "tomar" leads). Default: false. */
  agents_can_see_unassigned?: boolean;
  /** Horario laboral del negocio por defecto (si el asesor no tiene uno propio). */
  business_hours?: { weekday: number; start: string; end: string }[];
};

export const organizations = pgTable("organizations", {
  id: pk(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  timezone: text("timezone").notNull().default("America/Tijuana"),
  currency: text("currency").notNull().default("MXN"),
  locale: text("locale").notNull().default("es-MX"),
  defaultCountry: text("default_country").notNull().default("MX"),
  settings: jsonb("settings").$type<OrganizationSettings>().notNull().default({}),
  ...timestamps,
});

/** Perfil 1:1 con auth.users (lo crea un trigger al registrarse). */
export const profiles = pgTable("profiles", {
  id: uuid("id")
    .primaryKey()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  fullName: text("full_name"),
  email: text("email"),
  avatarUrl: text("avatar_url"),
  phone: text("phone"),
  ...timestamps,
});

/** Pertenencia de un usuario a una organización con un rol. */
export const memberships = pgTable(
  "memberships",
  {
    id: pk(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("agent"),
    isActive: boolean("is_active").notNull().default(true),
    /** Disponible para recibir leads (toggle del asesor). */
    isAvailable: boolean("is_available").notNull().default(true),
    maxOpenConversations: integer("max_open_conversations").notNull().default(25),
    languages: text("languages")
      .array()
      .notNull()
      .default(sql`'{es}'::text[]`),
    /** Productos / zonas que atiende (para reglas de asignación). */
    skills: jsonb("skills")
      .$type<{ products?: string[]; zones?: string[] }>()
      .notNull()
      .default({}),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("memberships_org_user_uq").on(t.organizationId, t.userId),
    index("memberships_user_idx").on(t.userId),
  ],
);

export const teams = pgTable(
  "teams",
  {
    id: pk(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    managerMembershipId: uuid("manager_membership_id").references(() => memberships.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (t) => [index("teams_org_idx").on(t.organizationId)],
);

export const teamMembers = pgTable(
  "team_members",
  {
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    teamId: uuid("team_id")
      .notNull()
      .references(() => teams.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    createdAt: tstz("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.membershipId] }),
    index("team_members_membership_idx").on(t.membershipId),
  ],
);

/** Horario laboral por asesor. weekday: 0=domingo … 6=sábado, en la TZ de la organización. */
export const workingHours = pgTable(
  "working_hours",
  {
    id: pk(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    weekday: smallint("weekday").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    ...timestamps,
  },
  (t) => [index("working_hours_membership_idx").on(t.organizationId, t.membershipId)],
);

export const invitations = pgTable(
  "invitations",
  {
    id: pk(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: memberRole("role").notNull().default("agent"),
    token: text("token").notNull().unique(),
    invitedBy: uuid("invited_by").references(() => authUsers.id, { onDelete: "set null" }),
    expiresAt: tstz("expires_at").notNull(),
    acceptedAt: tstz("accepted_at"),
    ...timestamps,
  },
  (t) => [index("invitations_org_email_idx").on(t.organizationId, t.email)],
);
