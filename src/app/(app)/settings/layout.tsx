import { PageHeader } from "@/components/layout/page-header";
import { SETTINGS_NAV } from "@/components/layout/nav";
import { can } from "@/server/auth/permissions";
import { requirePermission } from "@/server/auth/session";
import { SettingsNav } from "./settings-nav";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  const session = await requirePermission("settings.view");
  const items = SETTINGS_NAV.filter((i) => can(session.role, i.permission, session.org.flags)).map(
    ({ href, label }) => ({ href, label }),
  );
  return (
    <div className="space-y-6">
      <PageHeader title="Configuración" description="Integraciones, equipo, IA y reglas del CRM." />
      <div className="flex flex-col gap-6 lg:flex-row">
        <SettingsNav items={items} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
