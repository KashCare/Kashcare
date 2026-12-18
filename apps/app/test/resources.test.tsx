import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiRequestError } from "@/lib/api";
import { formatBytes } from "@/lib/resources";
import {
  CLIENT_ID,
  CLINIC,
  fakeApi,
  fakeAuth,
  meWith,
  paths,
  RESOURCE_FILE_ID,
  RESOURCE_LINK_ID,
  RESOURCE_PRIVATE_ID,
  RESOURCES,
  SESSION,
  SHARE_ID,
  SHARE_TOKEN,
  SHARED_FILE,
} from "./fakes";
import { renderApp } from "./render";

const practice = `/p/${CLINIC.practiceId}`;
const library = `${practice}/resources`;
const clientPage = `${practice}/clients/${CLIENT_ID}`;
const as = (roles: (typeof CLINIC)["roles"][number][] | string[], answers: Parameters<typeof fakeApi>[0] = {}) =>
  fakeApi({ "v1/me": [meWith({ ...CLINIC, roles: roles as never })], ...answers });
const OPEN = "PUBLIC v1/public/resource-links/open";
const FILE = "PUBLIC DOWNLOAD v1/public/resource-links/file";

let created: Blob[] = [];
beforeEach(() => {
  created = [];
  // jsdom has no object URLs; record what would have been saved.
  URL.createObjectURL = vi.fn((blob: Blob) => {
    created.push(blob);
    return "blob:fictional";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("the resource library", () => {
  it("appears in the navigation and lists what's in the library, with rights and storage", async () => {
    renderApp({ path: library, auth: fakeAuth(SESSION), api: fakeApi() });
    expect(await screen.findByRole("heading", { name: "Resources", level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Resources" }).length).toBeGreaterThan(0);
    expect(await screen.findByRole("heading", { name: "Fictional sleep diary" })).toBeInTheDocument();
    expect(screen.getByText(/PDF · 240 KB, added 15 Dec 2026 by Dr Fictional Rao/)).toBeInTheDocument();
    expect(screen.getByText("2 active links")).toBeInTheDocument();
    expect(screen.getByText("For practitioners only")).toBeInTheDocument();
    expect(screen.getByText("Source: Example Open Media, CC BY")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "File storage used" })).toBeInTheDocument();
    expect(screen.getByText("Files use 241 KB of 100.0 MB")).toBeInTheDocument();
    // Archived resources are kept apart.
    expect(screen.queryByText("Fictional old handout")).not.toBeInTheDocument();
    const link = screen.getAllByRole("link", { name: "Open link" })[0];
    expect(link).toHaveAttribute("href", "https://example.test/fictional-breathing");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows archived resources on their own, and finds by search", async () => {
    renderApp({ path: `${library}?show=archived`, auth: fakeAuth(SESSION), api: fakeApi() });
    expect(await screen.findByText("Fictional old handout")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "In the library" }));
    await user.type(screen.getByRole("searchbox", { name: "Search resources" }), "breathing");
    expect(screen.getByText("Fictional breathing video")).toBeInTheDocument();
    expect(screen.queryByText("Fictional sleep diary")).not.toBeInTheDocument();
  });

  it("explains an empty library", async () => {
    renderApp({ path: library, auth: fakeAuth(SESSION), api: fakeApi({ [paths.resources]: [{ resources: [], allowance: { usedBytes: 0, limitBytes: 104_857_600 } }] }) });
    expect(await screen.findByRole("heading", { name: "No resources yet" })).toBeInTheDocument();
    expect(screen.getByText(/only shareable ones can go to clients/)).toBeInTheDocument();
  });

  it("adds a link with its rights", async () => {
    const api = fakeApi({ [`POST ${paths.resources}`]: [{ id: RESOURCE_LINK_ID }] });
    renderApp({ path: library, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add a resource" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Never put client information here/)).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText("A link"));
    await user.click(within(dialog).getByRole("button", { name: "Add resource" }));
    expect(await within(dialog).findByText("Use a full address starting with https://.")).toBeInTheDocument();
    expect(within(dialog).getByText("Choose what rights the practice has over it.")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText("Address"), "https://example.test/fictional-grounding");
    await user.type(within(dialog).getByLabelText("Title"), "Fictional grounding audio");
    await user.selectOptions(within(dialog).getByLabelText("Rights"), "open_licence");
    await user.click(within(dialog).getByRole("button", { name: "Add resource" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        paths.resources,
        { kind: "link", url: "https://example.test/fictional-grounding", title: "Fictional grounding audio", rights: "open_licence" },
        expect.anything()
      )
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("starts the next resource with an empty form", async () => {
    const api = fakeApi({ [`POST ${paths.resources}`]: [{ id: RESOURCE_LINK_ID }] });
    renderApp({ path: library, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add a resource" }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByLabelText("A link"));
    await user.type(within(dialog).getByLabelText("Address"), "https://example.test/fictional-one");
    await user.type(within(dialog).getByLabelText("Title"), "Fictional one");
    await user.type(within(dialog).getByLabelText(/Description/), "Only for the first");
    await user.selectOptions(within(dialog).getByLabelText("Rights"), "own_work");
    await user.click(within(dialog).getByRole("button", { name: "Add resource" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Add a resource" }));
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("A file (PDF, PNG or JPEG)")).toBeChecked();
    expect(within(dialog).getByLabelText("Title")).toHaveValue("");
    expect(within(dialog).getByLabelText(/Description/)).toHaveValue("");
    expect(within(dialog).getByLabelText("Rights")).toHaveValue("");
  });

  it("uploads a file as form data, and checks type and size first", async () => {
    const api = fakeApi({ [`UPLOAD ${paths.resources}/files`]: [{ id: RESOURCE_FILE_ID }] });
    renderApp({ path: library, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup({ applyAccept: false });
    await user.click(await screen.findByRole("button", { name: "Add a resource" }));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByLabelText("File");

    await user.upload(input, new File(["MZ"], "tool.exe", { type: "application/octet-stream" }));
    expect(within(dialog).getByText("Choose a PDF, PNG or JPEG file.")).toBeInTheDocument();
    const big = new File(["x"], "big.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: 11 * 1024 * 1024 });
    await user.upload(input, big);
    expect(within(dialog).getByText("That file is 11.0 MB. Files can be up to 10 MB.")).toBeInTheDocument();

    const pdf = new File(["%PDF-1.4 fictional"], "Fictional thought record.pdf", { type: "application/pdf" });
    await user.upload(input, pdf);
    // The title starts as the file's name.
    expect(within(dialog).getByLabelText("Title")).toHaveValue("Fictional thought record");
    await user.selectOptions(within(dialog).getByLabelText("Rights"), "own_work");
    await user.type(within(dialog).getByLabelText(/Source or credit/), "Written by the practice");
    await user.click(within(dialog).getByRole("button", { name: "Add resource" }));
    await waitFor(() => expect(api.upload).toHaveBeenCalled());
    const [path, form] = api.upload.mock.calls[0];
    expect(path).toBe(`${paths.resources}/files`);
    expect(Object.fromEntries([...form.entries()].filter(([key]) => key !== "file"))).toEqual({
      kind: "file",
      title: "Fictional thought record",
      rights: "own_work",
      source: "Written by the practice",
    });
    expect((form.get("file") as File).name).toBe("Fictional thought record.pdf");
  });

  it("shows the server's reason when an upload is refused", async () => {
    const api = fakeApi({
      [`UPLOAD ${paths.resources}/files`]: [new ApiRequestError(422, "resource_quota_exceeded", "This practice's files would go over 100 MB.")],
    });
    renderApp({ path: library, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add a resource" }));
    const dialog = await screen.findByRole("dialog");
    await user.upload(within(dialog).getByLabelText("File"), new File(["%PDF-"], "Fictional handout.pdf", { type: "application/pdf" }));
    await user.selectOptions(within(dialog).getByLabelText("Rights"), "own_work");
    await user.click(within(dialog).getByRole("button", { name: "Add resource" }));
    expect(await within(dialog).findByText("This practice's files would go over 100 MB.")).toBeInTheDocument();
  });

  it("downloads a file under its own name", async () => {
    const api = fakeApi({ [`DOWNLOAD ${paths.resources}/${RESOURCE_FILE_ID}/file`]: [new Blob(["%PDF-"])] });
    renderApp({ path: library, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    const card = (await screen.findByRole("heading", { name: "Fictional sleep diary" })).closest("div.grid") as HTMLElement;
    await user.click(within(card.parentElement as HTMLElement).getByRole("button", { name: "Download" }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(api.download).toHaveBeenCalledWith(`${paths.resources}/${RESOURCE_FILE_ID}/file`);
  });

  it("edits only what the user may change, and warns when links would stop", async () => {
    const api = fakeApi({ [`PUT ${paths.resources}/${RESOURCE_FILE_ID}`]: [RESOURCES.resources[0]] });
    renderApp({ path: library, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Fictional sleep diary" });
    // Two editable in the library (the breathing video belongs to someone else).
    expect(screen.getAllByRole("button", { name: "Edit" })).toHaveLength(2);
    await user.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    const dialog = await screen.findByRole("dialog", { name: "Edit resource" });
    expect(within(dialog).getByText(/To change the file itself, add a new resource/)).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText("Rights"), "practitioner_only");
    expect(within(dialog).getByText("The 2 links shared with clients will stop working.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith(
        `${paths.resources}/${RESOURCE_FILE_ID}`,
        { title: "Fictional sleep diary", rights: "practitioner_only", description: "A week of sleep and wake times to fill in." },
        expect.anything()
      )
    );
  });

  it("archives with a warning about shared links", async () => {
    const api = fakeApi({ [`POST ${paths.resources}/${RESOURCE_FILE_ID}/archive`]: [undefined] });
    renderApp({ path: library, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Fictional sleep diary" });
    await user.click(screen.getAllByRole("button", { name: "Archive" })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/The 2 links shared with clients will stop working, and stay cancelled if you restore it/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Archive" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`${paths.resources}/${RESOURCE_FILE_ID}/archive`, {}));
  });

  it("lets owners and clinic admins remove a file for good, with a reason", async () => {
    const api = as(["clinic_admin"], { [`POST ${paths.resources}/${RESOURCE_FILE_ID}/remove-file`]: [undefined] });
    renderApp({ path: library, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Fictional sleep diary" });
    await user.click(screen.getByRole("button", { name: "Remove file" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/can't be recovered/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Remove file" }));
    expect(await within(dialog).findByText("Give a short reason (at least 3 characters).")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Reason"), "Uploaded by mistake");
    await user.click(within(dialog).getByRole("button", { name: "Remove file" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`${paths.resources}/${RESOURCE_FILE_ID}/remove-file`, { reason: "Uploaded by mistake" }));
  });

  it("is read-only for front desk, and clinicians can't remove files", async () => {
    renderApp({ path: library, auth: fakeAuth(SESSION), api: as(["front_desk"], { [paths.resources]: [{ ...RESOURCES, resources: RESOURCES.resources.map((r) => ({ ...r, canEdit: false })) }] }) });
    await screen.findByRole("heading", { name: "Fictional sleep diary" });
    expect(screen.queryByRole("button", { name: "Add a resource" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove file" })).not.toBeInTheDocument();
    expect(screen.getByText(/Clinicians share them with clients/)).toBeInTheDocument();
  });
});

describe("sharing with a client", () => {
  it("lists what's been shared, with opens and status", async () => {
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api: fakeApi() });
    const section = (await screen.findByRole("heading", { name: "Resources shared" })).closest("section") as HTMLElement;
    expect(await within(section).findByText("Fictional sleep diary")).toBeInTheDocument();
    expect(within(section).getByText(/opened 2 times, last 17 Dec/)).toBeInTheDocument();
    expect(within(section).getByText("Active")).toBeInTheDocument();
    expect(within(section).getByText("Cancelled")).toBeInTheDocument();
    expect(within(section).getAllByRole("button", { name: "Cancel link" })).toHaveLength(1);
  });

  it("offers only shareable resources, and shows the link once", async () => {
    const api = fakeApi({ [`POST ${paths.shares}`]: [{ id: SHARE_ID, token: SHARE_TOKEN, expiresAt: "2027-01-17T05:30:00Z" }] });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Share a resource" }));
    const dialog = await screen.findByRole("dialog");
    const select = await within(dialog).findByLabelText("Resource");
    const options = within(select).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Choose a resource", "Fictional sleep diary · file", "Fictional breathing video · link"]);
    expect(within(dialog).getByText("Resources for practitioners only aren't listed.")).toBeInTheDocument();
    expect(within(select).queryByRole("option", { name: /clinician reference/ })).not.toBeInTheDocument();
    await user.selectOptions(select, RESOURCE_FILE_ID);
    await user.selectOptions(within(dialog).getByLabelText("Link works for"), "7");
    await user.click(within(dialog).getByRole("button", { name: "Make link" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(paths.shares, { resourceId: RESOURCE_FILE_ID, validDays: 7 }, expect.anything()));
    const ready = await screen.findByRole("dialog", { name: "Link ready to share" });
    expect(within(ready).getByLabelText("Link")).toHaveValue(`${window.location.origin}/resource#${SHARE_TOKEN}`);
    expect(within(ready).getByText(/You won't see this link again/)).toBeInTheDocument();
    expect(RESOURCE_PRIVATE_ID).not.toBe(RESOURCE_FILE_ID);
  });

  it("cancels a link", async () => {
    const api = fakeApi({ [`POST ${paths.shares}/${SHARE_ID}/cancel`]: [undefined] });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    const section = (await screen.findByRole("heading", { name: "Resources shared" })).closest("section") as HTMLElement;
    await user.click(await within(section).findByRole("button", { name: "Cancel link" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel link" }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`${paths.shares}/${SHARE_ID}/cancel`, {}));
  });

  it("isn't shown to roles that aren't the client's clinicians", async () => {
    const api = as(["front_desk"]);
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    await screen.findByRole("heading", { name: "Episodes" });
    expect(screen.queryByRole("heading", { name: "Resources shared" })).not.toBeInTheDocument();
    expect(api.get.mock.calls.some(([path]) => path === paths.shares)).toBe(false);
  });
});

describe("the page a client opens", () => {
  const openShared = (hash: string, api = fakeApi()) => {
    window.history.replaceState(null, "", `/resource${hash}`);
    return renderApp({ path: "/resource", auth: fakeAuth(null), api });
  };

  it("takes the secret from the address, removes it, and shows the resource without the client's details", async () => {
    const api = fakeApi({ [OPEN]: [SHARED_FILE], [FILE]: [new Blob(["%PDF-"])] });
    openShared(`#${SHARE_TOKEN}`, api);
    expect(await screen.findByRole("heading", { name: "Fictional sleep diary" })).toBeInTheDocument();
    expect(window.location.hash).toBe("");
    expect(api.postPublic).toHaveBeenCalledWith("v1/public/resource-links/open", { token: SHARE_TOKEN }, expect.anything());
    expect(screen.getByText("Shared with you by Fictional Valley Clinic.")).toBeInTheDocument();
    expect(screen.getByText(`sleep-diary.pdf · PDF, ${formatBytes(245_760)}`)).toBeInTheDocument();
    expect(screen.getByText(/This link works until 15 Jan 2027/)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Download" }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(api.downloadPublic).toHaveBeenCalledWith("v1/public/resource-links/file", { token: SHARE_TOKEN });
  });

  it("opens a link resource in a new tab, saying it leaves KashCare", async () => {
    const api = fakeApi({ [OPEN]: [{ ...SHARED_FILE, kind: "link", url: "https://example.test/fictional-breathing", fileName: null, mimeType: null, sizeBytes: null }] });
    openShared(`#${SHARE_TOKEN}`, api);
    const link = await screen.findByRole("link", { name: "Open the link" });
    expect(link).toHaveAttribute("href", "https://example.test/fictional-breathing");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText(/a site outside KashCare/)).toBeInTheDocument();
  });

  it("says plainly when a link can't be used", async () => {
    openShared(`#${SHARE_TOKEN}`, fakeApi({ [OPEN]: [new ApiRequestError(404, "link_unavailable", "x")] }));
    expect(await screen.findByRole("heading", { name: "This link can't be used" })).toBeInTheDocument();
    expect(screen.getByText(/Ask your clinician for a new one/)).toBeInTheDocument();
  });

  it("asks for the link again when there's no secret", async () => {
    const api = fakeApi();
    openShared("", api);
    expect(await screen.findByRole("heading", { name: "Open the link again" })).toBeInTheDocument();
    expect(api.postPublic).not.toHaveBeenCalled();
  });
});
