import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { ApiRequestError } from "@/lib/api";
import {
  CLIENT_DETAIL,
  CLINIC,
  fakeApi,
  fakeAuth,
  LINK_ID,
  LINK_TOKEN,
  meWith,
  MESSAGE_ID,
  MESSAGES,
  NO_PREFERENCES,
  paths,
  PHQ9_ID,
  PREFERENCES,
  REMINDERS,
  SESSION,
} from "./fakes";
import { renderApp } from "./render";

const practice = `/p/${CLINIC.practiceId}`;
const clientPage = `${practice}/clients/${CLIENT_DETAIL.client.id}`;
const remindersPage = `${practice}/settings/reminders`;
const as = (roles: string[], answers: Parameters<typeof fakeApi>[0] = {}) =>
  fakeApi({ "v1/me": [meWith({ ...CLINIC, roles: roles as never })], ...answers });

afterEach(() => window.history.replaceState(null, "", "/"));

const section = async () => (await screen.findByRole("heading", { name: "Messages" })).closest("section")!;

describe("the client's messages", () => {
  it("show what the client agreed to, a test-mode warning, and the messages sent", async () => {
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api: fakeApi() });
    const messages = await section();
    expect(await within(messages).findByText("Yes, to ••3210")).toBeInTheDocument();
    expect(within(messages).getByText("No")).toBeInTheDocument();
    expect(within(messages).getByText(/by Fictional Front Desk · agreed in person/)).toBeInTheDocument();
    expect(within(messages).getByText(/Test mode: messages are recorded here but not delivered/)).toBeInTheDocument();
    expect(within(messages).getByText("Appointment reminder · WhatsApp to ••3210")).toBeInTheDocument();
    expect(within(messages).getByText(MESSAGES.messages[0].body)).toBeInTheDocument();
    expect(within(messages).getByText(/automatic/)).toBeInTheDocument();
    expect(within(messages).getByText("Sent (test)")).toBeInTheDocument();
  });

  it("says nothing is sent until agreement is recorded", async () => {
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api: fakeApi({ [paths.preferences]: [NO_PREFERENCES], [paths.messages]: [{ messages: [] }] }) });
    const messages = await section();
    expect(await within(messages).findByText(/Nothing recorded\. .* gets no messages until their agreement is recorded\./)).toBeInTheDocument();
    expect(within(messages).getByText("No messages sent yet.")).toBeInTheDocument();
  });

  it("records agreement, and asks how the client agreed", async () => {
    const saved = { ...NO_PREFERENCES, email: false, whatsapp: true, howAgreed: "phone", recordedAt: "2026-12-18T06:00:00Z", recordedByName: "Dr Fictional Rao" };
    const api = as(["front_desk"], { [paths.preferences]: [NO_PREFERENCES], [`PUT ${paths.preferences}`]: [saved] });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await within(await section()).findByRole("button", { name: "Change" }));
    const dialog = await screen.findByRole("dialog", { name: "Messages to this client" });
    // No email on file, so email can't be ticked.
    expect(within(dialog).getByRole("checkbox", { name: /Email/ })).toBeDisabled();
    await user.click(within(dialog).getByRole("checkbox", { name: /WhatsApp to ••3210/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Choose how they agreed.")).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalled();

    await user.selectOptions(within(dialog).getByLabelText("How they agreed"), "phone");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.put).toHaveBeenCalledWith(paths.preferences, { whatsapp: true, email: false, howAgreed: "phone" }, expect.anything());
    expect(await within(await section()).findByText(/agreed on the phone/)).toBeInTheDocument();
  });

  it("shows the server's reason when saving fails", async () => {
    const api = fakeApi({
      [`PUT ${paths.preferences}`]: [new ApiRequestError(422, "phone_missing", "Add the client's phone number first.")],
    });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await within(await section()).findByRole("button", { name: "Change" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Add the client's phone number first.");
  });

  it("isn't shown to a role that can't see clients", async () => {
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api: as(["client"]) });
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Messages" })).not.toBeInTheDocument());
  });
});

describe("sending a new link by message", () => {
  const makeLink = async (api: ReturnType<typeof fakeApi>) => {
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Send a link" }));
    const dialog = await screen.findByRole("dialog", { name: "Send a link" });
    await within(dialog).findByRole("option", { name: /PHQ-9/ });
    await user.selectOptions(within(dialog).getByLabelText("Scale"), PHQ9_ID);
    await user.click(within(dialog).getByRole("button", { name: "Make link" }));
    return { user, ready: await screen.findByRole("dialog", { name: "Link ready to share" }) };
  };
  const created = { [`POST ${paths.links}`]: [{ id: LINK_ID, token: LINK_TOKEN, expiresAt: "2026-12-24T05:30:00Z" }] };
  const sent = (status: "sent" | "failed") => ({
    ...MESSAGES.messages[0],
    id: MESSAGE_ID,
    kind: "assessment_link" as const,
    body: "Fictional Valley Clinic has sent you a short questionnaire to fill in: [link] It works once, until 24 Dec 2026.",
    status,
    error: status === "failed" ? "The message couldn't be sent." : null,
    sentAt: status === "sent" ? "2026-12-18T06:00:00Z" : null,
    createdByName: "Dr Fictional Rao",
  });

  it("sends it on a channel the client agreed to, and says where it went", async () => {
    const api = fakeApi({ ...created, [`POST ${paths.messages}`]: [sent("sent")] });
    const { user, ready } = await makeLink(api);
    expect(within(ready).getByText(/Test mode/)).toBeInTheDocument();
    expect(within(ready).queryByRole("button", { name: "Send by Email" })).not.toBeInTheDocument();
    await user.click(await within(ready).findByRole("button", { name: "Send by WhatsApp" }));
    expect(await within(ready).findByText("Recorded as sent by WhatsApp to ••3210 (test mode, not delivered).")).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith(paths.messages, { kind: "assessment_link", token: LINK_TOKEN, channel: "whatsapp" }, expect.anything());
    expect(within(ready).getByRole("button", { name: "Sent by WhatsApp" })).toBeDisabled();
    await waitFor(() => expect(api.get.mock.calls.filter(([path]) => path === paths.messages).length).toBeGreaterThan(1));
  });

  it("warns when it couldn't be sent", async () => {
    const { user, ready } = await makeLink(fakeApi({ ...created, [`POST ${paths.messages}`]: [sent("failed")] }));
    await user.click(await within(ready).findByRole("button", { name: "Send by WhatsApp" }));
    expect(await within(ready).findByText(/It couldn't be sent by WhatsApp\. Copy the link and send it yourself\./)).toBeInTheDocument();
  });

  it("offers only copying when the client hasn't agreed to messages", async () => {
    const { ready } = await makeLink(fakeApi({ ...created, [paths.preferences]: [NO_PREFERENCES] }));
    expect(await within(ready).findByText(/hasn't agreed to messages by WhatsApp or email, so copy the link instead/)).toBeInTheDocument();
    expect(within(ready).queryByRole("button", { name: /Send by/ })).not.toBeInTheDocument();
  });

  it("offers nothing when sending isn't set up", async () => {
    const { ready } = await makeLink(fakeApi({ ...created, [paths.reminders]: [{ ...REMINDERS, messaging: "off" }] }));
    await waitFor(() => expect(within(ready).queryByRole("button", { name: /Send by/ })).not.toBeInTheDocument());
    expect(within(ready).getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });

  it("shows why the server refused", async () => {
    const refused = new ApiRequestError(422, "contact_not_allowed", "The client hasn't agreed to messages this way.");
    const { user, ready } = await makeLink(fakeApi({ ...created, [`POST ${paths.messages}`]: [refused], [paths.preferences]: [PREFERENCES] }));
    await user.click(await within(ready).findByRole("button", { name: "Send by WhatsApp" }));
    expect(await within(ready).findByRole("alert")).toHaveTextContent("The client hasn't agreed to messages this way.");
  });
});

describe("reminder settings", () => {
  it("are linked from the clients page for owners and admins only", async () => {
    renderApp({ path: `${practice}/clients`, auth: fakeAuth(SESSION), api: as(["clinic_admin"]) });
    expect(await screen.findByRole("link", { name: "Appointment reminders" })).toHaveAttribute("href", remindersPage);
  });

  it("aren't linked for clinicians", async () => {
    renderApp({ path: `${practice}/clients`, auth: fakeAuth(SESSION), api: fakeApi() });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Appointment reminders" })).not.toBeInTheDocument();
  });

  it("are changed by an admin", async () => {
    const api = as(["clinic_admin"], { [`PUT ${paths.reminders}`]: [undefined], [paths.reminders]: [REMINDERS, { ...REMINDERS, reminders: "24h_2h" }] });
    renderApp({ path: remindersPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    expect(await screen.findByRole("radio", { name: /^Off/ })).toBeChecked();
    expect(screen.getByText(/Test mode/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: /24 hours and 2 hours before/ }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(api.put).toHaveBeenCalledWith(paths.reminders, { reminders: "24h_2h" });
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /24 hours and 2 hours before/ })).toBeChecked();
  });

  it("are read-only for a clinician", async () => {
    renderApp({ path: remindersPage, auth: fakeAuth(SESSION), api: fakeApi() });
    expect(await screen.findByRole("radio", { name: /^Off/ })).toBeDisabled();
    expect(screen.getByText("Owners and clinic admins change this.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });
});
