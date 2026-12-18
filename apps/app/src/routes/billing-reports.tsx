import { AGEING_BUCKETS, allows, type AgeingBucket, type PaymentMethod } from "@kashcare/shared";
import { ArrowLeft } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";

import { LoadError } from "@/components/load-error";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { PAYMENT_METHODS, financialYear, formatMoney, todayInIndia, useCollections, useGstSummary, useOutstanding } from "@/lib/billing";
import { formatDate } from "@/lib/format";
import { usePractice } from "@/lib/me";
import { cn } from "@/lib/utils";

const REPORTS = [
  { value: "collections", label: "Collections" },
  { value: "outstanding", label: "Outstanding" },
  { value: "gst", label: "GST summary" },
] as const;
type Report = (typeof REPORTS)[number]["value"];
const isReport = (value: string | null): value is Report => REPORTS.some((r) => r.value === value);

/** Billing reports for owners, clinic admins and front desk. */
export function BillingReportsPage() {
  const practice = usePractice();
  const [params, setParams] = useSearchParams();
  const raw = params.get("report");
  const report: Report = isReport(raw) ? raw : "collections";
  const allowed = allows(practice.roles, "billing", "read", "all");
  const base = `/p/${practice.practiceId}/billing`;

  if (!allowed) {
    return (
      <Card>
        <h1 className="text-[26px] font-semibold text-foreground">Billing reports</h1>
        <p className="mt-1.5 text-[15px] text-foreground-2">Billing reports are for owners, clinic admins and front desk.</p>
      </Card>
    );
  }

  return (
    <div className="grid gap-5">
      <title>{`Billing reports · ${practice.practiceName} | KashCare`}</title>
      <Link to={base} className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" /> Billing
      </Link>
      <div>
        <h1 className="text-[26px] font-semibold text-foreground">Billing reports</h1>
        <p className="mt-1 text-[15px] text-foreground-2">Money received, what is still owed, and GST for your accountant.</p>
      </div>
      <nav aria-label="Reports" className="-mx-1 overflow-x-auto">
        <ul className="flex gap-1 px-1">
          {REPORTS.map((r) => (
            <li key={r.value}>
              <button
                type="button"
                aria-pressed={report === r.value}
                onClick={() => setParams(r.value === "collections" ? {} : { report: r.value }, { replace: true })}
                className={cn(
                  "h-9 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold transition-colors",
                  report === r.value ? "bg-primary text-on-primary" : "text-foreground-2 hover:bg-surface-3"
                )}
              >
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {report === "collections" && <Collections />}
      {report === "outstanding" && <Outstanding />}
      {report === "gst" && <GstSummary />}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <p className="text-sm text-foreground-2">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
      {note && <p className="mt-0.5 text-sm text-muted">{note}</p>}
    </div>
  );
}

function Table({ caption, head, children, foot }: { caption: string; head: string[]; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-surface">
      <table className="w-full text-left text-[15px]">
        <caption className="px-4 pt-3 text-left text-base font-semibold text-foreground">{caption}</caption>
        <thead className="border-b border-border text-xs uppercase tracking-wide text-muted">
          <tr>
            {head.map((h, i) => (
              <th key={h} scope="col" className={cn("px-4 py-2", i > 0 && "text-right")}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border tabular-nums">{children}</tbody>
        {foot && <tfoot className="border-t-2 border-border font-semibold tabular-nums">{foot}</tfoot>}
      </table>
    </div>
  );
}

const firstOfMonth = (day: string) => `${day.slice(0, 8)}01`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Collections() {
  const practice = usePractice();
  const id = useId();
  const [from, setFrom] = useState(() => firstOfMonth(todayInIndia()));
  const [to, setTo] = useState(todayInIndia);
  const valid = from !== "" && to !== "" && from <= to;
  const report = useCollections(practice.practiceId, from, to);
  const rows = report.data?.rows ?? [];
  const received = rows.reduce((n, r) => n + r.receivedPaise, 0);
  const refunded = rows.reduce((n, r) => n + r.refundedPaise, 0);
  const byMethod = (Object.keys(PAYMENT_METHODS) as PaymentMethod[])
    .map((method) => {
      const mine = rows.filter((r) => r.method === method);
      return {
        method,
        received: mine.reduce((n, r) => n + r.receivedPaise, 0),
        payments: mine.reduce((n, r) => n + r.payments, 0),
        refunded: mine.reduce((n, r) => n + r.refundedPaise, 0),
      };
    })
    .filter((m) => m.received > 0 || m.refunded > 0);
  const days = [...new Set(rows.map((r) => r.day))].map((day) => {
    const mine = rows.filter((r) => r.day === day);
    return { day, received: mine.reduce((n, r) => n + r.receivedPaise, 0), refunded: mine.reduce((n, r) => n + r.refundedPaise, 0) };
  });

  return (
    <section aria-label="Collections" className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-from`}>From</Label>
          <Input id={`${id}-from`} type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-to`}>To</Label>
          <Input id={`${id}-to`} type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </div>
        <p className="pb-2 text-sm text-muted">Days in India time. Up to a year at a time.</p>
      </div>
      {!valid && <p className="text-sm text-danger">Choose a start date on or before the end date.</p>}
      {report.isError && <LoadError error={report.error} what="the collections report" onRetry={() => void report.refetch()} />}
      {report.isPending && valid && <div className="h-40 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading the report" />}
      {report.data && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Received" value={formatMoney(received)} note={count(rows.reduce((n, r) => n + r.payments, 0), "payment", "payments")} />
            <Stat label="Refunded" value={formatMoney(refunded)} note={count(rows.reduce((n, r) => n + r.refunds, 0), "refund", "refunds")} />
            <Stat label="Net" value={formatMoney(received - refunded)} />
          </div>
          {rows.length === 0 ? (
            <Card>
              <p className="text-[15px] text-foreground-2">
                No payments or refunds between {formatDate(from)} and {formatDate(to)}.
              </p>
            </Card>
          ) : (
            <>
              <Table caption="By method" head={["Method", "Payments", "Received", "Refunded", "Net"]}>
                {byMethod.map((m) => (
                  <tr key={m.method}>
                    <th scope="row" className="px-4 py-2 font-normal text-foreground">
                      {PAYMENT_METHODS[m.method]}
                    </th>
                    <td className="px-4 py-2 text-right text-foreground-2">{m.payments}</td>
                    <td className="px-4 py-2 text-right text-foreground">{formatMoney(m.received)}</td>
                    <td className="px-4 py-2 text-right text-foreground">{formatMoney(m.refunded)}</td>
                    <td className="px-4 py-2 text-right text-foreground">{formatMoney(m.received - m.refunded)}</td>
                  </tr>
                ))}
              </Table>
              <Table
                caption="By day"
                head={["Day", "Received", "Refunded", "Net"]}
                foot={
                  <tr>
                    <th scope="row" className="px-4 py-2 text-left text-foreground">
                      Total
                    </th>
                    <td className="px-4 py-2 text-right">{formatMoney(received)}</td>
                    <td className="px-4 py-2 text-right">{formatMoney(refunded)}</td>
                    <td className="px-4 py-2 text-right">{formatMoney(received - refunded)}</td>
                  </tr>
                }
              >
                {days.map((d) => (
                  <tr key={d.day}>
                    <th scope="row" className="px-4 py-2 font-normal text-foreground">
                      {formatDate(d.day)}
                    </th>
                    <td className="px-4 py-2 text-right text-foreground">{formatMoney(d.received)}</td>
                    <td className="px-4 py-2 text-right text-foreground">{formatMoney(d.refunded)}</td>
                    <td className="px-4 py-2 text-right text-foreground">{formatMoney(d.received - d.refunded)}</td>
                  </tr>
                ))}
              </Table>
            </>
          )}
        </>
      )}
    </section>
  );
}

const BUCKET_LABEL: Record<AgeingBucket, string> = {
  current: "Not yet due",
  "1-30": "1 to 30 days late",
  "31-60": "31 to 60 days late",
  "61-90": "61 to 90 days late",
  "90+": "Over 90 days late",
};

function Outstanding() {
  const practice = usePractice();
  const report = useOutstanding(practice.practiceId);
  if (report.isPending) return <div className="h-40 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading the report" />;
  if (report.isError) return <LoadError error={report.error} what="the outstanding report" onRetry={() => void report.refetch()} />;
  const invoices = report.data.invoices;
  const total = invoices.reduce((n, i) => n + i.balancePaise, 0);
  const late = invoices.filter((i) => i.daysPastDue > 0);
  return (
    <section aria-label="Outstanding" className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Stat label="Owed to the practice" value={formatMoney(total)} note={`${count(invoices.length, "invoice", "invoices")}, as of ${formatDate(report.data.asOf)}`} />
        <Stat label="Past due" value={formatMoney(late.reduce((n, i) => n + i.balancePaise, 0))} note={count(late.length, "invoice", "invoices")} />
      </div>
      <Table
        caption="By age"
        head={["How late", "Invoices", "Owed"]}
        foot={
          <tr>
            <th scope="row" className="px-4 py-2 text-left text-foreground">
              Total
            </th>
            <td className="px-4 py-2 text-right">{invoices.length}</td>
            <td className="px-4 py-2 text-right">{formatMoney(total)}</td>
          </tr>
        }
      >
        {AGEING_BUCKETS.map((bucket) => {
          const mine = invoices.filter((i) => i.bucket === bucket);
          return (
            <tr key={bucket}>
              <th scope="row" className="px-4 py-2 font-normal text-foreground">
                {BUCKET_LABEL[bucket]}
              </th>
              <td className="px-4 py-2 text-right text-foreground-2">{mine.length}</td>
              <td className="px-4 py-2 text-right text-foreground">{formatMoney(mine.reduce((n, i) => n + i.balancePaise, 0))}</td>
            </tr>
          );
        })}
      </Table>
      {invoices.length === 0 ? (
        <Card>
          <p className="text-[15px] text-foreground-2">Nothing is owed. Every issued invoice is paid.</p>
        </Card>
      ) : (
        <Table caption="Invoices with something owing, latest first" head={["Invoice", "Due", "Days late", "Owed"]}>
          {[...invoices]
            .sort((a, b) => b.daysPastDue - a.daysPastDue)
            .map((i) => (
              <tr key={i.invoiceId}>
                <th scope="row" className="px-4 py-2 font-normal">
                  <Link className="font-semibold text-primary underline-offset-4 hover:underline" to={`/p/${practice.practiceId}/billing/invoices/${i.invoiceId}`}>
                    {i.number}
                  </Link>
                  <span className="block text-sm text-foreground-2">{i.clientName}</span>
                </th>
                <td className="px-4 py-2 text-right text-foreground">{i.dueOn ? formatDate(i.dueOn) : "—"}</td>
                <td className="px-4 py-2 text-right text-foreground">{i.daysPastDue > 0 ? i.daysPastDue : "Not yet due"}</td>
                <td className="px-4 py-2 text-right text-foreground">{formatMoney(i.balancePaise)}</td>
              </tr>
            ))}
        </Table>
      )}
    </section>
  );
}

const monthLabel = (month: string) => new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

function GstSummary() {
  const practice = usePractice();
  const id = useId();
  const current = financialYear(todayInIndia());
  const years = [0, 1, 2].map((back) => financialYear(`${Number(current.from.slice(0, 4)) - back}-06-01`));
  const [year, setYear] = useState(current.label);
  const chosen = years.find((y) => y.label === year) ?? current;
  const report = useGstSummary(practice.practiceId, chosen.from, chosen.to);
  const months = report.data?.months ?? [];
  const sum = (key: "invoices" | "taxablePaise" | "cgstPaise" | "sgstPaise" | "igstPaise" | "totalPaise") => months.reduce((n, m) => n + m[key], 0);

  return (
    <section aria-label="GST summary" className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-year`}>Financial year</Label>
          <Select id={`${id}-year`} value={year} onChange={(event) => setYear(event.target.value)}>
            {years.map((y) => (
              <option key={y.label} value={y.label}>
                {y.label} (April to March)
              </option>
            ))}
          </Select>
        </div>
      </div>
      <p className="text-sm text-foreground-2">
        Issued invoices by month of issue. Void invoices are left out. Refunds don&apos;t change these figures: ask your accountant whether a credit note is
        needed. This is a summary to help with your return, not a GST return.
      </p>
      {report.isError && <LoadError error={report.error} what="the GST summary" onRetry={() => void report.refetch()} />}
      {report.isPending && <div className="h-40 animate-pulse rounded-lg bg-surface-3" aria-busy="true" aria-label="Loading the report" />}
      {report.data &&
        (months.length === 0 ? (
          <Card>
            <p className="text-[15px] text-foreground-2">No invoices issued in {chosen.label}.</p>
          </Card>
        ) : (
          <Table
            caption={`Financial year ${chosen.label}`}
            head={["Month", "Invoices", "Taxable value", "CGST", "SGST", "IGST", "Total"]}
            foot={
              <tr>
                <th scope="row" className="px-4 py-2 text-left text-foreground">
                  Total
                </th>
                <td className="px-4 py-2 text-right">{sum("invoices")}</td>
                <td className="px-4 py-2 text-right">{formatMoney(sum("taxablePaise"))}</td>
                <td className="px-4 py-2 text-right">{formatMoney(sum("cgstPaise"))}</td>
                <td className="px-4 py-2 text-right">{formatMoney(sum("sgstPaise"))}</td>
                <td className="px-4 py-2 text-right">{formatMoney(sum("igstPaise"))}</td>
                <td className="px-4 py-2 text-right">{formatMoney(sum("totalPaise"))}</td>
              </tr>
            }
          >
            {months.map((m) => (
              <tr key={m.month}>
                <th scope="row" className="px-4 py-2 font-normal whitespace-nowrap text-foreground">
                  {monthLabel(m.month)}
                </th>
                <td className="px-4 py-2 text-right text-foreground-2">{m.invoices}</td>
                <td className="px-4 py-2 text-right text-foreground">{formatMoney(m.taxablePaise)}</td>
                <td className="px-4 py-2 text-right text-foreground">{formatMoney(m.cgstPaise)}</td>
                <td className="px-4 py-2 text-right text-foreground">{formatMoney(m.sgstPaise)}</td>
                <td className="px-4 py-2 text-right text-foreground">{formatMoney(m.igstPaise)}</td>
                <td className="px-4 py-2 text-right text-foreground">{formatMoney(m.totalPaise)}</td>
              </tr>
            ))}
          </Table>
        ))}
    </section>
  );
}
