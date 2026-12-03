import { AppSidebar } from "@/components/layout/app-sidebar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { MAIN_NAV } from "@/components/layout/nav";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { can, ROLE_LABELS } from "@/server/auth/permissions";
import { requireSession } from "@/server/auth/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const session = await requireSession();
  const allowed = MAIN_NAV.filter(
    (item) => !item.permission || can(session.role, item.permission, session.org.flags),
  ).map((item) => item.href);

  return (
    <div className="flex h-dvh overflow-hidden">
      <AppSidebar allowed={allowed} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-2 sm:px-4">
          <MobileNav allowed={allowed} orgName={session.org.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium" data-testid="org-name">
              {session.org.name}
            </p>
          </div>
          <ThemeToggle />
          <UserMenu
            name={session.fullName ?? session.email ?? "Usuario"}
            email={session.email}
            avatarUrl={session.avatarUrl}
            roleLabel={ROLE_LABELS[session.role]}
            currentOrgId={session.org.id}
            orgs={session.orgs}
          />
        </header>
        <main className="flex-1 overflow-y-auto has-[[data-fullbleed]]:overflow-hidden">
          <div className="mx-auto w-full max-w-7xl p-4 has-[[data-fullbleed]]:h-full has-[[data-fullbleed]]:max-w-none has-[[data-fullbleed]]:p-0 sm:p-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
