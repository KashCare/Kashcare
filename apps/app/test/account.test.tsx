import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { fakeAuth, SESSION, VALID_CODE } from "./fakes";
import { renderApp } from "./render";

describe("account: two-step verification", () => {
  it("sets up an authenticator app with a QR code and a confirming code", async () => {
    const auth = fakeAuth(SESSION);
    renderApp({ path: "/account", auth });
    expect(await screen.findByRole("heading", { name: "Signed in as" })).toBeInTheDocument();
    expect(screen.getAllByText(SESSION.email!).length).toBeGreaterThan(0);
    expect(await screen.findByText("Off")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Set up two-step verification" }));
    expect(await screen.findByAltText("QR code for your authenticator app")).toBeInTheDocument();
    expect(screen.getByText("FICTIONALSECRET234")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Code from the app"), "000000");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That code didn't work.");

    await user.type(screen.getByLabelText("Code from the app"), VALID_CODE);
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("On")).toBeInTheDocument();
    expect(auth.mfa.confirm).toHaveBeenLastCalledWith("factor-new", VALID_CODE);
  });

  it("cancelling a half-finished setup removes it", async () => {
    const auth = fakeAuth(SESSION);
    renderApp({ path: "/account", auth });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Set up two-step verification" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(auth.mfa.remove).toHaveBeenCalledWith("factor-new");
    expect(await screen.findByRole("button", { name: "Set up two-step verification" })).toBeInTheDocument();
  });

  it("turns it off only after confirming", async () => {
    const auth = fakeAuth(SESSION, { factors: [{ id: "factor-1", name: "Authenticator app", status: "verified", createdAt: "2026-12-01T05:00:00Z" }] });
    renderApp({ path: "/account", auth });
    expect(await screen.findByText("Authenticator app added 1 Dec 2026.")).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Turn off" }));
    await user.click(await screen.findByRole("button", { name: "Keep it on" }));
    expect(auth.mfa.remove).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Turn off" }));
    const dialog = await screen.findByRole("dialog", { name: "Turn off two-step verification?" });
    await user.click(dialog.querySelector("button:last-of-type")!);
    expect(await screen.findByText("Off")).toBeInTheDocument();
    expect(auth.mfa.remove).toHaveBeenCalledWith("factor-1");
  });
});
