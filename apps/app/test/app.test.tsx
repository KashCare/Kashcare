import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiRequestError } from "@/lib/api";
import { CAMPUS, CLINIC, fakeApi, fakeAuth, ME, meWith, SESSION, VALID_CODE } from "./fakes";
import { renderApp } from "./render";

const signIn = async (password = "a-fictional-password") => {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Email"), "asha.fictional@example.test");
  await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  return user;
};

afterEach(() => vi.restoreAllMocks());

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
    const auth = fakeAuth(null, { signIn: { ok: false, reason: "invalid_credentials" } });
    renderApp({ path: "/sign-in", auth });
    await signIn("wrong-password");
    expect(await screen.findByRole("alert")).toHaveTextContent("That email and password don't match an account.");
    expect(auth.signIn).toHaveBeenCalledWith("asha.fictional@example.test", "wrong-password");
    expect(screen.getByLabelText("Password")).toHaveValue("");
  });

  it("signs in and lists the practices from the API", async () => {
    renderApp({ path: "/sign-in", auth: fakeAuth(null) });
    await signIn();
    expect(await screen.findByRole("heading", { name: "Your practices" })).toBeInTheDocument();
    const clinic = await screen.findByRole("link", { name: /Fictional Valley Clinic/ });
    expect(clinic).toHaveAttribute("href", `/p/${CLINIC.practiceId}/clients`);
    expect(screen.getByText("Campus counselling · Demo practice (fictional data)")).toBeInTheDocument();
  });

  it("returns to the page asked for after signing in, and only within the app", async () => {
    renderApp({ path: "/somewhere", auth: fakeAuth(null) });
    await signIn();
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });

  it("keeps the page's query after signing in", async () => {
    const api = fakeApi({ "v1/me": [meWith({ ...CLINIC, roles: ["front_desk"] })] });
    renderApp({ path: `/p/${CLINIC.practiceId}/billing?show=draft`, auth: fakeAuth(null), api });
    await signIn();
    expect(await screen.findByRole("button", { name: "Drafts" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("two-step verification at sign-in", () => {
  it("asks for the code before showing anything, and accepts the right one", async () => {
    const auth = fakeAuth(null, { mfaOnSignIn: true });
    const { api } = renderApp({ path: "/sign-in", auth });
    const user = await signIn();
    expect(await screen.findByRole("heading", { name: "Enter your code" })).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Code"), "12");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Enter the 6-digit code from your authenticator app.")).toBeInTheDocument();
    expect(auth.mfa.verify).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Code"));
    await user.type(screen.getByLabelText("Code"), "654321");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code didn't work.");

    await user.type(screen.getByLabelText("Code"), "123 456");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Your practices" })).toBeInTheDocument();
    expect(auth.mfa.verify).toHaveBeenLastCalledWith(VALID_CODE);
  });

  it("keeps a half-signed-in user out of the app", async () => {
    renderApp({ path: `/p/${CLINIC.practiceId}/clients`, auth: fakeAuth({ ...SESSION, needsMfa: true }) });
    expect(await screen.findByRole("heading", { name: "Enter your code" })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Use a different account" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });
});

describe("app shell", () => {
  it("opens a user's only practice directly, without a practice list or switcher", async () => {
    renderApp({ path: "/", auth: fakeAuth(SESSION), api: fakeApi({ "v1/me": [meWith(CLINIC)] }) });
    expect(await screen.findByRole("heading", { name: "Clients" })).toBeInTheDocument();
    const nav = screen.getAllByRole("navigation", { name: "Main" })[0];
    expect(within(nav).getByRole("link", { name: "Clients" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).queryByRole("link", { name: "Practices" })).not.toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Account" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Switch practice/ })).not.toBeInTheDocument();
  });

  it("switches practice and keeps the same page", async () => {
    const { api } = renderApp({ path: `/p/${CLINIC.practiceId}/clients`, auth: fakeAuth(SESSION) });
    expect(await screen.findByText("2 clients")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: /Practice: Fictional Valley Clinic/ })[0]);
    await user.click(await screen.findByRole("menuitem", { name: /Fictional Campus Wellbeing/ }));
    expect(await screen.findByRole("heading", { name: "Students" })).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith(`v1/practices/${CAMPUS.practiceId}/clients`, expect.anything(), expect.anything());
  });

  it("treats a practice the user doesn't belong to as not found, without asking the API for it", async () => {
    const { api } = renderApp({ path: "/p/9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d/clients", auth: fakeAuth(SESSION) });
    expect(await screen.findByRole("heading", { name: "Practice not found" })).toBeInTheDocument();
    expect(api.get.mock.calls.map((call) => call[0])).toEqual(["v1/me"]);
  });

  it("signs out, and forgets everything it had loaded", async () => {
    const auth = fakeAuth(SESSION);
    const { queryClient } = renderApp({ path: `/p/${CLINIC.practiceId}/clients`, auth });
    expect(await screen.findByText("2 clients")).toBeInTheDocument();
    expect(queryClient.getQueryCache().getAll().length).toBeGreaterThan(0);
    await userEvent.setup().click(screen.getAllByRole("button", { name: "Sign out" })[0]);
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(auth.signOut).toHaveBeenCalled();
  });

  it("signs out with an explanation when the API says the session has ended", async () => {
    const api = fakeApi({ "v1/me": [new ApiRequestError(401, "token_expired", "Your session has expired. Sign in again.")] });
    renderApp({ path: "/", auth: fakeAuth(SESSION), api });
    expect(await screen.findByText("Your session ended. Sign in again to continue.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });

  it("retries network failures twice, then explains and retries on request", async () => {
    const offline = new ApiRequestError(0, "network_error", "Can't reach KashCare. Check your connection and try again.");
    const api = fakeApi({ "v1/me": [offline, offline, offline, ME] });
    renderApp({ path: "/", auth: fakeAuth(SESSION), api });
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach KashCare");
    expect(api.get).toHaveBeenCalledTimes(3);
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: /Fictional Valley Clinic/ })).toBeInTheDocument();
  });

  it("shows an honest empty state when the user has no practice", async () => {
    renderApp({ path: "/", auth: fakeAuth(SESSION), api: fakeApi({ "v1/me": [meWith()] }) });
    expect(await screen.findByText("You're not part of a practice yet")).toBeInTheDocument();
  });

  it("signs out after a long time without activity, and says why", async () => {
    const start = Date.now();
    renderApp({ path: `/p/${CLINIC.practiceId}/clients`, auth: fakeAuth(SESSION) });
    expect(await screen.findByText("2 clients")).toBeInTheDocument();
    vi.spyOn(Date, "now").mockReturnValue(start + 16 * 60_000);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText(/You were signed out after 15 minutes without activity/)).toBeInTheDocument();
  });
});

describe("practice context outside a practice", () => {
  it("keeps the last practice in the menu on the account page", async () => {
    renderApp({ path: `/p/${CAMPUS.practiceId}/clients`, auth: fakeAuth(SESSION) });
    expect(await screen.findByText("2 students")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("link", { name: "Account" })[0]);
    expect(await screen.findByRole("heading", { name: "Account" })).toBeInTheDocument();
    const nav = screen.getAllByRole("navigation", { name: "Main" })[0];
    expect(within(nav).getByRole("link", { name: "Students" })).toHaveAttribute("href", `/p/${CAMPUS.practiceId}/clients`);
    expect(screen.getAllByRole("button", { name: /Practice: Fictional Campus Wellbeing/ }).length).toBeGreaterThan(0);
  });
});
