import { expect, test } from "@playwright/test";

/**
 * Step 2 screens. Without a database these run against the dev-only preview
 * route, which renders the real components with fictional fixture data.
 * Server actions aren't exercised here (they need a signed-in practice).
 */

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "kashcare_demo", value: "1", url: baseURL! }]);
});

const preview = (view: string) => `/dev/practice-preview?view=${view}`;

async function noSidewaysScroll(page: import("@playwright/test").Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

test("Today shows sessions, the note queue and consent gaps", async ({ page }) => {
  await page.goto(preview("today"));
  await expect(page.getByRole("heading", { level: 1, name: "Good morning, Dr. Mehr" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Today's sessions" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Notes to finish" })).toBeVisible();
  await expect(page.getByText("Overdue", { exact: true })).toBeVisible();
  await noSidewaysScroll(page);
});

test("admins see the backlog by clinician and overdue invoices, not a personal queue", async ({ page }) => {
  await page.goto(preview("today-admin"));
  await expect(page.getByRole("heading", { name: "Note backlog by clinician" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Overdue invoices" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Notes to finish" })).toHaveCount(0);
});

test("the client list links to each record and status filters are links", async ({ page }) => {
  await page.goto(preview("clients"));
  await expect(page.getByRole("link", { name: "Asha Fictional" })).toHaveAttribute("href", /\/clients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("navigation", { name: "Filter by status" }).getByRole("link", { name: "Active" })).toHaveAttribute("aria-current", "page");
  await noSidewaysScroll(page);
});

test("Add client opens a labelled form", async ({ page }) => {
  await page.goto(preview("clients"));
  await page.getByRole("button", { name: "Add client" }).click();
  const dialog = page.getByRole("dialog", { name: "Add client" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("First name")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("lifecycle changes ask for a reason", async ({ page }) => {
  await page.goto(preview("client"));
  await page.getByRole("button", { name: "Archive" }).click();
  const dialog = page.getByRole("dialog", { name: "Archive this client?" });
  await expect(dialog.getByLabel("Reason")).toBeVisible();
  await noSidewaysScroll(page);
});

test("the intake's risk answers are radio groups you can change", async ({ page }) => {
  await page.goto(preview("episode"));
  const group = page.getByRole("group", { name: "Plan or intent" });
  await group.getByText("No", { exact: true }).click();
  await expect(group.getByRole("radio", { name: "No", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Sign and lock" }).click();
  await expect(page.getByRole("dialog", { name: "Sign this intake?" })).toBeVisible();
});

test("a signed intake is read-only", async ({ page }) => {
  await page.goto(preview("episode-signed"));
  await expect(page.getByText("Signed notes can't be changed.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign and lock" })).toHaveCount(0);
});

test("in demo mode a client URL falls back to the demo clients screen", async ({ page }) => {
  await page.goto("/clients/00000000-0000-4000-8000-000000000200");
  await expect(page).toHaveURL(/\/clients$/);
});
