import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { createBrowserRouter, createMemoryRouter, Outlet, RouterProvider, type RouteObject } from "react-router";

import { AuthProvider, useAuth, type AuthAdapter } from "@/auth/auth";
import { ApiRequestError, createApiClient, type ApiClient } from "@/lib/api";
import { ApiProvider } from "@/lib/services";
import { FullPageStatus, RequireAuth } from "@/routes/shell";

/** Screens load on demand: the first page only downloads what it needs. */
export const routes: RouteObject[] = [
  {
    id: "root",
    Component: Outlet,
    HydrateFallback: () => <FullPageStatus>Loading…</FullPageStatus>,
    children: [
      { path: "/sign-in", lazy: async () => ({ Component: (await import("@/routes/sign-in")).SignInPage }) },
      { path: "/verify", lazy: async () => ({ Component: (await import("@/routes/verify")).VerifyPage }) },
      // Public: a client completing an assessment link. No account, no shell.
      { path: "/complete", lazy: async () => ({ Component: (await import("@/routes/complete")).CompleteAssessmentPage }) },
      // Public: a client paying an invoice from a payment link. No account, no shell.
      { path: "/pay", lazy: async () => ({ Component: (await import("@/routes/pay")).PayInvoicePage }) },
      // Public: a client opening a resource their clinician shared. No account, no shell.
      { path: "/resource", lazy: async () => ({ Component: (await import("@/routes/shared-resource")).SharedResourcePage }) },
      {
        Component: RequireAuth,
        children: [
          { index: true, lazy: async () => ({ Component: (await import("@/routes/practices")).PracticesPage }) },
          {
            path: "/p/:practiceId",
            lazy: async () => ({ Component: (await import("@/routes/practice-layout")).PracticeLayout }),
            children: [
              { index: true, lazy: async () => ({ Component: (await import("@/routes/practice-index")).PracticeIndex }) },
              { path: "clients", lazy: async () => ({ Component: (await import("@/routes/clients")).ClientsPage }) },
              { path: "clients/:clientId", lazy: async () => ({ Component: (await import("@/routes/client")).ClientPage }) },
              {
                path: "clients/:clientId/assessments/new",
                lazy: async () => ({ Component: (await import("@/routes/record-assessment")).RecordAssessmentPage }),
              },
              { path: "clients/:clientId/report", lazy: async () => ({ Component: (await import("@/routes/report")).ReportPage }) },
              { path: "billing", lazy: async () => ({ Component: (await import("@/routes/billing")).BillingPage }) },
              { path: "billing/settings", lazy: async () => ({ Component: (await import("@/routes/billing-settings")).BillingSettingsPage }) },
              { path: "billing/reports", lazy: async () => ({ Component: (await import("@/routes/billing-reports")).BillingReportsPage }) },
              { path: "billing/new", lazy: async () => ({ Component: (await import("@/routes/invoice-editor")).InvoiceEditorPage }) },
              { path: "billing/invoices/:invoiceId", lazy: async () => ({ Component: (await import("@/routes/invoice")).InvoicePage }) },
              {
                path: "billing/invoices/:invoiceId/edit",
                lazy: async () => ({ Component: (await import("@/routes/invoice-editor")).InvoiceEditorPage }),
              },
              { path: "settings/reminders", lazy: async () => ({ Component: (await import("@/routes/reminder-settings")).ReminderSettingsPage }) },
              { path: "resources", lazy: async () => ({ Component: (await import("@/routes/resources")).ResourcesPage }) },
              { path: "assessments", lazy: async () => ({ Component: (await import("@/routes/assessments")).AssessmentsPage }) },
              {
                path: "assessments/:assessmentId",
                lazy: async () => ({ Component: (await import("@/routes/assessment-detail")).AssessmentDetailPage }),
              },
            ],
          },
          { path: "/account", lazy: async () => ({ Component: (await import("@/routes/account")).AccountPage }) },
          { path: "*", lazy: async () => ({ Component: (await import("@/routes/not-found")).NotFoundPage }) },
        ],
      },
    ],
  },
];

/** API refusals that mean the session is no longer usable. */
const SESSION_ENDED = new Set(["not_authenticated", "token_expired", "token_invalid", "token_not_a_user"]);

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Never retry refusals (signed out, forbidden, not found); retry network blips twice.
        retry: (failures, error) =>
          failures < 2 && !(error instanceof ApiRequestError && error.status >= 400 && error.status < 500),
        refetchOnWindowFocus: false,
      },
    },
  });
}

/**
 * Keeps cached practice data tied to the signed-in user: it is dropped on
 * sign-out or when a different user signs in, and an API refusal of the
 * session signs the user out.
 */
function SessionGuard() {
  const { state, signOut } = useAuth();
  const queryClient = useQueryClient();
  const userId = state.status === "signed_in" ? state.session.userId : null;
  const previous = useRef<string | null>(null);

  useEffect(() => {
    if (previous.current !== userId) queryClient.clear();
    previous.current = userId;
  }, [userId, queryClient]);

  useEffect(
    () =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== "updated" || event.action.type !== "error") return;
        const error = event.action.error;
        if (error instanceof ApiRequestError && error.status === 401 && SESSION_ENDED.has(error.code)) void signOut("expired");
      }),
    [queryClient, signOut]
  );
  return null;
}

function WithApi({ apiUrl, children, client }: { apiUrl: string; children: React.ReactNode; client?: ApiClient }) {
  const { getAccessToken } = useAuth();
  const api = useMemo(() => client ?? createApiClient(apiUrl, getAccessToken), [client, apiUrl, getAccessToken]);
  return <ApiProvider client={api}>{children}</ApiProvider>;
}

type AppProps = {
  auth: AuthAdapter;
  apiUrl: string;
  /** Tests: an in-memory router at this path, an API fake and a query client. */
  initialPath?: string;
  api?: ApiClient;
  queryClient?: QueryClient;
};

export function App({ auth, apiUrl, initialPath, api, queryClient: given }: AppProps) {
  const [queryClient] = useState(() => given ?? makeQueryClient());
  const [router] = useState(() =>
    initialPath ? createMemoryRouter(routes, { initialEntries: [initialPath] }) : createBrowserRouter(routes)
  );
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider adapter={auth}>
        <SessionGuard />
        <WithApi apiUrl={apiUrl} client={api}>
          <RouterProvider router={router} />
        </WithApi>
      </AuthProvider>
    </QueryClientProvider>
  );
}
