import { checkoutSchema, mockGatewayPayResponseSchema, payInvoiceSchema, type Checkout, type PayInvoice } from "@kashcare/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, CreditCard, FlaskConical, Smartphone } from "lucide-react";
import { useState, type ReactNode } from "react";

import { BrandMark, Credit } from "@/components/brand";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiRequestError } from "@/lib/api";
import { formatMoney } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/services";

const TOKEN = /^[0-9a-f]{64}$/;

/**
 * Reads the link's secret from the #fragment once, then removes it from the
 * address bar and history. Fragments never reach a server, so the secret
 * stays out of access logs; it goes to the API only in request bodies.
 */
function useLinkToken() {
  const [token] = useState(() => {
    const value = window.location.hash.slice(1);
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
    return TOKEN.test(value) ? value : null;
  });
  return token;
}

function Page({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-dvh bg-background px-4 py-8 sm:py-12">
      <div className="mx-auto grid w-full max-w-xl gap-5">
        <BrandMark />
        {children}
        <div className="text-center">
          <Credit />
        </div>
      </div>
    </main>
  );
}

const UNAVAILABLE = "This link can't be used. It may have expired or been cancelled, or the invoice was withdrawn. Ask the practice for a new one.";
const retryable = (failures: number, error: unknown) => failures < 2 && !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500);

/** Where a client pays an invoice from a link the practice sent. No account needed. */
export function PayInvoicePage() {
  const api = useApi();
  const token = useLinkToken();
  const invoice = useQuery({
    queryKey: ["pay-link"],
    queryFn: () => api.postPublic("v1/public/payment-links/open", { token }, payInvoiceSchema),
    enabled: token !== null,
    gcTime: 0,
    staleTime: Infinity,
    retry: retryable,
  });

  if (token === null) {
    return (
      <Page>
        <title>Pay an invoice | KashCare</title>
        <Card>
          <h1 className="text-[26px] font-semibold text-foreground">Open the link again</h1>
          <p className="mt-1.5 text-[15px] text-foreground-2">
            For your privacy this page doesn&apos;t keep your link. Open it again from the message the practice sent you.
          </p>
        </Card>
      </Page>
    );
  }
  if (invoice.isPending) {
    return (
      <Page>
        <div className="h-64 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading" />
      </Page>
    );
  }
  if (invoice.isError || !invoice.data) {
    const unavailable = invoice.error instanceof ApiRequestError && (invoice.error.code === "link_unavailable" || invoice.error.status === 400);
    return (
      <Page>
        <title>Pay an invoice | KashCare</title>
        <Card className="grid gap-3">
          <h1 className="text-[26px] font-semibold text-foreground">{unavailable ? "This link can't be used" : "Something went wrong"}</h1>
          <p className="text-[15px] text-foreground-2">
            {unavailable ? UNAVAILABLE : invoice.error instanceof ApiRequestError ? invoice.error.message : "We couldn't load the invoice."}
          </p>
          {!unavailable && (
            <Button variant="secondary" className="w-fit" onClick={() => void invoice.refetch()}>
              Try again
            </Button>
          )}
        </Card>
      </Page>
    );
  }
  return <Invoice token={token} invoice={invoice.data} onPaid={() => void invoice.refetch()} />;
}

function Invoice({ token, invoice, onPaid }: { token: string; invoice: PayInvoice; onPaid: () => void }) {
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [failed, setFailed] = useState(false);
  const paid = invoice.balancePaise === 0;
  return (
    <Page>
      <title>{`Invoice ${invoice.number} | KashCare`}</title>
      {paid && (
        <Card className="grid gap-2" aria-live="polite">
          <div className="flex items-center gap-2 text-success">
            <CheckCircle2 aria-hidden="true" className="size-6" />
            <h1 className="text-[26px] font-semibold">Paid. Thank you</h1>
          </div>
          <p className="text-[15px] text-foreground-2">
            {invoice.practiceName} has received {formatMoney(invoice.paidPaise)} for invoice {invoice.number}. Nothing more is owed. You can close this page.
          </p>
        </Card>
      )}

      <Card className="grid gap-4" aria-label={`Invoice ${invoice.number}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            {!paid && <h1 className="text-[26px] font-semibold text-foreground">Pay {invoice.practiceName}</h1>}
            <p className="text-[15px] font-semibold text-foreground">{invoice.sellerName ?? invoice.practiceName}</p>
            {invoice.sellerAddress && <p className="whitespace-pre-line text-sm text-foreground-2">{invoice.sellerAddress}</p>}
            {invoice.sellerGstin && <p className="text-sm text-foreground-2">GSTIN {invoice.sellerGstin}</p>}
          </div>
          <dl className="grid grid-cols-[auto_auto] gap-x-3 text-sm sm:text-right">
            <dt className="text-muted">Invoice</dt>
            <dd className="font-semibold text-foreground">{invoice.number}</dd>
            <dt className="text-muted">Issued</dt>
            <dd className="text-foreground">{formatDate(invoice.issuedOn)}</dd>
            {invoice.dueOn && (
              <>
                <dt className="text-muted">Due</dt>
                <dd className="text-foreground">{formatDate(invoice.dueOn)}</dd>
              </>
            )}
          </dl>
        </div>

        <table className="w-full text-left text-[15px]">
          <thead className="border-b border-border text-xs uppercase tracking-wide text-muted">
            <tr>
              <th scope="col" className="py-2 pr-3">Description</th>
              <th scope="col" className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {invoice.lines.map((line, index) => (
              <tr key={index}>
                <td className="py-2 pr-3 text-foreground">
                  {line.description}
                  {line.waived && <span className="ml-2 text-sm text-foreground-2">(waived)</span>}
                </td>
                <td className={`py-2 text-right tabular-nums ${line.waived ? "text-muted line-through" : "text-foreground"}`}>{formatMoney(line.amountPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-[15px] tabular-nums">
          {invoice.totalPaise !== invoice.subtotalPaise && <Row label="Subtotal" value={invoice.subtotalPaise} />}
          {invoice.cgstPaise > 0 && <Row label="CGST" value={invoice.cgstPaise} />}
          {invoice.sgstPaise > 0 && <Row label="SGST" value={invoice.sgstPaise} />}
          {invoice.igstPaise > 0 && <Row label="IGST" value={invoice.igstPaise} />}
          <Row label="Total" value={invoice.totalPaise} strong />
          {invoice.paidPaise > 0 && <Row label="Already paid" value={invoice.paidPaise} />}
          {!paid && <Row label="To pay" value={invoice.balancePaise} strong />}
        </dl>
      </Card>

      {!paid &&
        (!invoice.onlinePayments ? (
          <Alert tone="info">Online payment isn&apos;t available right now. Ask {invoice.practiceName} how to pay.</Alert>
        ) : checkout ? (
          <MockCheckout
            checkout={checkout}
            onDone={(outcome) => {
              setCheckout(null);
              if (outcome === "captured") onPaid();
              else setFailed(true);
            }}
          />
        ) : (
          <ChooseMethod token={token} amount={invoice.balancePaise} failed={failed} expiresAt={invoice.expiresAt} onStarted={(next) => (setFailed(false), setCheckout(next))} />
        ))}
    </Page>
  );
}

function Row({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <>
      <dt className={strong ? "font-semibold text-foreground" : "text-foreground-2"}>{label}</dt>
      <dd className={`text-right ${strong ? "font-semibold text-foreground" : "text-foreground"}`}>{formatMoney(value)}</dd>
    </>
  );
}

function ChooseMethod({
  token,
  amount,
  failed,
  expiresAt,
  onStarted,
}: {
  token: string;
  amount: number;
  failed: boolean;
  expiresAt: string;
  onStarted: (checkout: Checkout) => void;
}) {
  const api = useApi();
  const [method, setMethod] = useState<"upi" | "card">("upi");
  const start = useMutation({
    mutationFn: () => api.postPublic("v1/public/payment-links/checkout", { token, method }, checkoutSchema),
    onSuccess: (checkout) => checkout && onStarted(checkout),
  });
  const refused = start.error instanceof ApiRequestError ? start.error : null;
  return (
    <Card className="grid gap-4">
      <h2 className="text-lg font-semibold text-foreground">Pay {formatMoney(amount)}</h2>
      {failed && <Alert tone="danger">The payment didn&apos;t go through, and no money was taken. You can try again.</Alert>}
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold text-foreground">Pay with</legend>
        {(
          [
            ["upi", "UPI", Smartphone],
            ["card", "Debit or credit card", CreditCard],
          ] as const
        ).map(([value, label, Icon]) => (
          <label
            key={value}
            className="flex cursor-pointer items-center gap-3 rounded-md border border-border px-3 py-2.5 text-[15px] text-foreground has-checked:border-primary has-checked:bg-primary-soft"
          >
            <input type="radio" name="method" value={value} checked={method === value} onChange={() => setMethod(value)} className="accent-primary" />
            <Icon aria-hidden="true" className="size-4 text-foreground-2" /> {label}
          </label>
        ))}
      </fieldset>
      {refused && <Alert tone="danger">{refused.code === "link_unavailable" ? UNAVAILABLE : refused.message}</Alert>}
      {start.isError && !refused && <Alert tone="danger">We couldn&apos;t start the payment. Check your connection and try again.</Alert>}
      <Button type="button" disabled={start.isPending} onClick={() => start.mutate()} className="w-full sm:w-fit">
        {start.isPending ? "Starting…" : `Continue to pay ${formatMoney(amount)}`}
      </Button>
      <p className="text-sm text-muted">This link works until {formatDate(expiresAt)}.</p>
    </Card>
  );
}

/**
 * Stands in for a payment gateway's own checkout page. It says plainly that
 * it is a test: no money moves. Whatever is chosen here, the payment counts
 * only when the gateway's signed callback reaches KashCare.
 */
function MockCheckout({ checkout, onDone }: { checkout: Checkout; onDone: (outcome: "captured" | "failed") => void }) {
  const api = useApi();
  const pay = useMutation({
    mutationFn: (outcome: "success" | "failure") => api.postPublic("v1/public/mock-gateway/pay", { orderId: checkout.orderId, outcome }, mockGatewayPayResponseSchema),
    onSuccess: (result) => result && onDone(result.status),
  });
  return (
    <section aria-labelledby="gateway-heading" className="grid gap-4 rounded-lg border-2 border-dashed border-warning bg-warning-bg p-6">
      <div className="flex items-center gap-2 text-warning">
        <FlaskConical aria-hidden="true" className="size-5" />
        <h2 id="gateway-heading" className="text-lg font-semibold">
          Test payment gateway
        </h2>
      </div>
      <p className="text-[15px] text-foreground">
        KashCare doesn&apos;t take real payments yet. This page stands in for a payment gateway: no money moves, and nothing is charged. Choose what
        should happen.
      </p>
      <p className="text-[15px] font-semibold tabular-nums text-foreground">Amount: {formatMoney(checkout.amountPaise)}</p>
      {pay.isError && <Alert tone="danger">{pay.error instanceof ApiRequestError ? pay.error.message : "That didn't work. Try again."}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pay.isPending} onClick={() => pay.mutate("success")}>
          {pay.isPending ? "Working…" : `Pay ${formatMoney(checkout.amountPaise)} (test)`}
        </Button>
        <Button type="button" variant="secondary" disabled={pay.isPending} onClick={() => pay.mutate("failure")}>
          Make it fail (test)
        </Button>
      </div>
    </section>
  );
}
