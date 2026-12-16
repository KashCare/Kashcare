import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Navigate, useLocation } from "react-router";
import { z } from "zod";

import { useAuth, type CodeResult } from "@/auth/auth";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FullPageStatus } from "./shell";
import { AuthLayout } from "@/components/auth-layout";
import { safeReturnPath } from "@/lib/return-path";

export const codeSchema = z.object({
  code: z
    .string()
    .transform((value) => value.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app.")),
});
type CodeValues = z.input<typeof codeSchema>;

export const CODE_FAILURE: Record<Exclude<CodeResult, { ok: true }>["reason"], string> = {
  invalid_code: "That code didn't work. Codes change every 30 seconds; enter the current one.",
  rate_limited: "Too many attempts. Wait a few minutes and try again.",
  unavailable: "We couldn't check the code just now. Try again in a moment.",
};

/** The second sign-in step for users who have added an authenticator app. */
export function VerifyPage() {
  const { state, mfa, signOut } = useAuth();
  const location = useLocation();
  const [failure, setFailure] = useState<string | null>(null);
  const form = useForm<CodeValues, unknown, z.output<typeof codeSchema>>({ resolver: zodResolver(codeSchema), defaultValues: { code: "" } });
  const returnTo = safeReturnPath((location.state as { from?: unknown } | null)?.from);

  if (state.status === "loading") return <FullPageStatus>Loading…</FullPageStatus>;
  if (state.status === "signed_out") return <Navigate to="/sign-in" replace />;
  if (state.status === "signed_in") return <Navigate to={returnTo} replace />;

  const onSubmit = form.handleSubmit(async ({ code }) => {
    setFailure(null);
    const result = await mfa.verify(code);
    if (!result.ok) {
      setFailure(CODE_FAILURE[result.reason]);
      form.resetField("code");
      form.setFocus("code");
    }
  });
  const { errors, isSubmitting } = form.formState;

  return (
    <AuthLayout>
      <title>Two-step verification | KashCare</title>
      <h1 className="text-[26px] font-semibold text-foreground">Enter your code</h1>
      <p className="mt-1.5 text-[15px] text-foreground-2">
        Open your authenticator app and enter the 6-digit code for KashCare
        {state.session.email ? ` (${state.session.email})` : ""}.
      </p>
      <form className="mt-6 grid gap-5" onSubmit={onSubmit} noValidate>
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
        <div className="grid gap-2">
          <Label htmlFor="code">Code</Label>
          <Input
            id="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            autoFocus
            className="tracking-[0.3em]"
            aria-invalid={errors.code ? true : undefined}
            aria-describedby={errors.code ? "code-error" : undefined}
            {...form.register("code")}
          />
          {errors.code ? (
            <p id="code-error" className="text-sm text-danger">
              {errors.code.message}
            </p>
          ) : null}
        </div>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Checking…" : "Continue"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => void signOut()}>
          Use a different account
        </Button>
      </form>
    </AuthLayout>
  );
}
