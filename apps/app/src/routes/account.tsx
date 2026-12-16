import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { useAuth, type TotpEnrollment } from "@/auth/auth";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/format";
import { CODE_FAILURE, codeSchema } from "./verify";

export function AccountPage() {
  const { state, signOut } = useAuth();
  const email = state.status === "signed_in" ? state.session.email : null;
  return (
    <div className="grid max-w-2xl gap-5">
      <title>Account | KashCare</title>
      <h1 className="text-[26px] font-semibold text-foreground">Account</h1>
      <Card>
        <h2 className="text-lg font-semibold text-foreground">Signed in as</h2>
        <p className="mt-1 text-[15px] text-foreground-2">{email ?? "Unknown email"}</p>
      </Card>
      <TwoStepCard />
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Sign out</h2>
          <p className="mt-1 text-[15px] text-foreground-2">You&apos;re also signed out after 15 minutes without activity.</p>
        </div>
        <Button variant="secondary" onClick={() => void signOut()}>
          <LogOut aria-hidden="true" />
          Sign out
        </Button>
      </Card>
    </div>
  );
}

function TwoStepCard() {
  const { mfa } = useAuth();
  const queryClient = useQueryClient();
  const factors = useQuery({ queryKey: ["mfa-factors"], queryFn: () => mfa.listFactors() });
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["mfa-factors"] });

  const start = useMutation({
    mutationFn: () => mfa.enroll(),
    onMutate: () => setError(null),
    onSuccess: setEnrollment,
    onError: () => setError("We couldn't start setting up two-step verification. Try again in a moment."),
  });
  const remove = useMutation({
    mutationFn: (factorId: string) => mfa.remove(factorId),
    onSuccess: (result) => (result.ok ? refresh() : setError("We couldn't turn off two-step verification. Try again.")),
  });

  const verified = factors.data?.find((factor) => factor.status === "verified") ?? null;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
            <ShieldCheck aria-hidden="true" className="size-5 text-primary" />
            Two-step verification
          </h2>
          <p className="mt-1 text-[15px] text-foreground-2">
            Ask for a code from an authenticator app each time you sign in, so a password alone can&apos;t open client records.
          </p>
        </div>
        {factors.isSuccess ? <Badge tone={verified ? "success" : "neutral"}>{verified ? "On" : "Off"}</Badge> : null}
      </div>

      {error ? (
        <Alert tone="danger" className="mt-4">
          {error}
        </Alert>
      ) : null}

      {factors.isPending ? (
        <p className="mt-4 text-sm text-muted" role="status">
          Checking…
        </p>
      ) : factors.isError ? (
        <Alert tone="danger" className="mt-4">
          We couldn&apos;t check your two-step verification settings.
        </Alert>
      ) : enrollment ? (
        <EnrollmentForm
          enrollment={enrollment}
          onDone={() => {
            setEnrollment(null);
            void refresh();
          }}
          onCancel={() => {
            void mfa.remove(enrollment.factorId).finally(refresh);
            setEnrollment(null);
          }}
        />
      ) : verified ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-foreground-2">Authenticator app added {formatDate(verified.createdAt)}.</p>
          <RemoveDialog busy={remove.isPending} onConfirm={() => remove.mutate(verified.id)} />
        </div>
      ) : (
        <Button className="mt-4" onClick={() => start.mutate()} disabled={start.isPending}>
          {start.isPending ? "Starting…" : "Set up two-step verification"}
        </Button>
      )}
    </Card>
  );
}

function EnrollmentForm({ enrollment, onDone, onCancel }: { enrollment: TotpEnrollment; onDone: () => void; onCancel: () => void }) {
  const { mfa } = useAuth();
  const [failure, setFailure] = useState<string | null>(null);
  const form = useForm<z.input<typeof codeSchema>, unknown, z.output<typeof codeSchema>>({
    resolver: zodResolver(codeSchema),
    defaultValues: { code: "" },
  });
  const onSubmit = form.handleSubmit(async ({ code }) => {
    setFailure(null);
    const result = await mfa.confirm(enrollment.factorId, code);
    if (result.ok) onDone();
    else {
      setFailure(CODE_FAILURE[result.reason]);
      form.resetField("code");
    }
  });
  const { errors, isSubmitting } = form.formState;

  return (
    <form className="mt-5 grid gap-5 border-t border-border pt-5" onSubmit={onSubmit} noValidate>
      <ol className="grid list-decimal gap-2 pl-5 text-[15px] text-foreground-2">
        <li>Open an authenticator app on your phone (for example Google Authenticator or Microsoft Authenticator).</li>
        <li>Scan this QR code, or enter the setup key by hand.</li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <div className="flex flex-wrap items-center gap-5">
        <img src={enrollment.qrCode} alt="QR code for your authenticator app" width={176} height={176} className="rounded-md border border-border bg-white p-2" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground-2">Setup key</p>
          <code className="mt-1 block break-all rounded-sm bg-surface-3 px-2.5 py-1.5 text-sm">{enrollment.secret}</code>
        </div>
      </div>
      {failure ? <Alert tone="danger">{failure}</Alert> : null}
      <div className="grid max-w-xs gap-2">
        <Label htmlFor="enroll-code">Code from the app</Label>
        <Input
          id="enroll-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          className="tracking-[0.3em]"
          aria-invalid={errors.code ? true : undefined}
          aria-describedby={errors.code ? "enroll-code-error" : undefined}
          {...form.register("code")}
        />
        {errors.code ? (
          <p id="enroll-code-error" className="text-sm text-danger">
            {errors.code.message}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Checking…" : "Turn on"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RemoveDialog({ busy, onConfirm }: { busy: boolean; onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Turn off
      </Button>
      <DialogContent
        title="Turn off two-step verification?"
        description="Signing in will need only your password. You can turn it back on at any time."
      >
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <DialogClose asChild>
            <Button variant="secondary">Keep it on</Button>
          </DialogClose>
          <Button
            disabled={busy}
            onClick={() => {
              onConfirm();
              setOpen(false);
            }}
          >
            Turn off
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
