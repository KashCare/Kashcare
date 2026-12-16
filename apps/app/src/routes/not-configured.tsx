import { AuthLayout } from "@/components/auth-layout";

/**
 * Shown instead of sign-in when the build has no Supabase project or API
 * configured. Nothing on this screen pretends to work.
 */
export function NotConfiguredPage({ problems }: { problems: string[] }) {
  return (
    <AuthLayout>
      <h1 className="text-[26px] font-semibold text-foreground">Not connected yet</h1>
      <p className="mt-2 text-[15px] text-foreground-2">
        This copy of the KashCare app isn&apos;t connected to a KashCare project, so sign-in is switched off.
      </p>
      {import.meta.env.DEV ? (
        <div className="mt-5 rounded-md border border-border bg-surface-2 p-4 text-sm text-foreground-2">
          <p className="font-semibold text-foreground">For developers</p>
          <p className="mt-1">
            Set these in <code>apps/app/.env.local</code> (see <code>.env.example</code>):
          </p>
          <ul className="mt-2 list-disc pl-5">
            {problems.map((problem) => (
              <li key={problem}>
                <code>{problem}</code>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </AuthLayout>
  );
}
