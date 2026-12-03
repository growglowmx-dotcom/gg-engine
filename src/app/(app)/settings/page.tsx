import { redirect } from "next/navigation";

import { SETTINGS_NAV } from "@/components/layout/nav";
import { can } from "@/server/auth/permissions";
import { requirePermission } from "@/server/auth/session";

export default async function SettingsIndex() {
  const session = await requirePermission("settings.view");
  const first = SETTINGS_NAV.find((i) => can(session.role, i.permission, session.org.flags));
  redirect(first?.href ?? "/sin-acceso");
}
