import { allows, type InvoiceListQuery } from "@kashcare/shared";
import { ChartColumn, Plus, Settings } from "lucide-react";
import { Link, useSearchParams } from "react-router";

import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { INVOICE_STATUS, formatMoney, useInvoices } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { clientWord, usePractice } from "@/lib/me";
import { cn } from "@/lib/utils";

type Filter = NonNullable<InvoiceListQuery["status"]> | "all";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "open", label: "Unpaid" },
  { value: "overdue", label: "Overdue" },
  { value: "draft", label: "Drafts" },
  { value: "paid", label: "Paid" },
  { value: "void", label: "Void" },
  { value: "all", label: "All" },
];
const isFilter = (value: string | null): value is Filter => FILTERS.some((f) => f.value === value);

/** The practice's invoices, unpaid first. For owners, clinic admins and front desk. */
export function BillingPage() {
  const practice = usePractice();
  const [params, setParams] = useSearchParams();
  const raw = params.get("show");
  const filter: Filter = isFilter(raw) ? raw : "open";
  const allowed = allows(practice.roles, "billing", "read", "all");
  const canWrite = allows(practice.roles, "billing", "create", "all");
  const canSettings = allows(practice.roles, "practice", "update", "all");
  const invoices = useInvoices(practice.practiceId, { status: filter === "all" ? undefined : filter }, allowed);
  const base = `/p/${practice.practiceId}/billing`;

  if (!allowed) {
    return (
      <Card>
        <h1 className="text-[26px] font-semibold text-foreground">Billing</h1>
        <p className="mt-1.5 text-[15px] text-foreground-2">
          Billing is for owners, clinic admins and front desk. You can see invoices for your own {clientWord(practice).toLowerCase()} on their pages.
        </p>
      </Card>
    );
  }

  const list = invoices.data?.invoices ?? [];
  return (
    <div className="grid gap-5">
      <title>{`Billing · ${practice.practiceName} | KashCare`}</title>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold text-foreground">Billing</h1>
          <p className="mt-1 text-[15px] text-foreground-2">Invoices for sessions, and payments received.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="secondary" size="sm">
            <Link to={`${base}/reports`}>
              <ChartColumn aria-hidden="true" /> Reports
            </Link>
          </Button>
          <Button asChild variant="secondary" size="sm">
            <Link to={`${base}/settings`}>
              <Settings aria-hidden="true" /> {canSettings ? "Billing settings" : "Billing details"}
            </Link>
          </Button>
          {canWrite && (
            <Button asChild size="sm">
              <Link to={`${base}/new`}>
                <Plus aria-hidden="true" /> New invoice
              </Link>
            </Button>
          )}
        </div>
      </div>

      <nav aria-label="Filter invoices" className="-mx-1 overflow-x-auto">
        <ul className="flex gap-1 px-1">
          {FILTERS.map((f) => (
            <li key={f.value}>
              <button
                type="button"
                aria-pressed={filter === f.value}
                onClick={() => setParams(f.value === "open" ? {} : { show: f.value }, { replace: true })}
                className={cn(
                  "h-9 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition-colors",
                  filter === f.value ? "bg-primary text-on-primary" : "text-foreground-2 hover:bg-surface-3"
                )}
              >
                {f.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {invoices.isPending ? (
        <div className="h-48 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading invoices" />
      ) : invoices.isError ? (
        <LoadError error={invoices.error} what="invoices" onRetry={() => void invoices.refetch()} />
      ) : list.length === 0 ? (
        <Card>
          <p className="text-[15px] text-foreground-2">
            {filter === "open" ? "Nothing waiting to be paid." : "No invoices here."}{" "}
            {canWrite && filter !== "void" ? "Make one from a client's completed sessions with New invoice." : ""}
          </p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-border">
            {list.map((invoice) => {
              const owed = invoice.totalPaise - invoice.paidPaise;
              return (
                <li key={invoice.id}>
                  <Link
                    to={`${base}/invoices/${invoice.id}`}
                    className="grid gap-1 px-5 py-3.5 hover:bg-primary-softer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:grid-cols-[1fr_auto] sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold text-foreground">
                        {invoice.clientName} <span className="font-normal text-muted">· {invoice.clientCode}</span>
                      </p>
                      <p className="text-sm text-foreground-2">
                        {invoice.number ?? "Draft"}
                        {invoice.issuedOn ? ` · issued ${formatDate(invoice.issuedOn)}` : ""}
                        {invoice.dueOn && invoice.status !== "paid" && invoice.status !== "void" ? ` · due ${formatDate(invoice.dueOn)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 sm:justify-end">
                      <p className="text-right">
                        <span className="block font-semibold tabular-nums text-foreground">{formatMoney(invoice.totalPaise)}</span>
                        {invoice.paidPaise > 0 && invoice.status !== "paid" && (
                          <span className="block text-xs tabular-nums text-foreground-2">{formatMoney(owed)} to pay</span>
                        )}
                      </p>
                      {invoice.overdue ? <Badge tone="danger">Overdue</Badge> : <Badge tone={INVOICE_STATUS[invoice.status].tone}>{INVOICE_STATUS[invoice.status].label}</Badge>}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
