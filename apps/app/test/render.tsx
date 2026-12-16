import { render } from "@testing-library/react";

import { App, makeQueryClient } from "@/app";
import { fakeApi, type fakeAuth } from "./fakes";

/** The app's real query client, with retries made instant. */
export function testQueryClient() {
  const client = makeQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retryDelay: 1 } });
  return client;
}

export function renderApp(options: { path: string; auth: ReturnType<typeof fakeAuth>; api?: ReturnType<typeof fakeApi> }) {
  const queryClient = testQueryClient();
  const api = options.api ?? fakeApi();
  const view = render(<App auth={options.auth} apiUrl="http://api.test" initialPath={options.path} api={api} queryClient={queryClient} />);
  return { ...view, api, queryClient };
}
