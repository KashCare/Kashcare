import { expect, test } from "@playwright/test";

/**
 * Step 4 screens (consent and the audit log), rendered by the dev-only
 * preview route with fictional data. Saving needs a database, so these check
 * what's shown and offered, not the round trip.
 */

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "kashcare_demo", value: "1", url: baseURL! }]);
});

const preview = (view: string) => `/dev/practice-preview?view=${view}`;
const noSidewaysScroll = async (page: import("@playwright/test").Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("each consent offers only the actions that fit its state", async ({ page }) => {
  await page.goto(preview("client"));
  const consent = page.locator(".ka-consent-row");
  await expect(consent.filter({ hasText: "Therapy" }).getByRole("button")).toHaveText(["Revoke"]);
  await expect(consent.filter({ hasText: "Telehealth" }).getByRole("button")).toHaveText(["Mark as agreed", "Revoke"]);
  await expect(consent.filter({ hasText: "Information sharing" }).getByRole("button")).toHaveText(["Record"]);
  await noSidewaysScroll(page);
});

test("recording consent for a minor shows the wording and asks for the guardian", async ({ page }) => {
  await page.goto(preview("client"));
  await page.locator(".ka-consent-row").filter({ hasText: "Information sharing" }).getByRole("button", { name: "Record" }).click();
  const dialog = page.getByRole("dialog", { name: /Record consent/ });
  await expect(dialog.getByText(/Wording information_sharing-v1/)).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Guardian" })).toHaveValue("00000000-0000-4000-8000-000000000601");
  await expect(dialog.getByRole("checkbox", { name: /guardian agreed/ })).not.toBeChecked();
  await noSidewaysScroll(page);
});

test("revoking consent needs a reason", async ({ page }) => {
  await page.goto(preview("client"));
  await page.locator(".ka-consent-row").filter({ hasText: "Therapy" }).getByRole("button", { name: "Revoke" }).click();
  const dialog = page.getByRole("dialog", { name: /Revoke consent: therapy/ });
  await expect(dialog.getByRole("textbox", { name: "Reason" })).toHaveAttribute("required", "");
});

test("consent history keeps revoked records with their reason", async ({ page }) => {
  await page.goto(preview("client"));
  await page.getByText("Consent history").click();
  await expect(page.locator(".ka-consent-history").getByText(/Family asked to stop sharing/)).toBeVisible();
});

test("only admins see the access history link on a client", async ({ page }) => {
  await page.goto(preview("client"));
  await expect(page.getByRole("link", { name: "Open access history" })).toHaveCount(0);
  await page.goto(preview("client-admin"));
  await expect(page.getByRole("link", { name: "Open access history" })).toHaveAttribute("href", /^\/audit\?client=[0-9a-f-]{36}$/);
});

test("the audit log lists who did what, never record content", async ({ page }) => {
  await page.goto(preview("audit"));
  const table = page.getByRole("table", { name: /Audit events/ });
  await expect(table.getByRole("row")).toHaveCount(9);
  await expect(table.getByText("Revoked", { exact: true })).toBeVisible();
  await expect(table.getByRole("link", { name: "C-0001" }).first()).toHaveAttribute("href", /client=/);
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute("href", /^\/audit\/export\?/);
  await expect(page.getByRole("search", { name: "Filter the audit log" })).toBeVisible();
  await noSidewaysScroll(page);
});

test("a client-scoped log says so and can be widened", async ({ page }) => {
  await page.goto(preview("audit-client"));
  await expect(page.getByText(/Showing events for/)).toContainText("C-0001");
  await expect(page.getByRole("link", { name: "Show all clients" })).not.toHaveAttribute("href", /client=/);
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute("href", /client=/);
});

test("no matching events shows an empty state", async ({ page }) => {
  await page.goto(preview("audit-empty"));
  await expect(page.getByText("No events match")).toBeVisible();
});
