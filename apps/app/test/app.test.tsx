import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { App, makeQueryClient } from "@/app";
import { ApiRequestError } from "@/lib/api";
import { fakeApi, fakeAuth, ME, SESSION } from "./fakes";

/** The app's real query client, with retries made instant. */
function testQueryClient() {
  const client = makeQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retryDelay: 1 } });
  return client;
}

const renderApp = (options: { path: string; auth: ReturnType<typeof fakeAuth>; api?: ReturnType<typeof fakeApi> }) =>
  render(
    <App
      auth={options.auth}
      apiUrl="http://api.test"
      initialPath={options.path}
      api={options.api ?? fakeApi([ME])}
      queryClient={testQueryClient()}
    />
  );

describe("sign-in", () => {
  it("sends a signed-out visitor to sign-in", async () => {
    renderApp({ path: "/", auth: fakeAuth(null) });
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });

  it("checks the form before contacting Supabase", async () => {
    const auth = fakeAuth(null);
    renderApp({ path: "/sign-in", auth });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Enter your email address.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");

    await user.type(screen.getByLabelText("Email"), "not-an-email");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it("says when the email and password don't match, without saying which", async () => {
    const auth = fakeAuth(null, { ok: false, reason: "invalid_credentials" });
    renderApp({ path: "/sign-in", auth });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "asha.fictional@example.test");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That email and password don't match an account.");
    expect(auth.signIn).toHaveBeenCalledWith("asha.fictional@example.test", "wrong-password");
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("signs in and shows the practices from the API", async () => {
    const api = fakeApi([ME]);
    renderApp({ path: "/sign-in", auth: fakeAuth(null), api });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "  asha.fictional@example.test ");
    await user.type(screen.getByLabelText("Password"), "a-fictional-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Your practices" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Fictional Valley Clinic" })).toBeInTheDocument();
    expect(screen.getByText("Solo practice · Demo practice (fictional data)")).toBeInTheDocument();
    expect(screen.getAllByText("Clinician")).toHaveLength(2);
    expect(api.get).toHaveBeenCalledWith("v1/me", expect.anything(), expect.anything());
  });
});

describe("signed in", () => {
  it("shows an honest empty state when the user has no practice", async () => {
    renderApp({ path: "/", auth: fakeAuth(SESSION), api: fakeApi([{ ...ME, memberships: [] }]) });
    expect(await screen.findByText("You're not part of a practice yet")).toBeInTheDocument();
  });

  it("retries network failures twice, then explains and retries on request", async () => {
    const offline = new ApiRequestError(0, "network_error", "Can't reach KashCare. Check your connection and try again.");
    const api = fakeApi([offline, offline, offline, ME]);
    renderApp({ path: "/", auth: fakeAuth(SESSION), api });
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach KashCare");
    expect(api.get).toHaveBeenCalledTimes(3);
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Fictional Valley Clinic" })).toBeInTheDocument();
  });

  it("does not retry a refusal from the API", async () => {
    const api = fakeApi([new ApiRequestError(401, "token_expired", "Your session has expired. Sign in again.")]);
    renderApp({ path: "/", auth: fakeAuth(SESSION), api });
    expect(await screen.findByRole("alert")).toHaveTextContent("Your session has expired");
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("signs out", async () => {
    const auth = fakeAuth(SESSION);
    renderApp({ path: "/", auth });
    expect(await screen.findByText(SESSION.email!)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(auth.signOut).toHaveBeenCalled();
  });

  it("returns to the page asked for after signing in, and only within the app", async () => {
    renderApp({ path: "/somewhere", auth: fakeAuth(null) });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Email"), "asha.fictional@example.test");
    await user.type(screen.getByLabelText("Password"), "a-fictional-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });

  it("shows not-found for unknown pages", async () => {
    renderApp({ path: "/no/such/page", auth: fakeAuth(SESSION) });
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("link", { name: "Go to your practices" })).toHaveAttribute("href", "/"));
  });
});
