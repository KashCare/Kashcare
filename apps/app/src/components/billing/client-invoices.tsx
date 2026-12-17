import { allows } from "@kashcare/shared";
import { Plus } from "lucide-react";
import { Link } from "react-router";

import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { INVOICE_STATUS, formatMoney, useInvoices } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { usePractice } from "@/lib/me";

/**
 * A client's invoices on their page. Billing roles can start a new one;
 * clinicians see their own clients' invoices without changing them.
 */
export function InvoicesSection({ clientId }: { clientId: string }) {
  const practice = usePractice();
  const canWrite = allows(practice.roles, "billing", "create", "all");
  const invoices = useInvoices(practice.practiceId, { clientId });
  const list = invoices.data?.invoices ?? [];
  const base = `/p/${practice.practiceId}/billing`;

  return (
    <section aria-labelledby="invoices-heading" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="invoices-heading" className="text-lg font-semibold text-foreground">
          Invoices
        </h2>
        {canWrite && (
          <Button asChild variant="secondary" size="sm">
            <Link to={`${base}/new?clientId=${clientId}`}>
              <Plus aria-hidden="true" /> New invoice
            </Link>
          </Button>
        )}
      </div>
      {invoices.isPending ? (
        <div className="h-20 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading invoices" />
      ) : invoices.isError ? (
        <LoadError error={invoices.error} what="invoices" onRetry={() => void invoices.refetch()} />
      ) : list.length === 0 ? (
        <Card>
          <p className="text-[15px] text-foreground-2">No invoices yet.</p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-border">
            {list.map((invoice) => (
              <li key={invoice.id}>
                <Link
                  to={`${base}/invoices/${invoice.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 hover:bg-primary-softer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                >
                  <span className="text-[15px] text-foreground">
                    <span className="font-semibold">{invoice.number ?? "Draft"}</span>
                    {invoice.issuedOn ? <span className="text-foreground-2"> · {formatDate(invoice.issuedOn)}</span> : null}
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-semibold tabular-nums text-foreground">{formatMoney(invoice.totalPaise)}</span>
                    {invoice.overdue ? <Badge tone="danger">Overdue</Badge> : <Badge tone={INVOICE_STATUS[invoice.status].tone}>{INVOICE_STATUS[invoice.status].label}</Badge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}
