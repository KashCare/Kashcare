import { LogOut } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router";

import { useAuth } from "@/auth/auth";
import { BrandMark, Credit } from "@/components/brand";
import { Button } from "@/components/ui/button";

/** Everything inside needs a signed-in user. */
export function RequireAuth() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === "loading") return <FullPageStatus>Loading…</FullPageStatus>;
  if (state.status === "signed_out") return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  return <AppShell email={state.session.email} />;
}

function AppShell({ email }: { email: string | null }) {
  const { signOut } = useAuth();
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-[68px] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <BrandMark />
          <div className="flex items-center gap-3">
            {email ? <span className="hidden text-sm text-foreground-2 sm:inline">{email}</span> : null}
            <Button variant="secondary" size="sm" onClick={() => void signOut()}>
              <LogOut aria-hidden="true" />
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>
      <footer className="mx-auto w-full max-w-6xl px-4 pb-6 sm:px-6">
        <Credit />
      </footer>
    </div>
  );
}

export function FullPageStatus({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-background text-foreground-2" role="status">
      {children}
    </div>
  );
}
