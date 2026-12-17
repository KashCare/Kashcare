import {
  allows,
  clientListResponseSchema,
  createdIdSchema,
  invoiceDetailSchema,
  MAX_INVOICE_LINES,
  type InvoiceDetail,
  type InvoiceLineInput,
  type UnbilledSession,
} from "@kashcare/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { LoadError } from "@/components/load-error";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ApiRequestError } from "@/lib/api";
import {
  GST_STATES,
  billingKeys,
  formatMoney,
  paiseToInput,
  parseRupees,
  useBillingSettings,
  useInvoice,
  useUnbilledSessions,
} from "@/lib/billing";
import { clientWord, usePractice } from "@/lib/me";
import { useApi } from "@/lib/services";

type Line = { key: string; sessionId: string | null; description: string; amount: string; waived: boolean };
type LineErrors = Record<string, { description?: string; amount?: string }>;

let nextKey = 0;
const newKey = () => `line-${(nextKey += 1)}`;
const fromSession = (session: UnbilledSession): Line => ({
  key: newKey(),
  sessionId: session.sessionId,
  description: session.description,
  amount: session.feePaise === null ? "" : paiseToInput(session.feePaise),
  waived: false,
});
const fromInvoice = (invoice: InvoiceDetail): Line[] =>
  invoice.lines.map((line) => ({
    key: newKey(),
    sessionId: line.sessionId,
    description: line.description,
    amount: paiseToInput(line.amountPaise),
    waived: line.waived,
  }));

const MAX_LINE_PAISE = 10_000_000;

function check(lines: Line[]): { errors: LineErrors; payload: InvoiceLineInput[] | null } {
  const errors: LineErrors = {};
  const payload: InvoiceLineInput[] = [];
  for (const line of lines) {
    const description = line.description.trim();
    const amount = parseRupees(line.amount);
    const lineErrors: LineErrors[string] = {};
    if (description.length === 0) lineErrors.description = "Describe this line.";
    else if (description.length > 200) lineErrors.description = "Keep it to 200 characters.";
    if (amount === null) lineErrors.amount = "Enter an amount in rupees, like 1500.";
    else if (amount > MAX_LINE_PAISE) lineErrors.amount = "A line can be up to ₹1,00,000.";
    if (lineErrors.description || lineErrors.amount) errors[line.key] = lineErrors;
    else payload.push({ sessionId: line.sessionId, description, amountPaise: amount ?? 0, waived: line.waived });
  }
  return { errors, payload: Object.keys(errors).length === 0 ? payload : null };
}

/** A new invoice (from a client's unbilled sessions), or changes to a draft. */
export function InvoiceEditorPage() {
  const practice = usePractice();
  const { invoiceId } = useParams();
  const allowed = allows(practice.roles, "billing", "create", "all");
  if (!allowed) {
    return (
      <Card>
        <h1 className="text-[26px] font-semibold text-foreground">Invoices</h1>
        <p className="mt-1.5 text-[15px] text-foreground-2">Invoices are made by owners, clinic admins and front desk.</p>
      </Card>
    );
  }
  return invoiceId ? <EditDraft invoiceId={invoiceId} /> : <NewInvoice />;
}

function NewInvoice() {
  const practice = usePractice();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const clientId = params.get("clientId") ?? "";
  const clients = useQuery({
    queryKey: ["clients", practice.practiceId, "", "active"],
    queryFn: ({ signal }) => api.get(`v1/practices/${practice.practiceId}/clients`, clientListResponseSchema, { signal, query: { status: "active" } }),
  });
  const wordOne = clientWord(practice, false);
  const selectId = useId();

  return (
    <div className="grid gap-5">
      <title>{`New invoice · ${practice.practiceName} | KashCare`}</title>
      <BackLink to={`/p/${practice.practiceId}/billing`} label="Billing" />
      <h1 className="text-[26px] font-semibold text-foreground">New invoice</h1>
      <Card className="grid gap-2">
        <Label htmlFor={selectId}>{wordOne}</Label>
        <Select
          id={selectId}
          value={clientId}
          onChange={(event) => setParams(event.target.value ? { clientId: event.target.value } : {}, { replace: true })}
          disabled={clients.isPending}
        >
          <option value="">{clients.isPending ? "Loading…" : `Choose a ${wordOne.toLowerCase()}`}</option>
          {(clients.data?.clients ?? []).map((client) => (
            <option key={client.id} value={client.id}>
              {client.name} ({client.code})
            </option>
          ))}
        </Select>
        {clients.isError && <LoadError error={clients.error} what={clientWord(practice).toLowerCase()} onRetry={() => void clients.refetch()} />}
      </Card>
      {clientId && <Editor key={clientId} clientId={clientId} />}
    </div>
  );
}

function EditDraft({ invoiceId }: { invoiceId: string }) {
  const practice = usePractice();
  const invoice = useInvoice(practice.practiceId, invoiceId);
  const back = <BackLink to={`/p/${practice.practiceId}/billing/invoices/${invoiceId}`} label="Back to the invoice" />;
  if (invoice.isPending) return <div className="h-64 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading the invoice" />;
  if (invoice.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <LoadError error={invoice.error} what="the invoice" onRetry={() => void invoice.refetch()} />
      </div>
    );
  }
  return (
    <div className="grid gap-5">
      <title>{`Edit draft · ${practice.practiceName} | KashCare`}</title>
      {back}
      <div>
        <h1 className="text-[26px] font-semibold text-foreground">Edit draft</h1>
        <p className="mt-1 text-[15px] text-foreground-2">
          {invoice.data.billToName} ({invoice.data.billToCode})
        </p>
      </div>
      {invoice.data.status === "draft" ? (
        <Editor clientId={invoice.data.clientId} draft={invoice.data} />
      ) : (
        <Alert tone="info">This invoice has been issued, so it can&apos;t be changed. Void it and reissue it instead.</Alert>
      )}
    </div>
  );
}

function Editor({ clientId, draft }: { clientId: string; draft?: InvoiceDetail }) {
  const practice = usePractice();
  const api = useApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const settings = useBillingSettings(practice.practiceId);
  const unbilled = useUnbilledSessions(practice.practiceId, clientId);
  const [lines, setLines] = useState<Line[]>(() => (draft ? fromInvoice(draft) : []));
  const [dueOn, setDueOn] = useState(draft?.dueOn ?? "");
  const [notes, setNotes] = useState(draft?.notes ?? "");
  const [placeOfSupply, setPlaceOfSupply] = useState(draft?.placeOfSupply ?? "");
  const [errors, setErrors] = useState<LineErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const seeded = useRef(Boolean(draft));
  const ids = useId();

  // A new invoice starts with every session not yet billed.
  useEffect(() => {
    if (!seeded.current && unbilled.data) {
      seeded.current = true;
      setLines(unbilled.data.sessions.map(fromSession));
    }
  }, [unbilled.data]);

  const save = useMutation({
    mutationFn: async (payload: InvoiceLineInput[]) => {
      const body = { lines: payload, dueOn: dueOn || null, notes: notes.trim() || null };
      if (draft) {
        await api.put(`v1/practices/${practice.practiceId}/invoices/${draft.id}`, { ...body, placeOfSupply: placeOfSupply || null }, invoiceDetailSchema);
        return draft.id;
      }
      const created = await api.post(`v1/practices/${practice.practiceId}/invoices`, { clientId, ...body }, createdIdSchema);
      return created!.id;
    },
    onSuccess: async (id) => {
      await queryClient.invalidateQueries({ queryKey: billingKeys.all(practice.practiceId) });
      navigate(`/p/${practice.practiceId}/billing/invoices/${id}`);
    },
  });

  const added = new Set(lines.map((line) => line.sessionId).filter(Boolean));
  const available = (unbilled.data?.sessions ?? []).filter((session) => !added.has(session.sessionId));
  const subtotal = lines.reduce((sum, line) => sum + (line.waived ? 0 : (parseRupees(line.amount) ?? 0)), 0);
  const gst = settings.data?.gstEnabled ?? false;

  const update = (key: string, change: Partial<Line>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));
  const remove = (key: string) => setLines((current) => current.filter((line) => line.key !== key));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (lines.length === 0) {
      setFormError("Add at least one line.");
      return;
    }
    const result = check(lines);
    setErrors(result.errors);
    if (!result.payload) {
      setFormError("Check the lines marked below.");
      const first = lines.find((line) => result.errors[line.key]);
      if (first) document.getElementById(`${ids}-${first.key}-${result.errors[first.key].description ? "description" : "amount"}`)?.focus();
      return;
    }
    save.mutate(result.payload);
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-5">
      <Card className="grid gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-foreground">Lines</h2>
          <p className="text-sm text-foreground-2">Amounts in rupees.</p>
        </div>
        {formError && <Alert tone="danger">{formError}</Alert>}
        {unbilled.isPending && !draft ? (
          <div className="h-24 animate-pulse rounded-md bg-surface-3" aria-busy="true" aria-label="Loading sessions" />
        ) : lines.length === 0 ? (
          <p className="text-[15px] text-foreground-2">No sessions waiting to be billed. Add a line below.</p>
        ) : (
          <ul className="grid gap-3">
            {lines.map((line, index) => {
              const lineErrors = errors[line.key] ?? {};
              const id = `${ids}-${line.key}`;
              return (
                <li key={line.key} className="grid gap-3 rounded-md border border-border p-3 sm:grid-cols-[1fr_9rem_auto] sm:items-start">
                  <div className="grid gap-1.5">
                    <Label htmlFor={`${id}-description`}>
                      Line {index + 1}
                      {line.sessionId ? " (session)" : ""}
                    </Label>
                    <Input
                      id={`${id}-description`}
                      value={line.description}
                      maxLength={200}
                      aria-invalid={lineErrors.description ? true : undefined}
                      aria-describedby={lineErrors.description ? `${id}-description-error` : undefined}
                      onChange={(event) => update(line.key, { description: event.target.value })}
                    />
                    {lineErrors.description && (
                      <p id={`${id}-description-error`} className="text-sm text-danger">
                        {lineErrors.description}
                      </p>
                    )}
                    <label className="flex w-fit items-center gap-2 text-sm text-foreground-2">
                      <input type="checkbox" className="size-4 accent-[var(--kc-primary)]" checked={line.waived} onChange={(event) => update(line.key, { waived: event.target.checked })} />
                      Waive this line (shown, not charged)
                    </label>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor={`${id}-amount`}>Amount (₹)</Label>
                    <Input
                      id={`${id}-amount`}
                      inputMode="decimal"
                      value={line.amount}
                      aria-invalid={lineErrors.amount ? true : undefined}
                      aria-describedby={lineErrors.amount ? `${id}-amount-error` : undefined}
                      onChange={(event) => update(line.key, { amount: event.target.value })}
                      className="tabular-nums"
                    />
                    {lineErrors.amount && (
                      <p id={`${id}-amount-error`} className="text-sm text-danger">
                        {lineErrors.amount}
                      </p>
                    )}
                  </div>
                  <Button type="button" variant="ghost" size="sm" className="sm:mt-7" onClick={() => remove(line.key)} aria-label={`Remove line ${index + 1}`}>
                    <Trash2 aria-hidden="true" />
                    <span className="sm:hidden">Remove</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        {available.length > 0 && (
          <div className="grid gap-2">
            <p className="text-sm font-semibold text-foreground">Sessions not yet billed</p>
            <ul className="grid gap-2">
              {available.map((session) => (
                <li key={session.sessionId} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-2 px-3 py-2">
                  <span className="text-sm text-foreground-2">
                    {session.description}
                    {session.clinicianName ? ` · ${session.clinicianName}` : ""}
                  </span>
                  <Button type="button" variant="secondary" size="sm" disabled={lines.length >= MAX_INVOICE_LINES} onClick={() => setLines((current) => [...current, fromSession(session)])}>
                    <Plus aria-hidden="true" /> Add
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {unbilled.isError && <LoadError error={unbilled.error} what="sessions not yet billed" onRetry={() => void unbilled.refetch()} />}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={lines.length >= MAX_INVOICE_LINES}
            onClick={() => setLines((current) => [...current, { key: newKey(), sessionId: null, description: "", amount: "", waived: false }])}
          >
            <Plus aria-hidden="true" /> Add a line
          </Button>
          <p className="text-[15px] text-foreground">
            Subtotal <span className="font-semibold tabular-nums">{formatMoney(subtotal)}</span>
            {gst && <span className="block text-right text-sm text-foreground-2">GST at 18% is added when you save.</span>}
          </p>
        </div>
      </Card>

      <Card className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${ids}-due`}>Due date (optional)</Label>
          <Input id={`${ids}-due`} type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
          <p className="text-sm text-muted">
            Left empty, it&apos;s {settings.data ? `${settings.data.invoiceDueDays} days after the invoice is issued` : "set when the invoice is issued"}.
          </p>
        </div>
        {draft && gst && (
          <div className="grid gap-1.5">
            <Label htmlFor={`${ids}-place`}>Place of supply</Label>
            <Select id={`${ids}-place`} value={placeOfSupply} onChange={(event) => setPlaceOfSupply(event.target.value)}>
              <option value="">Practice&apos;s state</option>
              {GST_STATES.map((state) => (
                <option key={state.code} value={state.code}>
                  {state.code} · {state.name}
                </option>
              ))}
            </Select>
            <p className="text-sm text-muted">Another state means IGST instead of CGST and SGST.</p>
          </div>
        )}
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${ids}-notes`}>Notes on the invoice (optional)</Label>
          <textarea
            id={`${ids}-notes`}
            value={notes}
            maxLength={500}
            rows={3}
            onChange={(event) => setNotes(event.target.value)}
            className="w-full rounded-sm border border-border-strong bg-surface px-3.5 py-2.5 text-[15px] text-foreground"
          />
          <p className="text-sm text-muted">The client sees this. Don&apos;t include clinical details.</p>
        </div>
      </Card>

      {save.isError && <Alert tone="danger">{save.error instanceof ApiRequestError ? save.error.message : "We couldn't save the invoice. Try again."}</Alert>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : draft ? "Save draft" : "Save as draft"}
        </Button>
      </div>
      {!draft && <p className="text-right text-sm text-muted">A draft has no number yet. Check it, then issue it from the next page.</p>}
    </form>
  );
}

function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline print:hidden">
      <ArrowLeft aria-hidden="true" className="size-4" /> {label}
    </Link>
  );
}
