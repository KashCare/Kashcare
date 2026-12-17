import { linkFormSchema, type LinkForm } from "@kashcare/shared";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { AnswerItems, MissingAlertText, answersFieldSchema, missingItems } from "@/components/assessments/answer-items";
import { Helplines } from "@/components/assessments/helplines";
import { BrandMark, Credit } from "@/components/brand";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiRequestError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/services";

const TOKEN = /^[0-9a-f]{64}$/;

/**
 * Reads the link's secret from the #fragment once, then removes it from the
 * address bar and history. Fragments never reach a server, so the secret
 * stays out of every access log; it is sent to the API only in request
 * bodies. Reloading the page needs the original link again.
 */
function useLinkToken() {
  const [token] = useState(() => {
    const value = window.location.hash.slice(1);
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    return TOKEN.test(value) ? value : null;
  });
  return token;
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-background px-4 py-8 sm:py-12">
      <div className="mx-auto grid w-full max-w-2xl gap-5">
        <BrandMark />
        {children}
        <div className="text-center">
          <Credit />
        </div>
      </div>
    </main>
  );
}

const UNAVAILABLE = "This link can't be used. It may have expired, been used already or been cancelled. Ask your clinician for a new one.";

/** Where a client completes an assessment their clinician sent them. No account needed. */
export function CompleteAssessmentPage() {
  const api = useApi();
  const token = useLinkToken();
  const form = useQuery({
    queryKey: ["link-form"],
    queryFn: () => api.postPublic("v1/public/assessment-links/open", { token }, linkFormSchema),
    enabled: token !== null,
    gcTime: 0,
    staleTime: Infinity,
    retry: (failures, error) => failures < 2 && !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500),
  });

  if (token === null) {
    return (
      <Page>
        <title>Assessment | KashCare</title>
        <Card>
          <h1 className="text-[26px] font-semibold text-foreground">Open the link again</h1>
          <p className="mt-1.5 text-[15px] text-foreground-2">
            For your privacy this page doesn&apos;t keep your link. Open it again from the message your clinician sent you.
          </p>
        </Card>
        <Helplines />
      </Page>
    );
  }
  if (form.isPending) {
    return (
      <Page>
        <div className="h-64 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading" />
      </Page>
    );
  }
  if (form.isError || !form.data) {
    const unavailable = form.error instanceof ApiRequestError && (form.error.code === "link_unavailable" || form.error.status === 400);
    return (
      <Page>
        <title>Assessment | KashCare</title>
        <Card className="grid gap-3">
          <h1 className="text-[26px] font-semibold text-foreground">{unavailable ? "This link can't be used" : "Something went wrong"}</h1>
          <p className="text-[15px] text-foreground-2">
            {unavailable ? UNAVAILABLE : form.error instanceof ApiRequestError ? form.error.message : "We couldn't load the questions."}
          </p>
          {!unavailable && (
            <Button variant="secondary" className="w-fit" onClick={() => void form.refetch()}>
              Try again
            </Button>
          )}
        </Card>
        <Helplines />
      </Page>
    );
  }
  return <Questions token={token} form={form.data} />;
}

type Values = { answers: (string | null)[] };

function Questions({ token, form }: { token: string; form: LinkForm }) {
  const api = useApi();
  const schema = useMemo(() => z.object({ answers: answersFieldSchema(form.items.length) }), [form.items.length]);
  const fields = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { answers: form.items.map(() => null) }, shouldFocusError: true });
  const missing = missingItems(fields.formState.errors);
  const submit = useMutation({
    mutationFn: (values: Values) => api.postPublic("v1/public/assessment-links/submit", { token, answers: values.answers.map(Number) }),
  });

  if (submit.isSuccess) {
    return (
      <Page>
        <title>Thank you | KashCare</title>
        <Card className="grid gap-3" aria-live="polite">
          <div className="flex items-center gap-2 text-success">
            <CheckCircle2 aria-hidden="true" className="size-6" />
            <h1 className="text-[26px] font-semibold">Thank you</h1>
          </div>
          <p className="text-[15px] text-foreground-2">
            Your answers have been sent to {form.practiceName}. Your clinician will see them. You can close this page.
          </p>
        </Card>
        <Helplines />
      </Page>
    );
  }

  const refused = submit.error instanceof ApiRequestError ? submit.error : null;
  return (
    <Page>
      <title>{`${form.shortName} | KashCare`}</title>
      <Card className="grid gap-3">
        <div>
          <h1 className="text-[26px] font-semibold text-foreground">{form.name}</h1>
          <p className="mt-1 text-[15px] text-foreground-2">{form.practiceName} has asked you to answer these questions.</p>
        </div>
        <Alert tone="info">
          Your answers go only to your clinician at {form.practiceName}. No one is watching as you answer, so if you need help now, use the
          numbers at the end of this page. This link works once, until {formatDate(form.expiresAt)}.
        </Alert>
        {form.stem && <p className="text-[15px] font-semibold text-foreground">{form.stem}</p>}
      </Card>

      <form noValidate className="grid gap-5" onSubmit={fields.handleSubmit((values) => submit.mutate(values))}>
        {missing.length > 0 && (
          <Alert tone="danger">
            <MissingAlertText missing={missing} />
          </Alert>
        )}
        <AnswerItems items={form.items} options={form.options} register={fields.register} errors={fields.formState.errors} />
        {refused && <Alert tone="danger">{refused.code === "link_unavailable" ? UNAVAILABLE : refused.message}</Alert>}
        {submit.isError && !refused && <Alert tone="danger">We couldn&apos;t send your answers. Check your connection and try again.</Alert>}
        <Button type="submit" disabled={submit.isPending} className="w-full sm:w-fit">
          {submit.isPending ? "Sending…" : "Send my answers"}
        </Button>
      </form>
      <Helplines />
    </Page>
  );
}
