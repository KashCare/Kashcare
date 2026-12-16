import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useLocation } from "react-router";
import { z } from "zod";

import { useAuth, type SignInResult } from "@/auth/auth";
import { AuthLayout } from "@/components/auth-layout";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safeReturnPath } from "@/lib/return-path";

const signInSchema = z.object({
  email: z.string().trim().min(1, "Enter your email address.").pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password."),
});
type SignInValues = z.infer<typeof signInSchema>;

const FAILURE: Record<Exclude<SignInResult, { ok: true }>["reason"], string> = {
  invalid_credentials: "That email and password don't match an account.",
  email_not_confirmed: "Confirm your email address first, using the link we sent you.",
  rate_limited: "Too many attempts. Wait a few minutes and try again.",
  unavailable: "We couldn't sign you in just now. Try again in a moment.",
};

const NOTICES = {
  idle: "You were signed out after 15 minutes without activity, to keep client records private.",
  expired: "Your session ended. Sign in again to continue.",
} as const;


export function SignInPage() {
  const { state, signIn } = useAuth();
  const location = useLocation();
  const [failure, setFailure] = useState<string | null>(null);
  const form = useForm<SignInValues>({ resolver: zodResolver(signInSchema), defaultValues: { email: "", password: "" } });
  const returnTo = safeReturnPath((location.state as { from?: unknown } | null)?.from);

  if (state.status === "signed_in") return <Navigate to={returnTo} replace />;
  if (state.status === "needs_mfa") return <Navigate to="/verify" replace state={{ from: returnTo }} />;
  const notice = state.status === "signed_out" && state.notice ? NOTICES[state.notice] : null;

  const onSubmit = form.handleSubmit(async ({ email, password }) => {
    setFailure(null);
    const result = await signIn(email, password);
    // Signed in: the auth state changes and the redirects above take over.
    if (!result.ok) {
      setFailure(FAILURE[result.reason]);
      form.resetField("password");
    }
  });

  const { errors, isSubmitting } = form.formState;
  return (
    <AuthLayout>
      <title>Sign in | KashCare</title>
      {notice ? (
        <Alert tone="info" className="mb-5">
          {notice}
        </Alert>
      ) : null}
      <h1 className="text-[26px] font-semibold text-foreground">Sign in</h1>
      <p className="mt-1.5 text-[15px] text-foreground-2">Use the email and password for your KashCare account.</p>
      <form className="mt-6 grid gap-5" onSubmit={onSubmit} noValidate>
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
        <div className="grid gap-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "email-error" : undefined}
            {...form.register("email")}
          />
          {errors.email ? (
            <p id="email-error" className="text-sm text-danger">
              {errors.email.message}
            </p>
          ) : null}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={errors.password ? true : undefined}
            aria-describedby={errors.password ? "password-error" : undefined}
            {...form.register("password")}
          />
          {errors.password ? (
            <p id="password-error" className="text-sm text-danger">
              {errors.password.message}
            </p>
          ) : null}
        </div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </AuthLayout>
  );
}
