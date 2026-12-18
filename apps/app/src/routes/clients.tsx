import { allows, clientListResponseSchema, type ClientListItem } from "@kashcare/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BellRing, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { formatDateTime, formatShortDate } from "@/lib/format";
import { clientWord, usePractice } from "@/lib/me";
import { useApi } from "@/lib/services";

const STATUSES = { active: "Active", discharged: "Discharged", archived: "Archived", all: "All" } as const;
type StatusFilter = keyof typeof STATUSES;

const CONSENT: Record<NonNullable<ClientListItem["therapyConsent"]> | "none", { label: string; tone: "success" | "warning" | "danger" }> = {
  granted: { label: "Consent on file", tone: "success" },
  pending: { label: "Consent pending", tone: "warning" },
  revoked: { label: "Consent revoked", tone: "danger" },
  none: { label: "No consent", tone: "warning" },
};

const readStatus = (value: string | null): StatusFilter => (value && value in STATUSES ? (value as StatusFilter) : "active");

/** The practice's client list, read through the API. Clinicians see their care-team clients only. */
export function ClientsPage() {
  const practice = usePractice();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const q = (params.get("q") ?? "").slice(0, 80);
  const status = readStatus(params.get("status"));
  const [search, setSearch] = useState(q);
  const word = clientWord(practice);
  const wordOne = clientWord(practice, false).toLowerCase();

  // Update the URL a moment after typing stops.
  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed === q) return;
    const timer = window.setTimeout(() => {
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (trimmed) next.set("q", trimmed);
        else next.delete("q");
        return next;
      }, { replace: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search, q, setParams]);

  const clients = useQuery({
    queryKey: ["clients", practice.practiceId, q, status],
    queryFn: ({ signal }) =>
      api.get(`v1/practices/${practice.practiceId}/clients`, clientListResponseSchema, {
        signal,
        query: { search: q || undefined, status: status === "all" ? undefined : status },
      }),
    placeholderData: keepPreviousData,
  });

  if (!allows(practice.roles, "client", "read")) {
    return (
      <Card>
        <h1 className="text-[26px] font-semibold text-foreground">{word}</h1>
        <p className="mt-1.5 text-[15px] text-foreground-2">Your role in this practice doesn&apos;t include the {wordOne} list.</p>
      </Card>
    );
  }

  const list = clients.data?.clients ?? [];
  const filtered = q !== "" || status !== "active";

  return (
    <div className="grid gap-5">
      <title>{`${word} · ${practice.practiceName} | KashCare`}</title>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold text-foreground">{word}</h1>
          <p className="mt-1 text-[15px] text-foreground-2">{practice.practiceName}</p>
        </div>
        {allows(practice.roles, "practice", "update", "all") && (
          <Button asChild variant="secondary" size="sm">
            <Link to={`/p/${practice.practiceId}/settings/reminders`}>
              <BellRing aria-hidden="true" /> Appointment reminders
            </Link>
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end" role="search">
        <div className="grid flex-1 gap-2">
          <Label htmlFor="client-search">Search</Label>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input
              id="client-search"
              type="search"
              value={search}
              maxLength={80}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name, code or phone"
              className="pl-10"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="grid gap-2 sm:w-48">
          <Label htmlFor="client-status">Status</Label>
          <Select
            id="client-status"
            value={status}
            onChange={(event) =>
              setParams((current) => {
                const next = new URLSearchParams(current);
                if (event.target.value === "active") next.delete("status");
                else next.set("status", event.target.value);
                return next;
              }, { replace: true })
            }
          >
            {Object.entries(STATUSES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {clients.isPending ? (
        <div className="grid gap-2" aria-busy="true" aria-label={`Loading ${word.toLowerCase()}`}>
          {[0, 1, 2].map((key) => (
            <div key={key} className="h-16 animate-pulse rounded-md bg-surface-3" />
          ))}
        </div>
      ) : clients.isError ? (
        <LoadError error={clients.error} what={`the ${wordOne} list`} onRetry={() => void clients.refetch()} />
      ) : list.length === 0 ? (
        <Card>
          <h2 className="text-lg font-semibold text-foreground">{filtered ? `No ${word.toLowerCase()} match` : `No ${word.toLowerCase()} yet`}</h2>
          <p className="mt-1.5 text-[15px] text-foreground-2">
            {filtered
              ? "Try another search or status."
              : `${word} you can see will appear here. For now, ${word.toLowerCase()} are added in the KashCare web app.`}
          </p>
        </Card>
      ) : (
        <section aria-label={`${word} list`} aria-busy={clients.isFetching}>
          <p className="mb-2 text-sm text-foreground-2" aria-live="polite">
            {list.length === 1 ? `1 ${wordOne}` : `${list.length} ${word.toLowerCase()}`}
          </p>
          <div className="hidden overflow-hidden rounded-lg border border-border bg-surface md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 text-xs font-semibold uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3">Name</th>
                  <th scope="col" className="px-4 py-3">Clinician</th>
                  <th scope="col" className="px-4 py-3">Next session</th>
                  <th scope="col" className="px-4 py-3">Last session</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.map((client) => (
                  <tr key={client.id}>
                    <td className="px-4 py-3">
                      <Link
                        to={`/p/${practice.practiceId}/clients/${client.id}`}
                        className="font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline"
                      >
                        {client.name}
                      </Link>
                      <p className="text-xs text-muted">{client.code}</p>
                    </td>
                    <td className="px-4 py-3 text-foreground-2">{client.clinicianName ?? "Not assigned"}</td>
                    <td className="px-4 py-3 text-foreground-2">{client.nextSessionAt ? formatDateTime(client.nextSessionAt) : "Not booked"}</td>
                    <td className="px-4 py-3 text-foreground-2">{formatShortDate(client.lastSessionAt)}</td>
                    <td className="px-4 py-3">
                      <ClientStatus client={client} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-2 md:hidden">
            {list.map((client) => (
              <li key={client.id} className="relative rounded-md border border-border bg-surface p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      to={`/p/${practice.practiceId}/clients/${client.id}`}
                      className="block truncate font-semibold text-foreground underline-offset-4 hover:text-primary hover:underline after:absolute after:inset-0"
                    >
                      {client.name}
                    </Link>
                    <p className="text-xs text-muted">
                      {client.code} · {client.clinicianName ?? "Not assigned"}
                    </p>
                  </div>
                  <ClientStatus client={client} />
                </div>
                <p className="mt-2 text-sm text-foreground-2">
                  Next: {client.nextSessionAt ? formatDateTime(client.nextSessionAt) : "Not booked"}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function ClientStatus({ client }: { client: ClientListItem }) {
  if (client.status !== "active") return <Badge>{STATUSES[client.status]}</Badge>;
  const consent = CONSENT[client.therapyConsent ?? "none"];
  return <Badge tone={consent.tone}>{consent.label}</Badge>;
}
