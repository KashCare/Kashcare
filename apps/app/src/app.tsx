import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { createBrowserRouter, createMemoryRouter, RouterProvider, type RouteObject } from "react-router";

import { AuthProvider, useAuth, type AuthAdapter } from "@/auth/auth";
import { ApiRequestError, createApiClient, type ApiClient } from "@/lib/api";
import { ApiProvider } from "@/lib/services";
import { HomePage } from "@/routes/home";
import { NotFoundPage } from "@/routes/not-found";
import { RequireAuth } from "@/routes/shell";
import { SignInPage } from "@/routes/sign-in";

export const routes: RouteObject[] = [
  { path: "/sign-in", Component: SignInPage },
  {
    Component: RequireAuth,
    children: [
      { index: true, Component: HomePage },
      { path: "*", Component: NotFoundPage },
    ],
  },
];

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

function WithApi({ apiUrl, children, client }: { apiUrl: string; children: React.ReactNode; client?: ApiClient }) {
  const { getAccessToken } = useAuth();
  const api = useMemo(() => client ?? createApiClient(apiUrl, getAccessToken), [client, apiUrl, getAccessToken]);
  return <ApiProvider client={api}>{children}</ApiProvider>;
}

type AppProps = {
  auth: AuthAdapter;
  apiUrl: string;
  /** Tests: an in-memory router at this path, and an API fake. */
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
        <WithApi apiUrl={apiUrl} client={api}>
          <RouterProvider router={router} />
        </WithApi>
      </AuthProvider>
    </QueryClientProvider>
  );
}
