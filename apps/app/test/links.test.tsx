import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiRequestError } from "@/lib/api";
import { CLIENT_DETAIL, CLINIC, EPISODE_ID, fakeApi, fakeAuth, LINK_FORM, LINK_ID, LINK_TOKEN, meWith, paths, PHQ9_ID, SESSION } from "./fakes";
import { renderApp } from "./render";

const practice = `/p/${CLINIC.practiceId}`;
const clientPage = `${practice}/clients/${CLIENT_DETAIL.client.id}`;
const DESK = { ...CLINIC, roles: ["front_desk" as const] };
const UNAVAILABLE = new ApiRequestError(404, "link_unavailable", "This link can't be used.");

/** Opens /complete the way a client would: with the secret in the #fragment. */
function openLink(hash: string, api = fakeApi()) {
  window.history.replaceState(null, "", `/complete${hash}`);
  return renderApp({ path: "/complete", auth: fakeAuth(null), api });
}

afterEach(() => window.history.replaceState(null, "", "/"));

describe("sending a link", () => {
  it("makes a link, shows it once with its expiry, and refreshes the list", async () => {
    const created = { id: LINK_ID, token: LINK_TOKEN, expiresAt: "2026-12-24T05:30:00Z" };
    const api = fakeApi({ [`POST ${paths.links}`]: [created] });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Send a link" }));
    const dialog = await screen.findByRole("dialog", { name: "Send a link" });

    await user.click(within(dialog).getByRole("button", { name: "Make link" }));
    expect(await within(dialog).findByText("Choose a scale.")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await within(dialog).findByRole("option", { name: /PHQ-9/ });
    await user.selectOptions(within(dialog).getByLabelText("Scale"), PHQ9_ID);
    await user.click(within(dialog).getByRole("button", { name: "Make link" }));

    const ready = await screen.findByRole("dialog", { name: "Link ready to share" });
    expect(api.post).toHaveBeenCalledWith(paths.links, { assessmentId: PHQ9_ID, episodeId: EPISODE_ID }, expect.anything());
    expect(within(ready).getByLabelText("Link")).toHaveValue(`${window.location.origin}/complete#${LINK_TOKEN}`);
    expect(within(ready).getByText(/works once, until 24 Dec, 11:00 am/)).toBeInTheDocument();
    expect(within(ready).getByText(/You won't see this link again/)).toBeInTheDocument();
    await waitFor(() => expect(api.get.mock.calls.filter(([path]) => path === paths.links).length).toBeGreaterThan(1));
  });

  it("copies the link to the clipboard", async () => {
    const api = fakeApi({ [`POST ${paths.links}`]: [{ id: LINK_ID, token: LINK_TOKEN, expiresAt: "2026-12-24T05:30:00Z" }] });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    await user.click(await screen.findByRole("button", { name: "Send a link" }));
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByRole("option", { name: /PHQ-9/ });
    await user.selectOptions(within(dialog).getByLabelText("Scale"), PHQ9_ID);
    await user.click(within(dialog).getByRole("button", { name: "Make link" }));
    await user.click(await screen.findByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/complete#${LINK_TOKEN}`);
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });

  it("lists the links sent, and cancels a waiting one", async () => {
    const cancelPath = `${paths.links}/${LINK_ID}/cancel`;
    const api = fakeApi({ [`POST ${cancelPath}`]: [undefined] });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    const card = (await screen.findByRole("heading", { name: "Links sent" })).parentElement!;
    expect(within(card).getByText("Waiting")).toBeInTheDocument();
    expect(within(card).getByText("Completed")).toBeInTheDocument();
    expect(within(card).getAllByRole("button", { name: "Cancel link" })).toHaveLength(1);

    await user.click(within(card).getByRole("button", { name: "Cancel link" }));
    const dialog = await screen.findByRole("dialog", { name: "Cancel this link?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel link" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledWith(cancelPath, {});
  });

  it("marks results the client completed themselves", async () => {
    renderApp({ path: clientPage, auth: fakeAuth(SESSION) });
    expect(await screen.findByText("Completed by the client")).toBeInTheDocument();
    expect(screen.getByText(/link sent by/)).toHaveTextContent("link sent by Dr Fictional Iyer");
  });

  it("offers no link or report to front desk", async () => {
    const api = fakeApi({ "v1/me": [meWith(DESK)] });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    expect(await screen.findByRole("heading", { name: "Fictional Meera" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send a link" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Print report/ })).not.toBeInTheDocument();
  });
});

describe("completing a link", () => {
  it("removes the secret from the address bar before anything else", async () => {
    const api = fakeApi({ [`PUBLIC ${paths.open}`]: [LINK_FORM] });
    openLink(`#${LINK_TOKEN}`, api);
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(await screen.findByRole("heading", { name: "Rosenberg Self-Esteem Scale" })).toBeInTheDocument();
    expect(api.postPublic).toHaveBeenCalledWith(paths.open, { token: LINK_TOKEN }, expect.anything());
    expect(api.get).not.toHaveBeenCalled();
  });

  it("shows the questions, the privacy notice and the helplines, and no client details", async () => {
    openLink(`#${LINK_TOKEN}`, fakeApi({ [`PUBLIC ${paths.open}`]: [LINK_FORM] }));
    expect(await screen.findByText(/No one is watching as you answer/)).toBeInTheDocument();
    expect(screen.getByText(/works once, until 23 Dec 2026/)).toBeInTheDocument();
    expect(screen.getAllByRole("group")).toHaveLength(10);
    expect(screen.getByRole("link", { name: /14416/ })).toHaveAttribute("href", "tel:14416");
    expect(screen.getByRole("link", { name: /112/ })).toHaveAttribute("href", "tel:112");
    expect(screen.queryByText(/Fictional Meera/)).not.toBeInTheDocument();
  });

  it("asks for every answer, then sends them and shows no score", async () => {
    const api = fakeApi({ [`PUBLIC ${paths.open}`]: [LINK_FORM], [`PUBLIC ${paths.submit}`]: [undefined] });
    openLink(`#${LINK_TOKEN}`, api);
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Rosenberg Self-Esteem Scale" });
    await user.click(screen.getByRole("button", { name: "Send my answers" }));
    expect(await screen.findByText(/Answer every item first. Items 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 are not answered yet./)).toBeInTheDocument();
    expect(api.postPublic).toHaveBeenCalledTimes(1);

    for (const group of screen.getAllByRole("group")) await user.click(within(group).getByRole("radio", { name: "Agree" }));
    await user.click(screen.getByRole("button", { name: "Send my answers" }));
    expect(await screen.findByRole("heading", { name: "Thank you" })).toBeInTheDocument();
    expect(api.postPublic).toHaveBeenLastCalledWith(paths.submit, { token: LINK_TOKEN, answers: Array(10).fill(2) });
    expect(screen.getByText(/sent to Fictional Valley Clinic/)).toBeInTheDocument();
    expect(screen.queryByText(/of 30/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /14416/ })).toBeInTheDocument();
  });

  it("says plainly when a link can't be used, with the helplines", async () => {
    openLink(`#${LINK_TOKEN}`, fakeApi({ [`PUBLIC ${paths.open}`]: [UNAVAILABLE] }));
    expect(await screen.findByRole("heading", { name: "This link can't be used" })).toBeInTheDocument();
    expect(screen.getByText(/Ask your clinician for a new one/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /14416/ })).toBeInTheDocument();
  });

  it("asks for the link again when there's no secret, without calling the API", async () => {
    const api = fakeApi();
    openLink("#not-a-token", api);
    expect(await screen.findByRole("heading", { name: "Open the link again" })).toBeInTheDocument();
    expect(window.location.hash).toBe("");
    expect(api.postPublic).not.toHaveBeenCalled();
  });

  it("keeps the answers when sending fails because the link stopped working", async () => {
    const api = fakeApi({ [`PUBLIC ${paths.open}`]: [LINK_FORM], [`PUBLIC ${paths.submit}`]: [UNAVAILABLE] });
    openLink(`#${LINK_TOKEN}`, api);
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Rosenberg Self-Esteem Scale" });
    for (const group of screen.getAllByRole("group")) await user.click(within(group).getByRole("radio", { name: "Disagree" }));
    await user.click(screen.getByRole("button", { name: "Send my answers" }));
    expect(await screen.findByText(/Ask your clinician for a new one/)).toBeInTheDocument();
    expect(screen.getAllByRole("radio", { name: "Disagree", checked: true })).toHaveLength(10);
  });
});

describe("assessment report", () => {
  const reportPage = `${clientPage}/report`;

  it("lays out every result with how it was taken, the bands and sources", async () => {
    const { api } = renderApp({ path: reportPage, auth: fakeAuth(SESSION) });
    expect(await screen.findByRole("heading", { name: "Assessment report" })).toBeInTheDocument();
    expect(screen.getByText("Fictional Meera (KC-0001)")).toBeInTheDocument();
    expect(screen.getByText("Confidential health information")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /Patient Health Questionnaire-9/ })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "11 of 27" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Moderate" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "In session" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Completed by the client (link)" })).toBeInTheDocument();
    expect(await screen.findByText(/Source: Kroenke K/)).toBeInTheDocument();
    expect(await screen.findByText(/item 9 .* was answered “More than half the days”/)).toBeInTheDocument();
    expect(screen.getByText(/They are not a diagnosis/)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith(paths.report, expect.anything(), expect.anything());
  });

  it("prints with the browser", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    renderApp({ path: reportPage, auth: fakeAuth(SESSION) });
    await userEvent.setup().click(await screen.findByRole("button", { name: "Print or save as PDF" }));
    expect(print).toHaveBeenCalledOnce();
  });

  it("isn't available to front desk", async () => {
    const api = fakeApi({ "v1/me": [meWith(DESK)] });
    renderApp({ path: reportPage, auth: fakeAuth(SESSION), api });
    expect(await screen.findByText(/for the client's clinicians only/)).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith(paths.report, expect.anything(), expect.anything());
  });
});
