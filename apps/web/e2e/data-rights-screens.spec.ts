import { expect, test } from "@playwright/test";

/**
 * DPDP data rights screens (requests, privacy settings, a restricted client,
 * consent language, the public privacy notice), rendered by the dev-only
 * preview route with fictional data. Saving needs a database, so these check
 * what's shown and offered, not the round trip.
 */

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "kashcare_demo", value: "1", url: baseURL! }]);
});

const preview = (view: string) => `/dev/practice-preview?view=${view}`;
const noSidewaysScroll = async (page: import("@playwright/test").Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("data requests show their reply date, flag overdue ones and filter by status", async ({ page }) => {
  await page.goto(preview("data-requests"));
  if (test.info().project.name === "desktop") {
    await expect(page.getByRole("link", { name: "Privacy & data requests" })).toHaveAttribute("aria-current", "page");
  }
  const overdue = page.getByRole("listitem").filter({ hasText: "DR-0001" });
  await expect(overdue.getByText("Overdue")).toBeVisible();
  await expect(overdue).toContainText("Reply by 10 Dec 2026");
  const filters = page.getByRole("navigation", { name: "Show requests" });
  await expect(filters.getByRole("link", { name: "Open" })).toHaveAttribute("aria-current", "page");
  await expect(filters.getByRole("link", { name: "Closed" })).toHaveAttribute("href", "/data-requests?status=closed");
  await noSidewaysScroll(page);
});

test("logging a request asks what was asked for, by whom and when", async ({ page }) => {
  await page.goto(preview("data-requests"));
  await page.getByRole("button", { name: "Log a request" }).click();
  const dialog = page.getByRole("dialog", { name: "Log a data request" });
  await expect(dialog.getByRole("radio")).toHaveCount(4);
  await expect(dialog.getByRole("combobox", { name: "Client" })).toBeVisible();
  await expect(dialog.getByLabel("Date received")).toHaveAttribute("max", /\d{4}-\d{2}-\d{2}/);
  await dialog.getByRole("radio", { name: /Grievance/ }).check();
  await expect(dialog.getByRole("option", { name: "Not about a particular client" })).toBeAttached();
});

test("only owners and admins apply erasure; it needs a confirmation", async ({ page }) => {
  await page.goto(preview("data-requests"));
  const erasure = page.getByRole("listitem").filter({ hasText: "DR-0003" });
  await erasure.getByRole("button", { name: "Apply erasure" }).click();
  const dialog = page.getByRole("dialog", { name: /Apply erasure request/ });
  await expect(dialog).toContainText("can't be undone");
  await expect(dialog.getByRole("checkbox")).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Complete erasure" })).toHaveCount(1); // only the hold that's due

  await page.goto(preview("data-requests-clinician"));
  await expect(page.getByRole("button", { name: "Apply erasure" })).toHaveCount(0);
  await expect(page.getByText("An owner or clinic admin applies erasure requests.")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "grievance officer" })).toBeVisible();
});

test("privacy settings show the grievance contact and the notice in English and Hindi", async ({ page }) => {
  await page.goto(preview("privacy-settings"));
  await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("Nusrat Admin");
  await expect(page.getByRole("spinbutton", { name: /Keep records for/ })).toHaveValue("3");
  await expect(page.getByRole("link", { name: /\/book\/chinar-wellness\/privacy/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "English" })).toContainText("3 years after your last session");
  await expect(page.getByRole("region", { name: "हिन्दी (Hindi)" })).toContainText("भारतीय डेटा संरक्षण बोर्ड");

  await page.goto(preview("privacy-settings-readonly"));
  await expect(page.getByRole("button", { name: "Save privacy settings" })).toHaveCount(0);
  await expect(page.getByText("Only owners and clinic admins can change these.")).toBeVisible();
});

test("a client with an erasure request is read-only but can still be exported", async ({ page }) => {
  await page.goto(preview("client-restricted"));
  await expect(page.getByRole("status").filter({ hasText: "Erasure requested" })).toContainText("kept until 20 Nov 2029");
  await expect(page.getByRole("button", { name: "Edit details" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reactivate" })).toHaveCount(0);
  await page.getByRole("button", { name: "Export data" }).click();
  const dialog = page.getByRole("dialog", { name: "Export this client's data" });
  await expect(dialog).toContainText("Clinical records are only included when their clinician exports");
  await dialog.getByRole("textbox", { name: "Reason" }).fill("Access request DR-0004");
  await dialog.getByRole("button", { name: "Download" }).click();
  // The preview has no database, so the export is refused; the error shows in the dialog.
  await expect(dialog.getByRole("alert")).toBeVisible();
});

test("the data consent can be shown in Hindi, and the history says which language was used", async ({ page }) => {
  await page.goto(preview("client"));
  await page.getByText("Consent history").click();
  await expect(page.getByText(/data_processing-v2 \(हिन्दी \(Hindi\)\)/)).toBeVisible();
});

test.describe("public privacy notice", () => {
  test("switches between English and Hindi and shows the grievance officer", async ({ page }) => {
    await page.goto(preview("book-privacy"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("How Chinar Wellness Clinic uses your personal data");
    await expect(page.getByRole("link", { name: "हिन्दी में पढ़ें" })).toHaveAttribute("href", "/book/chinar-wellness/privacy?lang=hi");
    await expect(page.getByRole("region", { name: "Grievance officer" }).getByRole("link", { name: "privacy@chinar.example" })).toHaveAttribute("href", "mailto:privacy@chinar.example");
    await page.goto(preview("book-privacy-hi"));
    await expect(page.locator("article[lang=hi] h1")).toContainText("व्यक्तिगत डेटा");
    await noSidewaysScroll(page);
  });

  test("the booking form links to the practice's privacy notice", async ({ page }) => {
    await page.goto(preview("book-form"));
    await expect(page.getByRole("link", { name: /uses your data/ })).toHaveAttribute("href", /\/book\/[a-z0-9-]+\/privacy$/);
    await expect(page.getByRole("link", { name: "Privacy and grievances" })).toBeVisible();
  });
});
