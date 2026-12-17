import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { ApiRequestError } from "@/lib/api";
import { CLIENT_DETAIL, CLINIC, EPISODE_ID, fakeApi, fakeAuth, meWith, paths, PHQ9, PHQ9_ID, RESULTS, RSES_ID, SESSION } from "./fakes";
import { renderApp } from "./render";

const practice = `/p/${CLINIC.practiceId}`;
const clientPage = `${practice}/clients/${CLIENT_DETAIL.client.id}`;
const DESK = { ...CLINIC, roles: ["front_desk" as const] };

describe("assessment library", () => {
  it("lists the scales with their scoring and licence position", async () => {
    renderApp({ path: `${practice}/assessments`, auth: fakeAuth(SESSION) });
    expect(await screen.findByRole("heading", { name: "Assessments", level: 1 })).toBeInTheDocument();
    const rosenberg = await screen.findByRole("link", { name: /Rosenberg/ });
    expect(rosenberg).toHaveAttribute("href", `${practice}/assessments/${RSES_ID}`);
    expect(within(rosenberg).getByText("0 to 30, total only")).toBeInTheDocument();
    expect(within(screen.getByRole("link", { name: /PHQ-9/ })).getByText("0 to 27, with published severity bands")).toBeInTheDocument();
    expect(screen.getAllByText("Licence not yet reviewed")).toHaveLength(2);
  });

  it("shows a scale's published bands, items, source and licence note", async () => {
    renderApp({ path: `${practice}/assessments/${PHQ9_ID}`, auth: fakeAuth(SESSION) });
    expect(await screen.findByRole("heading", { name: "Patient Health Questionnaire-9" })).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: "Moderately severe" })).toBeInTheDocument();
    expect(screen.getByText(/Thoughts that you would be better off dead/)).toBeInTheDocument();
    expect(screen.getByText("Shown to the clinician when the answer scores 1 or more")).toBeInTheDocument();
    const source = screen.getByRole("link", { name: /Publisher's page/ });
    expect(source).toHaveAttribute("href", "https://www.phqscreeners.com/");
    expect(source).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText(/not legal advice/)).toBeInTheDocument();
  });

  it("says when a scale has no published cut-offs, and which items are reversed", async () => {
    renderApp({ path: `${practice}/assessments/${RSES_ID}`, auth: fakeAuth(SESSION) });
    expect(await screen.findByText(/gives no cut-off scores, so KashCare shows the total only/)).toBeInTheDocument();
    expect(screen.getByText(/3, 5, 8, 9, 10: these count from the other end/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

describe("client page", () => {
  it("shows episodes and results by scale, with totals, bands and flagged items", async () => {
    renderApp({ path: clientPage, auth: fakeAuth(SESSION) });
    expect(await screen.findByRole("heading", { name: "Fictional Meera" })).toBeInTheDocument();
    expect(screen.getByText("2 Nov 2026 onwards")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "PHQ-9" })).toBeInTheDocument();
    expect(screen.getByText("11 of 27")).toBeInTheDocument();
    expect(screen.getByText("· Moderate")).toBeInTheDocument();
    expect(screen.getByText("18 of 30")).toBeInTheDocument();
    expect(screen.getByText("· Total only")).toBeInTheDocument();
    expect(await screen.findByText(/Item 9 \(“Thoughts that you would be better off dead.*”\) was answered “More than half the days”\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Record an assessment/ })).toHaveAttribute("href", `${clientPage}/assessments/new`);
    expect(screen.getByText(/They are not a diagnosis/)).toBeInTheDocument();
  });

  it("offers removal only on results the user recorded", async () => {
    renderApp({ path: clientPage, auth: fakeAuth(SESSION) });
    await screen.findByText("11 of 27");
    expect(screen.getAllByRole("button", { name: "Remove this result" })).toHaveLength(1);
  });

  it("removes a result with a reason and reloads the list", async () => {
    const removePath = `POST ${paths.results}/${RESULTS.results[0].id}/remove`;
    const api = fakeApi({ [removePath]: [undefined], [paths.results]: [RESULTS, { results: [RESULTS.results[1]] }] });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remove this result" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Remove result" }));
    expect(await within(dialog).findByText(/Give a short reason/)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText("Reason"), "Entered for the wrong client");
    await user.click(within(dialog).getByRole("button", { name: "Remove result" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledWith(`${paths.results}/${RESULTS.results[0].id}/remove`, { reason: "Entered for the wrong client" });
    await waitFor(() => expect(screen.queryByText("11 of 27")).not.toBeInTheDocument());
  });

  it("doesn't load results for roles that can't see them", async () => {
    const api = fakeApi({ "v1/me": [meWith(DESK)] });
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api });
    expect(await screen.findByText(/visible to the client's clinicians only/)).toBeInTheDocument();
    expect(api.get.mock.calls.map(([path]) => path)).not.toContain(paths.results);
    expect(screen.queryByRole("link", { name: /Record an assessment/ })).not.toBeInTheDocument();
  });

  it("offers no recording when there is no open episode the user is assigned to", async () => {
    const closed = { ...CLIENT_DETAIL, episodes: [{ ...CLIENT_DETAIL.episodes[0], status: "closed" as const, endDate: "2026-12-01" }] };
    renderApp({ path: clientPage, auth: fakeAuth(SESSION), api: fakeApi({ [paths.client]: [closed] }) });
    await screen.findByText("11 of 27");
    expect(screen.queryByRole("link", { name: /Record an assessment/ })).not.toBeInTheDocument();
  });
});

describe("recording a result", () => {
  const newPath = `${clientPage}/assessments/new`;

  it("asks for a scale, then refuses to save until every item is answered", async () => {
    const api = fakeApi();
    renderApp({ path: newPath, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /PHQ-9/ }));
    expect(await screen.findByText(PHQ9.stem!)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save result" }));
    expect(await screen.findByText(/Items 1, 2, 3, 4, 5, 6, 7, 8, 9 are not answered yet/)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("sends the answers and shows the result the database recorded", async () => {
    const saved = { ...RESULTS.results[0], totalScore: 9, severityBand: "Mild", answers: [1, 1, 1, 1, 1, 1, 1, 1, 1], flaggedItems: [9] };
    const api = fakeApi({ [`POST ${paths.results}`]: [saved] });
    renderApp({ path: `${newPath}?scale=${PHQ9_ID}`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await screen.findByText(PHQ9.stem!);
    for (let item = 1; item <= 9; item += 1) {
      const group = screen.getByRole("group", { name: new RegExp(`^Item ${item}:`) });
      await user.click(within(group).getByRole("radio", { name: "Several days" }));
    }
    await user.click(screen.getByRole("button", { name: "Save result" }));

    expect(await screen.findByRole("heading", { name: "Result saved" })).toBeInTheDocument();
    expect(api.post).toHaveBeenCalledWith(
      paths.results,
      { episodeId: EPISODE_ID, assessmentId: PHQ9_ID, answers: [1, 1, 1, 1, 1, 1, 1, 1, 1] },
      expect.anything()
    );
    expect(screen.getByText("9 of 27")).toBeInTheDocument();
    expect(screen.getByText("Mild")).toBeInTheDocument();
    expect(screen.getByText(/Item 9 .* was answered “Several days”\./)).toBeInTheDocument();
  });

  it("explains a total-only scale when it is saved", async () => {
    const saved = { ...RESULTS.results[1], totalScore: 15 };
    renderApp({ path: `${newPath}?scale=${RSES_ID}`, auth: fakeAuth(SESSION), api: fakeApi({ [`POST ${paths.results}`]: [saved] }) });
    const user = userEvent.setup();
    await screen.findByRole("heading", { name: "Rosenberg" });
    for (const radio of screen.getAllByRole("radio", { name: "Agree" })) await user.click(radio);
    await user.click(screen.getByRole("button", { name: "Save result" }));
    expect(await screen.findByText(/the publisher gives no cut-off scores for this scale/)).toBeInTheDocument();
  });

  it("asks which episode when more than one is open", async () => {
    const second = { ...CLIENT_DETAIL.episodes[0], id: "8d9e0f1a-2b3c-4d4e-9f5a-6b7c8d9e0f1a", startDate: "2026-12-01" };
    const api = fakeApi({ [paths.client]: [{ ...CLIENT_DETAIL, episodes: [...CLIENT_DETAIL.episodes, second] }] });
    renderApp({ path: `${newPath}?scale=${PHQ9_ID}`, auth: fakeAuth(SESSION), api });
    const user = userEvent.setup();
    await screen.findByText(PHQ9.stem!);
    for (const radio of screen.getAllByRole("radio", { name: "Not at all" })) await user.click(radio);
    await user.click(screen.getByRole("button", { name: "Save result" }));
    expect(await screen.findByText("Choose the episode this result belongs to.")).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("shows the API's explanation when the database refuses", async () => {
    const refusal = new ApiRequestError(403, "episode_closed", "This episode is closed, so nothing new can be added to it.");
    renderApp({ path: `${newPath}?scale=${PHQ9_ID}`, auth: fakeAuth(SESSION), api: fakeApi({ [`POST ${paths.results}`]: [refusal] }) });
    const user = userEvent.setup();
    await screen.findByText(PHQ9.stem!);
    for (const radio of screen.getAllByRole("radio", { name: "Not at all" })) await user.click(radio);
    await user.click(screen.getByRole("button", { name: "Save result" }));
    expect(await screen.findByText("This episode is closed, so nothing new can be added to it.")).toBeInTheDocument();
  });

  it("tells non-clinicians that only clinicians record results", async () => {
    renderApp({ path: newPath, auth: fakeAuth(SESSION), api: fakeApi({ "v1/me": [meWith(DESK)] }) });
    expect(await screen.findByText("Only clinicians record assessment results.")).toBeInTheDocument();
  });
});
