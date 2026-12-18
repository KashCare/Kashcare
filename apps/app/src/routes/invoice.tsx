import {
  allows,
  createdIdSchema,
  issuedInvoiceSchema,
  paymentLinkCreatedSchema,
  paymentMethodSchema,
  refundCreatedSchema,
  type InvoiceDetail,
  type PaymentLinkCreated,
  type PaymentMethod,
} from "@kashcare/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Copy, Link2, Pencil, Printer } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { LoadError } from "@/components/load-error";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { ApiRequestError } from "@/lib/api";
import {
  INVOICE_STATUS,
  PAYMENT_METHODS,
  billingKeys,
  formatMoney,
  paiseToInput,
  parseRupees,
  payLinkAddress,
  stateName,
  todayInIndia,
  useInvoice,
} from "@/lib/billing";
import { formatDate, formatDateTime } from "@/lib/format";
import { usePractice } from "@/lib/me";
import { SendByMessage } from "@/components/messages/send-by-message";
import { useApi } from "@/lib/services";

/** One invoice, laid out for printing, with what can be done next. */
export function InvoicePage() {
  const practice = usePractice();
  const { invoiceId = "" } = useParams();
  const invoice = useInvoice(practice.practiceId, invoiceId);
  const canWrite = allows(practice.roles, "billing", "update", "all");
  const backTo = canWrite || allows(practice.roles, "billing", "read", "all") ? `/p/${practice.practiceId}/billing` : null;

  const back = backTo ? (
    <Link to={backTo} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline print:hidden">
      <ArrowLeft aria-hidden="true" className="size-4" /> Billing
    </Link>
  ) : null;

  if (invoice.isPending) return <div className="h-96 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading the invoice" />;
  if (invoice.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <LoadError error={invoice.error} what="the invoice" onRetry={() => void invoice.refetch()} />
      </div>
    );
  }

  const data = invoice.data;
  const owed = data.totalPaise - data.paidPaise;
  return (
    <div className="grid gap-5 print:gap-0 print:text-black">
      <title>{`${data.number ?? "Draft invoice"} · ${data.billToName} | KashCare`}</title>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        {back ?? <span />}
        <div className="flex flex-wrap gap-2">
          {canWrite && <Actions invoice={data} owed={owed} />}
          {data.status !== "draft" && (
            <Button type="button" variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer aria-hidden="true" /> Print or save as PDF
            </Button>
          )}
        </div>
      </div>

      {data.status === "draft" && (
        <Alert tone="info" className="print:hidden">
          This is a draft. It has no number and isn&apos;t an invoice until you issue it. Check it, then choose Issue.
        </Alert>
      )}
      {data.status === "void" && (
        <Alert tone="warning">
          {data.number ? `Void: ${data.voidReason ?? ""}` : "This draft was discarded."}
          {data.replacedById && (
            <>
              {" "}
              <Link className="font-semibold underline" to={`/p/${practice.practiceId}/billing/invoices/${data.replacedById}`}>
                See the replacement
              </Link>
              .
            </>
          )}
        </Alert>
      )}

      {canWrite && owed < 0 && (
        <Alert tone="warning" className="print:hidden">
          {formatMoney(-owed)} more than the total has been paid, perhaps the same amount twice. Refund the difference from one of the payments below.
        </Alert>
      )}

      <InvoiceDocument invoice={data} owed={owed} canWrite={canWrite} />
    </div>
  );
}

function InvoiceDocument({ invoice, owed, canWrite }: { invoice: InvoiceDetail; owed: number; canWrite: boolean }) {
  const gst = invoice.gstRateBp > 0;
  const half = invoice.gstRateBp / 200;
  const standing = invoice.payments.filter((p) => p.reversedAt === null);
  return (
    <article className="grid gap-6 rounded-lg border border-border bg-surface p-6 sm:p-8 print:border-0 print:p-0" aria-label="Invoice">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="grid gap-1">
          <p className="font-heading text-xl font-semibold text-foreground">{invoice.sellerName}</p>
          {invoice.sellerAddress && <p className="max-w-xs whitespace-pre-line text-sm text-foreground-2">{invoice.sellerAddress}</p>}
          {invoice.sellerGstin && <p className="text-sm text-foreground-2">GSTIN {invoice.sellerGstin}</p>}
          {invoice.sellerStateCode && (
            <p className="text-sm text-foreground-2">
              State: {stateName(invoice.sellerStateCode)} ({invoice.sellerStateCode})
            </p>
          )}
        </div>
        <div className="grid justify-items-end gap-1 text-right">
          <h1 className="text-[26px] font-semibold text-foreground">{gst ? "Tax invoice" : "Invoice"}</h1>
          <p className="text-[15px] font-semibold text-foreground">{invoice.number ?? "Draft"}</p>
          <Badge tone={INVOICE_STATUS[invoice.status].tone} className="print:hidden">
            {INVOICE_STATUS[invoice.status].label}
          </Badge>
        </div>
      </header>

      <dl className="grid gap-x-8 gap-y-2 text-[15px] sm:grid-cols-2">
        <Field label="Billed to">
          {invoice.billToName} ({invoice.billToCode})
        </Field>
        <Field label="Issued">{invoice.issuedOn ? formatDate(invoice.issuedOn) : "Not yet"}</Field>
        <Field label="Due">{invoice.dueOn ? formatDate(invoice.dueOn) : "When issued"}</Field>
        {gst && (
          <>
            <Field label="Place of supply">
              {stateName(invoice.placeOfSupply)} ({invoice.placeOfSupply})
            </Field>
            <Field label="SAC">{invoice.sacCode}</Field>
          </>
        )}
        {invoice.replacesNumber && <Field label="Replaces">{invoice.replacesNumber}</Field>}
      </dl>

      <table className="w-full text-left text-[15px]">
        <thead className="border-b border-border text-xs uppercase tracking-wide text-muted">
          <tr>
            <th scope="col" className="w-10 py-2 pr-3">#</th>
            <th scope="col" className="py-2 pr-3">Description</th>
            <th scope="col" className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {invoice.lines.map((line, index) => (
            <tr key={line.id}>
              <td className="py-2.5 pr-3 text-muted">{index + 1}</td>
              <td className="py-2.5 pr-3 text-foreground">
                {line.description}
                {line.waived && <span className="ml-2 text-sm text-foreground-2">(waived)</span>}
              </td>
              <td className={`py-2.5 text-right tabular-nums ${line.waived ? "text-muted line-through" : "text-foreground"}`}>{formatMoney(line.amountPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[15px] tabular-nums">
        <Total label="Subtotal" value={invoice.subtotalPaise} />
        {gst && invoice.igstPaise === 0 && (
          <>
            <Total label={`CGST ${half}%`} value={invoice.cgstPaise} />
            <Total label={`SGST ${half}%`} value={invoice.sgstPaise} />
          </>
        )}
        {gst && invoice.igstPaise > 0 && <Total label={`IGST ${invoice.gstRateBp / 100}%`} value={invoice.igstPaise} />}
        <Total label="Total" value={invoice.totalPaise} strong />
        {invoice.status !== "draft" && invoice.status !== "void" && (
          <>
            <Total label="Paid" value={invoice.paidPaise} />
            {owed >= 0 ? <Total label="To pay" value={owed} strong /> : <Total label="Overpaid" value={-owed} strong />}
          </>
        )}
      </dl>

      {invoice.notes && <p className="whitespace-pre-line border-t border-border pt-4 text-[15px] text-foreground-2">{invoice.notes}</p>}

      {invoice.payments.length > 0 && (
        <section aria-labelledby="payments-heading" className="grid gap-2 border-t border-border pt-4">
          <h2 id="payments-heading" className="text-base font-semibold text-foreground">
            Payments received
          </h2>
          <ul className="divide-y divide-border">
            {invoice.payments.map((payment) => {
              const refunds = payment.refunds.filter((r) => r.status !== "failed");
              const refundable = payment.amountPaise - refunds.reduce((sum, r) => sum + r.amountPaise, 0);
              const live = canWrite && !payment.reversedAt && invoice.status !== "void";
              return (
                <li key={payment.id} className={`grid gap-1.5 py-2 ${payment.reversedAt ? "print:hidden" : ""}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className={`text-[15px] tabular-nums ${payment.reversedAt ? "text-muted line-through" : "text-foreground"}`}>
                        {formatMoney(payment.amountPaise)} · {PAYMENT_METHODS[payment.method]}
                        {payment.online ? " · paid online" : ""}
                        {payment.reference ? ` · ${payment.reference}` : ""}
                      </p>
                      <p className="text-sm text-foreground-2">
                        {formatDate(payment.receivedAt)}
                        {payment.recordedByName ? ` · recorded by ${payment.recordedByName}` : ""}
                        {payment.reversedAt ? ` · reversed: ${payment.reverseReason ?? ""}` : ""}
                      </p>
                    </div>
                    {live && (
                      <span className="flex gap-1 print:hidden">
                        {refundable > 0 && <RefundPayment invoiceId={invoice.id} payment={payment} refundable={refundable} />}
                        {!payment.online && refunds.length === 0 && (
                          <ReversePayment invoiceId={invoice.id} paymentId={payment.id} label={formatMoney(payment.amountPaise)} />
                        )}
                      </span>
                    )}
                  </div>
                  {payment.refunds.length > 0 && (
                    <ul className="grid gap-1 border-l-2 border-border pl-3" aria-label={`Refunds of the ${formatMoney(payment.amountPaise)} payment`}>
                      {payment.refunds.map((refund) => (
                        <li key={refund.id} className={`text-sm ${refund.status === "failed" ? "text-muted" : "text-foreground-2"}`}>
                          <span className="tabular-nums text-foreground">Refund {formatMoney(refund.amountPaise)}</span> · {PAYMENT_METHODS[refund.method]} ·{" "}
                          {refund.status === "succeeded" && refund.refundedAt ? formatDate(refund.refundedAt) : refund.status === "pending" ? "with the gateway" : "failed"} ·{" "}
                          {refund.reason}
                          {refund.createdByName ? ` · by ${refund.createdByName}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          {standing.length === 0 && <p className="text-sm text-foreground-2">No payments stand against this invoice.</p>}
        </section>
      )}

      <footer className="border-t border-border pt-4 text-xs text-muted">
        {gst ? "Amounts in Indian rupees. GST shown as calculated by KashCare from the practice's settings." : "Amounts in Indian rupees. No GST charged."}
      </footer>
    </article>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="text-foreground">{children}</dd>
    </div>
  );
}

function Total({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <>
      <dt className={strong ? "font-semibold text-foreground" : "text-foreground-2"}>{label}</dt>
      <dd className={`text-right ${strong ? "font-semibold text-foreground" : "text-foreground"}`}>{formatMoney(value)}</dd>
    </>
  );
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function useInvoiceAction<T, V = void>(fn: (variables: V) => Promise<T>, onDone?: (value: T) => void) {
  const practice = usePractice();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (value) => {
      await queryClient.invalidateQueries({ queryKey: billingKeys.all(practice.practiceId) });
      onDone?.(value);
    },
  });
}

const errorText = (error: unknown, fallback: string) => (error instanceof ApiRequestError ? error.message : fallback);

function Actions({ invoice, owed }: { invoice: InvoiceDetail; owed: number }) {
  const practice = usePractice();
  const base = `/p/${practice.practiceId}/billing/invoices/${invoice.id}`;
  if (invoice.status === "draft") {
    return (
      <>
        <DiscardDraft invoice={invoice} />
        <Button asChild variant="secondary" size="sm">
          <Link to={`${base}/edit`}>
            <Pencil aria-hidden="true" /> Edit
          </Link>
        </Button>
        <IssueInvoice invoice={invoice} />
      </>
    );
  }
  if (invoice.status === "void") {
    return invoice.number && !invoice.replacedById ? <Reissue invoice={invoice} /> : null;
  }
  return (
    <>
      <VoidInvoice invoice={invoice} />
      {owed > 0 && <PaymentLink invoice={invoice} owed={owed} />}
      {owed > 0 && <RecordPayment invoice={invoice} owed={owed} />}
    </>
  );
}

function IssueInvoice({ invoice }: { invoice: InvoiceDetail }) {
  const practice = usePractice();
  const api = useApi();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [issuedOn, setIssuedOn] = useState(todayInIndia);
  const issue = useInvoiceAction(
    () => api.post(`v1/practices/${practice.practiceId}/invoices/${invoice.id}/issue`, { issuedOn }, issuedInvoiceSchema),
    () => setOpen(false)
  );
  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), next || issue.reset())}>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        Issue
      </Button>
      <DialogContent title="Issue this invoice?" description={`It gets the next invoice number and can't be changed afterwards. Total ${formatMoney(invoice.totalPaise)}.`}>
        <div className="mt-4 grid gap-2">
          <Label htmlFor={`${id}-date`}>Issue date</Label>
          <Input id={`${id}-date`} type="date" value={issuedOn} max={todayInIndia()} onChange={(event) => setIssuedOn(event.target.value)} />
          <p className="text-sm text-muted">Today, or up to 30 days back.</p>
        </div>
        {issue.isError && (
          <Alert tone="danger" className="mt-4">
            {errorText(issue.error, "We couldn't issue the invoice. Try again.")}
          </Alert>
        )}
        <DialogButtons confirm="Issue invoice" pending={issue.isPending} pendingLabel="Issuing…" onConfirm={() => issue.mutate()} />
      </DialogContent>
    </Dialog>
  );
}

function DiscardDraft({ invoice }: { invoice: InvoiceDetail }) {
  const practice = usePractice();
  const api = useApi();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const discard = useInvoiceAction(
    () => api.post(`v1/practices/${practice.practiceId}/invoices/${invoice.id}/discard`, {}),
    () => navigate(`/p/${practice.practiceId}/billing?show=draft`)
  );
  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), next || discard.reset())}>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Discard
      </Button>
      <DialogContent title="Discard this draft?" description="Its sessions go back to the list of sessions not yet billed.">
        {discard.isError && (
          <Alert tone="danger" className="mt-4">
            {errorText(discard.error, "We couldn't discard the draft. Try again.")}
          </Alert>
        )}
        <DialogButtons confirm="Discard draft" keep="Keep it" pending={discard.isPending} pendingLabel="Discarding…" onConfirm={() => discard.mutate()} />
      </DialogContent>
    </Dialog>
  );
}

function RecordPayment({ invoice, owed }: { invoice: InvoiceDetail; owed: number }) {
  const practice = usePractice();
  const api = useApi();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(paiseToInput(owed));
  const [method, setMethod] = useState<PaymentMethod | "">("");
  const [receivedOn, setReceivedOn] = useState(todayInIndia);
  const [reference, setReference] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const record = useInvoiceAction(
    (body: object) => api.post(`v1/practices/${practice.practiceId}/invoices/${invoice.id}/payments`, body, createdIdSchema),
    () => setOpen(false)
  );
  const reset = () => {
    setAmount(paiseToInput(owed));
    setMethod("");
    setReceivedOn(todayInIndia());
    setReference("");
    setProblem(null);
    record.reset();
  };
  const submit = () => {
    const paise = parseRupees(amount);
    if (paise === null || paise <= 0) return setProblem("Enter the amount received, like 1500.");
    if (paise > owed) return setProblem(`That's more than the ${formatMoney(owed)} still owed.`);
    if (!method) return setProblem("Choose how it was paid.");
    setProblem(null);
    record.mutate({ amountPaise: paise, method, receivedOn, reference: reference.trim() || null });
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), next || reset())}>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        Record a payment
      </Button>
      <DialogContent title="Record a payment" description={`Money received outside KashCare. ${formatMoney(owed)} is still owed.`}>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-amount`}>Amount (₹)</Label>
            <Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className="tabular-nums" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-method`}>Paid by</Label>
            <Select id={`${id}-method`} value={method} onChange={(event) => setMethod(paymentMethodSchema.safeParse(event.target.value).data ?? "")}>
              <option value="">Choose</option>
              {Object.entries(PAYMENT_METHODS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-date`}>Received on</Label>
            <Input id={`${id}-date`} type="date" value={receivedOn} max={todayInIndia()} onChange={(event) => setReceivedOn(event.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-reference`}>Reference (optional)</Label>
            <Input id={`${id}-reference`} value={reference} maxLength={80} placeholder="UPI or bank reference" onChange={(event) => setReference(event.target.value)} />
          </div>
        </div>
        {(problem || record.isError) && (
          <Alert tone="danger" className="mt-4">
            {problem ?? errorText(record.error, "We couldn't record the payment. Try again.")}
          </Alert>
        )}
        <DialogButtons confirm="Record payment" pending={record.isPending} pendingLabel="Recording…" onConfirm={submit} />
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog({
  trigger,
  title,
  description,
  confirm,
  pendingLabel,
  run,
}: {
  trigger: string;
  title: string;
  description: string;
  confirm: string;
  pendingLabel: string;
  run: (reason: string) => Promise<unknown>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const action = useInvoiceAction(() => run(reason.trim()), () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), next || (setReason(""), setProblem(null), action.reset()))}>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        {trigger}
      </Button>
      <DialogContent title={title} description={description}>
        <div className="mt-4 grid gap-2">
          <Label htmlFor={`${id}-reason`}>Reason</Label>
          <Input id={`${id}-reason`} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} aria-invalid={problem ? true : undefined} />
        </div>
        {(problem || action.isError) && (
          <Alert tone="danger" className="mt-4">
            {problem ?? errorText(action.error, "That didn't work. Try again.")}
          </Alert>
        )}
        <DialogButtons
          confirm={confirm}
          keep="Keep it"
          pending={action.isPending}
          pendingLabel={pendingLabel}
          onConfirm={() => (reason.trim().length < 3 ? setProblem("Give a short reason.") : (setProblem(null), action.mutate()))}
        />
      </DialogContent>
    </Dialog>
  );
}

function VoidInvoice({ invoice }: { invoice: InvoiceDetail }) {
  const practice = usePractice();
  const api = useApi();
  const hasPayments = invoice.paidPaise > 0 || invoice.payments.some((p) => p.refunds.some((r) => r.status === "pending"));
  return (
    <ReasonDialog
      trigger="Void"
      title={`Void ${invoice.number}?`}
      description={
        hasPayments
          ? "Money paid against this invoice still stands. Refund it (or reverse a payment recorded in error) first, then void it."
          : "It stays on record, marked void, and keeps its number. Its sessions can be billed again, and you can reissue it as a new draft."
      }
      confirm="Void invoice"
      pendingLabel="Voiding…"
      run={(reason) => api.post(`v1/practices/${practice.practiceId}/invoices/${invoice.id}/void`, { reason })}
    />
  );
}

function ReversePayment({ invoiceId, paymentId, label }: { invoiceId: string; paymentId: string; label: string }) {
  const practice = usePractice();
  const api = useApi();
  return (
    <span className="print:hidden">
      <ReasonDialog
        trigger="Reverse"
        title={`Reverse the ${label} payment?`}
        description="Use this for a payment recorded in error. It stays on record, marked reversed, and no longer counts."
        confirm="Reverse payment"
        pendingLabel="Reversing…"
        run={(reason) => api.post(`v1/practices/${practice.practiceId}/invoices/${invoiceId}/payments/${paymentId}/reverse`, { reason })}
      />
    </span>
  );
}

/**
 * A link the client pays from, without an account. Front desk copies it and
 * sends it themselves. KashCare shows it once and keeps only a hash.
 */
function PaymentLink({ invoice, owed }: { invoice: InvoiceDetail; owed: number }) {
  const practice = usePractice();
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<PaymentLinkCreated | null>(null);
  const [copied, setCopied] = useState(false);
  const base = `v1/practices/${practice.practiceId}/invoices/${invoice.id}/payment-link`;
  const create = useInvoiceAction(() => api.post(base, {}, paymentLinkCreatedSchema), (link) => link && setCreated(link));
  const cancel = useInvoiceAction(() => api.post(`${base}/${invoice.paymentLink?.id ?? ""}/cancel`, {}), () => setOpen(false));
  const reset = () => {
    setCreated(null);
    setCopied(false);
    create.reset();
    cancel.reset();
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const current = invoice.paymentLink;
  const failure = create.error ?? cancel.error;
  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), next || reset())}>
      <Button type="button" variant="secondary" size="sm" onClick={() => setOpen(true)}>
        <Link2 aria-hidden="true" /> Payment link
      </Button>
      {created ? (
        <DialogContent
          title="Link ready to share"
          description={`Send it to the client yourself, by message or email. Anyone with the link can see this invoice and pay it, so send it only to them.`}
        >
          <div className="mt-4 grid gap-3">
            <Label htmlFor="pay-link-address">Link</Label>
            <div className="flex gap-2">
              <Input id="pay-link-address" readOnly value={payLinkAddress(created.token)} onFocus={(event) => event.currentTarget.select()} className="font-mono text-xs" />
              <Button type="button" variant="secondary" onClick={() => void copy(payLinkAddress(created.token))} aria-live="polite">
                {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />} {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p className="text-sm text-foreground-2">
              It works until {formatDateTime(created.expiresAt)}, or until the invoice is paid. You won&apos;t see this link again; if it&apos;s lost, make a new one.
            </p>
            <SendByMessage clientId={invoice.clientId} kind="payment_link" token={created.token} />
            <div className="flex justify-end">
              <DialogClose asChild>
                <Button type="button">Done</Button>
              </DialogClose>
            </div>
          </div>
        </DialogContent>
      ) : (
        <DialogContent
          title="Payment link"
          description={`The client opens it on their phone or computer and pays the ${formatMoney(owed)} owed by UPI or card, without an account. The payment shows here once the gateway confirms it.`}
        >
          <div className="mt-4 grid gap-3">
            {current ? (
              <p className="text-[15px] text-foreground">
                A link made {formatDateTime(current.createdAt)} works until {formatDateTime(current.expiresAt)}. It can&apos;t be shown again: make a new one
                to copy it, and the old one stops working.
              </p>
            ) : (
              <p className="text-[15px] text-foreground">The link works for 7 days. Making a new link later stops this one working.</p>
            )}
            <Alert tone="info">Online payments use a test gateway for now. No real money moves.</Alert>
            {failure && <Alert tone="danger">{errorText(failure, "That didn't work. Try again.")}</Alert>}
            <div className="mt-1 flex flex-wrap justify-end gap-2">
              {current && (
                <Button type="button" variant="ghost" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
                  {cancel.isPending ? "Cancelling…" : "Cancel the link"}
                </Button>
              )}
              <Button type="button" disabled={create.isPending} onClick={() => create.mutate()}>
                {create.isPending ? "Making the link…" : current ? "Make a new link" : "Make a link"}
              </Button>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

/** Money given back: part or all of one payment, with a reason. */
function RefundPayment({ invoiceId, payment, refundable }: { invoiceId: string; payment: InvoiceDetail["payments"][number]; refundable: number }) {
  const practice = usePractice();
  const api = useApi();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(paiseToInput(refundable));
  const [method, setMethod] = useState<PaymentMethod>(payment.method);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const refund = useInvoiceAction(
    (body: object) => api.post(`v1/practices/${practice.practiceId}/invoices/${invoiceId}/payments/${payment.id}/refunds`, body, refundCreatedSchema),
    () => setOpen(false)
  );
  const reset = () => {
    setAmount(paiseToInput(refundable));
    setMethod(payment.method);
    setReason("");
    setProblem(null);
    refund.reset();
  };
  const submit = () => {
    const paise = parseRupees(amount);
    if (paise === null || paise <= 0) return setProblem("Enter the amount to refund, like 500.");
    if (paise > refundable) return setProblem(`At most ${formatMoney(refundable)} can be refunded from this payment.`);
    if (reason.trim().length < 3) return setProblem("Give a short reason.");
    setProblem(null);
    refund.mutate({ amountPaise: paise, reason: reason.trim(), method: payment.online ? null : method });
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (setOpen(next), next || reset())}>
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Refund
      </Button>
      <DialogContent
        title={`Refund from the ${formatMoney(payment.amountPaise)} payment`}
        description={
          payment.online
            ? `The money goes back to the client's ${PAYMENT_METHODS[payment.method]} through the gateway. Up to ${formatMoney(refundable)} can be refunded.`
            : `Record money you have given back. Up to ${formatMoney(refundable)} can be refunded. What's owed on the invoice goes up by the same amount.`
        }
      >
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-amount`}>Amount (₹)</Label>
            <Input id={`${id}-amount`} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className="tabular-nums" />
          </div>
          {!payment.online && (
            <div className="grid gap-1.5">
              <Label htmlFor={`${id}-method`}>Given back by</Label>
              <Select id={`${id}-method`} value={method} onChange={(event) => setMethod(paymentMethodSchema.safeParse(event.target.value).data ?? payment.method)}>
                {Object.entries(PAYMENT_METHODS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor={`${id}-reason`}>Reason</Label>
            <Input id={`${id}-reason`} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
          </div>
        </div>
        {(problem || refund.isError) && (
          <Alert tone="danger" className="mt-4">
            {problem ?? errorText(refund.error, "We couldn't refund it. Try again.")}
          </Alert>
        )}
        <DialogButtons confirm="Refund" pending={refund.isPending} pendingLabel="Refunding…" onConfirm={submit} />
      </DialogContent>
    </Dialog>
  );
}

function Reissue({ invoice }: { invoice: InvoiceDetail }) {
  const practice = usePractice();
  const api = useApi();
  const navigate = useNavigate();
  const reissue = useInvoiceAction(
    () => api.post(`v1/practices/${practice.practiceId}/invoices/${invoice.id}/reissue`, {}, createdIdSchema),
    (created) => created && navigate(`/p/${practice.practiceId}/billing/invoices/${created.id}/edit`)
  );
  return (
    <>
      {reissue.isError && <span className="text-sm text-danger">{errorText(reissue.error, "We couldn't reissue it.")}</span>}
      <Button type="button" size="sm" disabled={reissue.isPending} onClick={() => reissue.mutate()}>
        {reissue.isPending ? "Making a draft…" : "Reissue as a new draft"}
      </Button>
    </>
  );
}

function DialogButtons({
  confirm,
  keep = "Cancel",
  pending,
  pendingLabel,
  onConfirm,
}: {
  confirm: string;
  keep?: string;
  pending: boolean;
  pendingLabel: string;
  onConfirm: () => void;
}) {
  return (
    <div className="mt-5 flex justify-end gap-2">
      <DialogClose asChild>
        <Button type="button" variant="secondary">
          {keep}
        </Button>
      </DialogClose>
      <Button type="button" disabled={pending} onClick={onConfirm}>
        {pending ? pendingLabel : confirm}
      </Button>
    </div>
  );
}
