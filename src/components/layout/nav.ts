import {
  BarChart3,
  CheckSquare,
  Home,
  KanbanSquare,
  MessageCircle,
  Settings,
  Target,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import type { Permission } from "@/server/auth/permissions";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  permission?: Permission;
};

/** Navegación principal. Cada ítem se oculta si el rol no tiene el permiso. */
export const MAIN_NAV: NavItem[] = [
  { href: "/", label: "Inicio", icon: Home },
  { href: "/inbox", label: "Inbox", icon: MessageCircle, permission: "inbox.view" },
  { href: "/contacts", label: "Contactos", icon: Users, permission: "contacts.view" },
  { href: "/pipeline", label: "Pipeline", icon: KanbanSquare, permission: "pipeline.view" },
  { href: "/analytics", label: "Analítica", icon: BarChart3, permission: "analytics.view" },
  { href: "/tasks", label: "Tareas", icon: CheckSquare, permission: "tasks.view" },
  { href: "/team", label: "Equipo", icon: UsersRound, permission: "team.view" },
  { href: "/goals", label: "Metas", icon: Target, permission: "goals.view" },
  { href: "/settings", label: "Configuración", icon: Settings, permission: "settings.view" },
];

export const SETTINGS_NAV: { href: string; label: string; permission: Permission }[] = [
  { href: "/settings/users", label: "Usuarios y roles", permission: "settings.users" },
  { href: "/settings/whatsapp", label: "WhatsApp", permission: "settings.whatsapp" },
  { href: "/settings/ai", label: "Agente de IA", permission: "settings.ai" },
  { href: "/settings/pipelines", label: "Pipelines", permission: "settings.pipelines" },
  { href: "/settings/fields", label: "Campos personalizados", permission: "settings.fields" },
  { href: "/settings/campaigns", label: "Campañas y fuentes", permission: "settings.campaigns" },
];
