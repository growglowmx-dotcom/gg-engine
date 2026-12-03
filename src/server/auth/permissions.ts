/**
 * Matriz rol → permisos para la UI (qué se muestra y qué rutas se protegen en el servidor).
 * Refleja las políticas RLS de drizzle/0001_security.sql: si cambias una, cambia la otra
 * y su test en tests/rls/. La BD siempre tiene la última palabra.
 */

export const ROLES = ["admin", "manager", "agent", "marketing"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrador",
  manager: "Gerente de ventas",
  agent: "Asesor",
  marketing: "Marketing",
};

export type OrgFlags = {
  marketingCanViewConversations: boolean;
};

export type Permission =
  | "inbox.view"
  | "contacts.view"
  | "contacts.import"
  | "contacts.export"
  | "pipeline.view"
  | "analytics.view"
  | "analytics.team"
  | "tasks.view"
  | "team.view"
  | "goals.view"
  | "goals.manage"
  | "leads.reassign"
  | "settings.view"
  | "settings.users"
  | "settings.whatsapp"
  | "settings.ai"
  | "settings.pipelines"
  | "settings.fields"
  | "settings.campaigns";

const BASE: Record<Permission, readonly Role[]> = {
  "inbox.view": ["admin", "manager", "agent"],
  "contacts.view": ["admin", "manager", "agent"],
  "contacts.import": ["admin", "manager"],
  "contacts.export": ["admin", "manager"],
  "pipeline.view": ["admin", "manager", "agent"],
  "analytics.view": ["admin", "manager", "marketing"],
  "analytics.team": ["admin", "manager"],
  "tasks.view": ["admin", "manager", "agent", "marketing"],
  "team.view": ["admin", "manager"],
  "goals.view": ["admin", "manager", "agent", "marketing"],
  "goals.manage": ["admin", "manager"],
  "leads.reassign": ["admin", "manager"],
  "settings.view": ["admin", "manager", "marketing"],
  "settings.users": ["admin"],
  "settings.whatsapp": ["admin"],
  "settings.ai": ["admin"],
  "settings.pipelines": ["admin", "manager"],
  "settings.fields": ["admin"],
  "settings.campaigns": ["admin", "manager", "marketing"],
};

/** Permisos que marketing obtiene solo si la organización lo habilita. */
const MARKETING_CONVERSATION_PERMS: Permission[] = ["inbox.view", "contacts.view"];

export function can(role: Role, permission: Permission, flags?: Partial<OrgFlags>): boolean {
  if (BASE[permission].includes(role)) return true;
  if (
    role === "marketing" &&
    flags?.marketingCanViewConversations &&
    MARKETING_CONVERSATION_PERMS.includes(permission)
  ) {
    return true;
  }
  return false;
}

export function permissionsFor(role: Role, flags?: Partial<OrgFlags>): Set<Permission> {
  return new Set((Object.keys(BASE) as Permission[]).filter((p) => can(role, p, flags)));
}
