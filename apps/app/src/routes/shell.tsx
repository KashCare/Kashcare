import { LogOut } from "lucide-react";
import { useCallback, useState } from "react";
import { Navigate, NavLink, Outlet, useLocation, useMatch } from "react-router";

import { useAuth } from "@/auth/auth";
import { BrandMark, Credit } from "@/components/brand";
import { IdleTimeout } from "@/components/shell/idle-timeout";
import { navItems, type NavItem } from "@/components/shell/nav";
import { PracticeSwitcher } from "@/components/shell/practice-switcher";
import { Button } from "@/components/ui/button";
import { useMe } from "@/lib/me";
import { cn } from "@/lib/utils";

/** Everything inside needs a signed-in user who has finished any MFA step. */
export function RequireAuth() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === "loading") return <FullPageStatus>Loading…</FullPageStatus>;
  if (state.status === "signed_out") return <Navigate to="/sign-in" replace state={{ from: location.pathname + location.search }} />;
  if (state.status === "needs_mfa") return <Navigate to="/verify" replace state={{ from: location.pathname + location.search }} />;
  return <AppShell email={state.session.email} />;
}

function AppShell({ email }: { email: string | null }) {
  const { signOut } = useAuth();
  const me = useMe();
  const practiceMatch = useMatch("/p/:practiceId/*");
  const memberships = me.data?.memberships ?? [];
  const inUrl = memberships.find((m) => m.practiceId === practiceMatch?.params.practiceId) ?? null;
  // On pages outside a practice (such as Account), keep showing the last one
  // used. Held in memory only, never in browser storage.
  const [lastPracticeId, setLastPracticeId] = useState<string | null>(null);
  if (inUrl && inUrl.practiceId !== lastPracticeId) setLastPracticeId(inUrl.practiceId);
  const current =
    inUrl ?? memberships.find((m) => m.practiceId === lastPracticeId) ?? (memberships.length === 1 ? memberships[0] : null);
  const items = navItems(current, memberships.length);
  const onIdle = useCallback(() => void signOut("idle"), [signOut]);

  return (
    <div className="min-h-dvh bg-background lg:grid lg:grid-cols-[var(--kc-sidebar-wide)_1fr] print:block print:bg-white">
      <a href="#main" className="sr-only z-50 rounded-sm bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-border bg-surface p-5 lg:flex print:hidden">
        <BrandMark />
        <PracticeSwitcher memberships={memberships} current={current} />
        <nav aria-label="Main">
          <ul className="grid gap-1">
            {items.map((item) => (
              <li key={item.to}>
                <SideLink item={item} />
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-auto grid gap-3 border-t border-border pt-4">
          {email ? <p className="truncate text-sm text-foreground-2">{email}</p> : null}
          <Button variant="secondary" size="sm" onClick={() => void signOut()}>
            <LogOut aria-hidden="true" />
            Sign out
          </Button>
          <Credit />
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-[60px] items-center justify-between gap-3 border-b border-border bg-surface px-4 lg:hidden print:hidden">
          <BrandMark compact />
          <PracticeSwitcher memberships={memberships} current={current} compact />
        </header>
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(var(--kc-mobile-nav)+24px)] pt-6 outline-none sm:px-6 lg:px-10 lg:pb-10 lg:pt-8 print:max-w-none print:p-0">
          <Outlet />
        </main>
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
          <ul className="grid h-[var(--kc-mobile-nav)]" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
            {items.map((item) => (
              <li key={item.to}>
                <BottomLink item={item} />
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <IdleTimeout onTimeout={onIdle} />
    </div>
  );
}

function SideLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          "flex items-center gap-3 rounded-sm px-3 py-2.5 text-[15px] font-semibold transition-colors",
          isActive ? "bg-primary-soft text-primary" : "text-foreground-2 hover:bg-surface-3 hover:text-foreground"
        )
      }
    >
      <item.Icon aria-hidden="true" className="size-5" />
      {item.label}
    </NavLink>
  );
}

function BottomLink({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn("flex h-full flex-col items-center justify-center gap-1 text-xs font-semibold", isActive ? "text-primary" : "text-foreground-2")
      }
    >
      <item.Icon aria-hidden="true" className="size-5" />
      {item.label}
    </NavLink>
  );
}

export function FullPageStatus({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-background text-foreground-2" role="status">
      {children}
    </div>
  );
}
