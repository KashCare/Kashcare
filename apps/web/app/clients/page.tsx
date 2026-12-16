import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import ClientsView from "./clients-view";
import PracticeShell from "@/app/components/practice/practice-shell";
import ClientDirectory, { type DirectoryFilters } from "../components/practice/client-directory";
import { LoadFailed, PageSkeleton, resolvePractice } from "../components/practice/practice-gate";
import { allows } from "@/app/lib/permissions";
import { logError } from "@/app/lib/log";
import { indiaToday, isClinician, isFrontOffice, listClients, listClinicians } from "@/app/lib/server/practice-data";
import { TENANCY_ENABLED } from "@/app/lib/server/tenancy";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ClientsPage({ searchParams }: { searchParams: SearchParams }) {
  if (!TENANCY_ENABLED) {
    return (
      <Suspense fallback={null}>
        <ClientsView />
      </Suspense>
    );
  }
  return (
    <PracticeShell active="clients">
      <Suspense fallback={<PageSkeleton />}>
        <Directory searchParams={searchParams} />
      </Suspense>
    </PracticeShell>
  );
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readFilters(params: Record<string, string | string[] | undefined>): DirectoryFilters {
  const status = first(params.status);
  const clinician = first(params.clinician);
  return {
    q: first(params.q).trim().slice(0, 80),
    status: status === "discharged" || status === "archived" || status === "all" ? status : "active",
    clinician: UUID.test(clinician) ? clinician : "",
  };
}

async function Directory({ searchParams }: { searchParams: SearchParams }) {
  const gate = await resolvePractice("/clients");
  if ("fallback" in gate) return gate.fallback;
  const { practice } = gate;
  const filters = readFilters(await searchParams);

  const loaded = await Promise.all([
    listClients(practice, {
      search: filters.q,
      status: filters.status === "all" ? null : filters.status,
      clinicianId: filters.clinician || null,
    }),
    listClinicians(practice.tenantId),
  ]).catch((error) => {
    unstable_rethrow(error);
    logError("clients.list_failed", error, { tenant_id: practice.tenantId });
    return null;
  });
  if (!loaded) return <LoadFailed what="the client list" />;
  const [clients, clinicians] = loaded;
  const frontOffice = isFrontOffice(practice);
  const campus = practice.tenantType === "campus";
  return (
    <ClientDirectory
      clients={clients}
      filters={filters}
      clinicians={clinicians}
      canCreate={allows(practice.roles, "client", "create")}
      canPickClinician={frontOffice}
      // Solo clinicians only ever see their own caseload.
      showClinicianColumn={frontOffice || (isClinician(practice) && clinicians.length > 1)}
      people={campus ? { one: "Student", many: "Students" } : { one: "Client", many: "Clients" }}
      today={indiaToday()}
    />
  );
}
