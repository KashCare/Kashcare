import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CAMPUS, CLINIC, fakeApi, fakeAuth, SESSION } from "./fakes";
import { renderApp } from "./render";

const path = `/p/${CLINIC.practiceId}/clients`;
const lastQuery = (api: ReturnType<typeof fakeApi>) => (api.get.mock.lastCall?.[2] as { query: Record<string, unknown> }).query;

describe("client list", () => {
  it("shows the clients the API returns, with consent and session details", async () => {
    renderApp({ path, auth: fakeAuth(SESSION) });
    expect(await screen.findByText("2 clients")).toBeInTheDocument();
    expect(screen.getAllByText("Fictional Meera").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Consent on file").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No consent").length).toBeGreaterThan(0);
    expect(screen.getAllByText("18 Dec, 11:00 am").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Not assigned").length).toBeGreaterThan(0);
  });

  it("asks for active clients by default and searches after typing stops", async () => {
    const api = fakeApi();
    renderApp({ path, auth: fakeAuth(SESSION), api });
    await screen.findByText("2 clients");
    expect(lastQuery(api)).toEqual({ search: undefined, status: "active" });
    await userEvent.setup().type(screen.getByLabelText("Search"), "  meera ");
    await waitFor(() => expect(lastQuery(api)).toEqual({ search: "meera", status: "active" }));
  });

  it("filters by status, and 'All' asks for every status", async () => {
    const api = fakeApi();
    renderApp({ path, auth: fakeAuth(SESSION), api });
    await screen.findByText("2 clients");
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Status"), "discharged");
    await waitFor(() => expect(lastQuery(api)).toEqual({ search: undefined, status: "discharged" }));
    await user.selectOptions(screen.getByLabelText("Status"), "all");
    await waitFor(() => expect(lastQuery(api)).toEqual({ search: undefined, status: undefined }));
  });

  it("reads filters from the address, so a list can be bookmarked", async () => {
    const api = fakeApi();
    renderApp({ path: `${path}?q=kabir&status=archived`, auth: fakeAuth(SESSION), api });
    await screen.findByText("2 clients");
    expect(lastQuery(api)).toEqual({ search: "kabir", status: "archived" });
    expect(screen.getByLabelText("Search")).toHaveValue("kabir");
  });

  it("tells an empty practice apart from a search with no results", async () => {
    renderApp({ path, auth: fakeAuth(SESSION), api: fakeApi({ clients: [{ clients: [] }] }) });
    expect(await screen.findByText("No clients yet")).toBeInTheDocument();
    await userEvent.setup().type(screen.getByLabelText("Search"), "zz");
    expect(await screen.findByText("No clients match")).toBeInTheDocument();
  });

  it("says students in a campus practice", async () => {
    renderApp({ path: `/p/${CAMPUS.practiceId}/clients`, auth: fakeAuth(SESSION) });
    expect(await screen.findByRole("heading", { name: "Students" })).toBeInTheDocument();
    expect(await screen.findByText("2 students")).toBeInTheDocument();
  });
});
