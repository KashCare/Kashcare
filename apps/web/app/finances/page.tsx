"use client";

import { useMemo, useState } from "react";
import WorkspaceShell from "../components/workspace/workspace-shell";
import { Icon } from "../components/home/icons";
import { Avatar, Badge, Button, Card, Dialog, EmptyState, Field, PageHeader, Progress, Segmented, StatCard, TabPanel, Tabs, toast } from "../components/ui";
import { DEMO_TODAY, clientById, formatDate, rupees, samplePackages, type Invoice } from "../lib/demo-data";
import { demoActions } from "../lib/demo-store";
import { useInvoices, useSessions } from "../lib/practice";

type Status = "All" | "Due" | "Overdue" | "Paid";
type FinanceTab = "invoices" | "packages";

const statusTone = { paid: "success", due: "warning", overdue: "danger" } as const;
const statusLabel = { paid: "Paid", due: "Due", overdue: "Overdue" } as const;

export default function FinancesPage() {
  const invoices = useInvoices();
  const sessions = useSessions();
  const [tab, setTab] = useState<FinanceTab>("invoices");
  const [status, setStatus] = useState<Status>("All");
  const [query, setQuery] = useState("");
  const [paying, setPaying] = useState<Invoice | null>(null);
  const [method, setMethod] = useState<NonNullable<Invoice["method"]>>("UPI");
  const [saving, setSaving] = useState(false);
  const [reminded, setReminded] = useState<string[]>([]);

  const month = DEMO_TODAY.slice(0, 7);
  const collected = invoices.filter((invoice) => invoice.status === "paid" && invoice.issuedOn.startsWith(month)).reduce((sum, invoice) => sum + invoice.amount, 0);
  const outstanding = invoices.filter((invoice) => invoice.status !== "paid");
  const overdue = invoices.filter((invoice) => invoice.status === "overdue");
  const upcomingValue = sessions.filter((session) => session.status === "scheduled" && session.date >= DEMO_TODAY && session.date.startsWith(month)).reduce((sum, session) => sum + session.fee, 0);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return invoices
      .filter((invoice) => status === "All" || invoice.status === status.toLowerCase())
      .filter((invoice) => !term || `${invoice.number} ${clientById(invoice.clientId)?.name} ${invoice.item}`.toLowerCase().includes(term))
      .sort((a, b) => b.issuedOn.localeCompare(a.issuedOn));
  }, [invoices, query, status]);

  const recordPayment = () => {
    if (!paying) return;
    setSaving(true);
    window.setTimeout(() => {
      demoActions.markInvoicePaid(paying.id);
      setSaving(false);
      setPaying(null);
      toast(`${paying.number} marked paid · ${rupees(paying.amount)} by ${method}`);
    }, 450);
  };

  const remind = (invoice: Invoice) => {
    setReminded((current) => [...current, invoice.id]);
    toast(`Reminder queued for ${clientById(invoice.clientId)?.name} on WhatsApp`);
  };

  return (
    <WorkspaceShell active="finances">
      <div className="ka-container">
        <PageHeader
          eyebrow="Business"
          title="Payments"
          description="Invoices, session packages and reminders. Amounts are sample data in Indian rupees."
          actions={
            <>
              <Button icon="download" onClick={() => toast("Export started (demo)")}>Export CSV</Button>
              <Button variant="primary" icon="plus" onClick={() => toast("Invoices are created automatically after each session (demo)")}>New invoice</Button>
            </>
          }
        />

        <div className="ka-stats">
          <StatCard label={`Collected in ${new Intl.DateTimeFormat("en-IN", { month: "long" }).format(new Date(2026, Number(month.slice(5)) - 1, 1))}`} value={rupees(collected)} icon="rupee" delta="+12% vs Nov" deltaTone="positive" />
          <StatCard label="Outstanding" value={rupees(outstanding.reduce((sum, invoice) => sum + invoice.amount, 0))} icon="clock" hint={`${outstanding.length} invoices`} />
          <StatCard label="Overdue" value={rupees(overdue.reduce((sum, invoice) => sum + invoice.amount, 0))} icon="alert" delta={overdue.length ? `${overdue.length} need a reminder` : "None"} deltaTone={overdue.length ? "negative" : "positive"} />
          <StatCard label="Booked, rest of month" value={rupees(upcomingValue)} icon="calendar" hint="From scheduled sessions" href="/calendar" />
        </div>

        <Tabs
          idPrefix="finance"
          label="Payments sections"
          value={tab}
          onChange={setTab}
          items={[
            { id: "invoices", label: "Invoices", count: invoices.length },
            { id: "packages", label: "Packages", count: samplePackages.length },
          ]}
        />

        <TabPanel idPrefix="finance" active={tab}>
          {tab === "invoices" ? (
            <Card>
              <div className="ka-card__toolbar">
                <Segmented label="Filter by status" options={["All", "Due", "Overdue", "Paid"] as Status[]} value={status} onChange={setStatus} />
                <label className="ka-search">
                  <Icon name="search" />
                  <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search client or invoice" aria-label="Search invoices" />
                </label>
              </div>
              {filtered.length === 0 ? (
                <EmptyState icon="rupee" title="No invoices match" description="Try another status or clear the search." action={<Button size="sm" onClick={() => { setStatus("All"); setQuery(""); }}>Clear filters</Button>} />
              ) : (
                <div className="ka-table-wrap">
                  <table className="ka-dtable ka-dtable--stack">
                    <caption className="sr-only">Invoices, {status.toLowerCase()}</caption>
                    <thead>
                      <tr>
                        <th scope="col">Invoice</th>
                        <th scope="col">Client</th>
                        <th scope="col" className="is-hide-sm">Item</th>
                        <th scope="col" className="is-hide-sm">Due</th>
                        <th scope="col" className="is-num">Amount</th>
                        <th scope="col">Status</th>
                        <th scope="col"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map((invoice) => {
                        const client = clientById(invoice.clientId);
                        return (
                          <tr key={invoice.id}>
                            <td className="ka-num">{invoice.number}<small className="ka-row-sub">{formatDate(invoice.issuedOn)}</small></td>
                            <td>
                              <span className="ka-cell-person">
                                <Avatar initials={client?.initials ?? "?"} size="sm" tone="neutral" />
                                {client?.name}
                              </span>
                            </td>
                            <td className="is-hide-sm">{invoice.item}</td>
                            <td className="is-hide-sm">{formatDate(invoice.dueOn)}</td>
                            <td className="is-num ka-num">{rupees(invoice.amount)}</td>
                            <td>
                              <Badge tone={statusTone[invoice.status]} dot>{statusLabel[invoice.status]}</Badge>
                              {invoice.method && <small className="ka-row-sub">{invoice.method}</small>}
                            </td>
                            <td className="is-actions">
                              {invoice.status !== "paid" && (
                                <div className="ka-button-row">
                                  <Button size="sm" variant="ghost" icon="whatsapp" disabled={reminded.includes(invoice.id)} onClick={() => remind(invoice)} aria-label={`Send reminder for ${invoice.number}`}>
                                    {reminded.includes(invoice.id) ? "Sent" : "Remind"}
                                  </Button>
                                  <Button size="sm" onClick={() => { setMethod("UPI"); setPaying(invoice); }} aria-label={`Record payment for ${invoice.number}`}>Record payment</Button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          ) : (
            <div className="ka-grid-3">
              {samplePackages.map((pack) => {
                const client = clientById(pack.clientId);
                const left = pack.total - pack.used;
                return (
                  <Card key={pack.clientId + pack.name} padded>
                    <div className="ka-package">
                      <Avatar initials={client?.initials ?? "?"} />
                      <div>
                        <strong>{client?.name}</strong>
                        <span className="ka-row-sub">{pack.name}</span>
                      </div>
                      {left <= 2 && <Badge tone="warning">Renew soon</Badge>}
                    </div>
                    <Progress value={pack.used} max={pack.total} label={`${pack.used} of ${pack.total} sessions used`} tone={left <= 2 ? "warning" : "primary"} />
                    <p className="ka-muted ka-small">{pack.used} of {pack.total} sessions used · {left} left</p>
                  </Card>
                );
              })}
            </div>
          )}
        </TabPanel>
      </div>

      <Dialog
        open={paying !== null}
        onClose={() => !saving && setPaying(null)}
        title="Record payment"
        description={paying ? `${paying.number} · ${clientById(paying.clientId)?.name} · ${rupees(paying.amount)}` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPaying(null)} disabled={saving}>Cancel</Button>
            <Button variant="primary" icon="check" loading={saving} onClick={recordPayment}>{saving ? "Saving…" : "Mark as paid"}</Button>
          </>
        }
      >
        <Field label="Payment method">
          <select value={method} onChange={(event) => setMethod(event.target.value as NonNullable<Invoice["method"]>)}>
            <option>UPI</option>
            <option>Card</option>
            <option>Cash</option>
            <option>Bank transfer</option>
          </select>
        </Field>
        <p className="ka-muted ka-small">A receipt is sent to the client automatically (demo: nothing is sent).</p>
      </Dialog>
    </WorkspaceShell>
  );
}
