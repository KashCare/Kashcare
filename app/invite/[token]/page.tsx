import { Suspense } from "react";
import Link from "next/link";
import AcceptForm from "./accept-form";

// The token is a one-time secret: keep it out of Referer headers.
export const metadata = { title: "Join a practice · KashCare", referrer: "no-referrer" as const };

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <main className="auth-shell">
      <aside className="auth-aside">
        <div className="auth-brand" aria-label="KashCare">
          <span className="auth-brand-mark" aria-hidden="true">K</span>
          <span>KashCare</span>
        </div>
        <div className="auth-aside-copy">
          <h1>You&apos;re invited.</h1>
          <p>A colleague has invited you to join their practice on KashCare.</p>
        </div>
        <p className="auth-brand-footer">Practice management, reimagined</p>
      </aside>
      <section className="auth-main" aria-label="Accept invitation">
        <div className="auth-card">
          <div className="auth-card-header">
            <div>
              <h2>Join the practice</h2>
              <p>
                The invitation only works for the email address it was sent to. If you&apos;re signed in with a different
                account, <Link className="auth-link" href="/login">switch accounts</Link> first.
              </p>
            </div>
          </div>
          <Suspense fallback={<p className="auth-hint">Loading invitation…</p>}>
            <InviteForm params={params} />
          </Suspense>
        </div>
      </section>
    </main>
  );
}

async function InviteForm({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <AcceptForm token={token} />;
}
