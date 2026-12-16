import { expect, test } from "@playwright/test";

/**
 * Step 3 screens (notes, treatment plan, assessments), rendered by the
 * dev-only preview route with fictional data. Saving needs a database, so
 * these check what's shown and what's offered, not the round trip.
 */

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "kashcare_demo", value: "1", url: baseURL! }]);
});

const preview = (view: string) => `/dev/practice-preview?view=${view}`;
const noSidewaysScroll = async (page: import("@playwright/test").Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("episode sections are links, with the current one marked", async ({ page }) => {
  await page.goto(preview("episode-notes"));
  const tabs = page.getByRole("navigation", { name: "Episode sections" });
  await expect(tabs.getByRole("link", { name: /Notes/ })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: "Treatment plan" })).toHaveAttribute("href", /\?tab=plan$/);
  await noSidewaysScroll(page);
});

test("the notes list nests amendments and offers notes for unwritten sessions", async ({ page }) => {
  await page.goto(preview("episode-notes"));
  await expect(page.getByRole("link", { name: "Amendment" })).toHaveAttribute("href", /\/notes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("link", { name: "Write note" })).toHaveAttribute("href", /\/notes\/new\?session=/);
  await page.getByRole("button", { name: "New note" }).click();
  const dialog = page.getByRole("dialog", { name: "New session note" });
  await dialog.getByText("DAP", { exact: true }).click();
  await expect(dialog.getByRole("link", { name: "Start writing" })).toHaveAttribute("href", /template=dap/);
});

test("a draft can be signed only after confirming", async ({ page }) => {
  await page.goto(preview("note-draft"));
  await expect(page.getByRole("checkbox", { name: "Attend all exams this term (fictional)" })).toBeChecked();
  await page.getByRole("button", { name: "Sign and lock" }).click();
  await expect(page.getByRole("dialog", { name: "Sign this note?" })).toBeVisible();
  await noSidewaysScroll(page);
});

test("a signed note is read-only and offers an amendment instead", async ({ page }) => {
  await page.goto(preview("note-signed"));
  await expect(page.getByText("Signed notes can't be changed.", { exact: false })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Add amendment" })).toHaveAttribute("href", /notes\/new\?amends=/);
  await expect(page.getByRole("heading", { name: "Amendments" })).toBeVisible();
});

test("an amendment shows the original alongside it", async ({ page }) => {
  await page.goto(preview("note-amend"));
  await expect(page.getByRole("heading", { name: "Amending: DAP note" })).toBeVisible();
  await expect(page.getByLabel("What needs correcting or adding")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign and lock" })).toBeDisabled();
});

test("the plan shows goal progress and lets the care team update a goal", async ({ page }) => {
  await page.goto(preview("episode-plan"));
  await expect(page.getByRole("progressbar", { name: /Sleep at least 6 hours/ })).toBeVisible();
  await page.getByRole("button", { name: "Update" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Update goal" });
  await expect(dialog.getByLabel("Progress (%)")).toHaveValue("40");
});

test("an episode without a plan offers to start one", async ({ page }) => {
  await page.goto(preview("episode-plan-empty"));
  await expect(page.getByText("No treatment plan yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start a plan" })).toBeVisible();
});

test("recording a scale needs every item answered", async ({ page }) => {
  await page.goto(preview("episode-assessments"));
  await expect(page.getByRole("table").first()).toContainText("9/27");
  await page.getByRole("button", { name: "GAD-7" }).click();
  const dialog = page.getByRole("dialog", { name: "Record GAD-7" });
  const save = dialog.getByRole("button", { name: "Save result" });
  await expect(save).toBeDisabled();
  for (let item = 1; item <= 7; item += 1) {
    await dialog.getByRole("group", { name: new RegExp(`^${item}\\. `) }).getByText("Not at all").click();
  }
  await expect(dialog.getByText("7 of 7 answered")).toBeVisible();
  await expect(save).toBeEnabled();
});
