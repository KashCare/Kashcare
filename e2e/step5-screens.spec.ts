import { expect, test } from "@playwright/test";

/**
 * Step 5 screens (calendar, requests, waitlist, hours, public booking),
 * rendered by the dev-only preview route with fictional data. Saving needs a
 * database, so these check what's shown and offered, not the round trip.
 */

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: "kashcare_demo", value: "1", url: baseURL! }]);
});

const preview = (view: string) => `/dev/practice-preview?view=${view}`;
const noSidewaysScroll = async (page: import("@playwright/test").Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("the calendar switches views with links that keep the date", async ({ page }) => {
  await page.goto(preview("calendar"));
  const views = page.getByRole("navigation", { name: "Calendar view" });
  await expect(views.getByRole("link", { name: "Week" })).toHaveAttribute("aria-current", "page");
  await expect(views.getByRole("link", { name: "Team" })).toHaveAttribute("href", /view=team&date=2026-12-14/);
  await expect(page.getByRole("link", { name: "Next week" })).toHaveAttribute("href", /date=2026-12-21/);
  await expect(page.getByRole("link", { name: /Booking requests/ })).toContainText("2");
  await noSidewaysScroll(page);
});

test("opening a session shows its actions; cancelling asks for a reason", async ({ page }) => {
  await page.goto(preview("calendar"));
  await page.getByRole("button", { name: /11:00 am, Bilal Sample, Scheduled/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Bilal Sample" });
  await expect(dialog.getByRole("link", { name: "Bilal Sample" })).toHaveAttribute("href", /\/clients\//);
  await expect(dialog.getByRole("button", { name: "Mark no-show" })).toHaveCount(0); // not started yet
  await dialog.getByRole("button", { name: "Cancel session" }).click();
  await expect(dialog.getByRole("textbox", { name: "Reason" })).toHaveAttribute("required", "");
  await expect(dialog.getByRole("checkbox", { name: /later sessions in this series/ })).toBeVisible();
});

test("a started session can be marked completed or a no-show", async ({ page }) => {
  await page.goto(preview("calendar-day"));
  await page.getByRole("button", { name: /9:30 am, Asha Fictional, Completed/ }).first().click();
  const dialog = page.getByRole("dialog", { name: "Asha Fictional" });
  await expect(dialog.getByRole("button", { name: "Mark no-show" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Reschedule" })).toHaveCount(0);
});

test("new session offers one client or a group, and repeats", async ({ page }) => {
  await page.goto(preview("calendar"));
  await page.getByRole("button", { name: "New session" }).click();
  const dialog = page.getByRole("dialog", { name: "New session" });
  await expect(dialog.getByRole("combobox", { name: "Client" })).toBeVisible();
  await dialog.getByText("Group", { exact: true }).click();
  await expect(dialog.getByRole("group", { name: "Clients in the group" }).getByRole("checkbox")).toHaveCount(4);
  await dialog.getByRole("combobox", { name: "Repeat" }).selectOption("weekly");
  await expect(dialog.getByRole("spinbutton", { name: "Number of sessions" })).toHaveValue("6");
});

test("team view shows a column per clinician", async ({ page }) => {
  await page.goto(preview("calendar-team"));
  await expect(page.locator(".ka-cal-grid__head")).toHaveText(["Dr. Mehr Example", "Rafiq Placeholder"]);
});

test("a single clinician's week shows time off", async ({ page }) => {
  await page.goto(preview("calendar-mine"));
  await expect(page.locator(".ka-cal-grid .ka-cal-off").first()).toHaveText("Leave");
});

test("booking requests can be confirmed (matching the client by phone) or declined", async ({ page }) => {
  await page.goto(preview("requests"));
  const row = page.locator(".ka-request-row").filter({ hasText: "Parveen Fictional" });
  await row.getByRole("button", { name: "Confirm" }).click();
  const dialog = page.getByRole("dialog", { name: /Confirm Parveen Fictional/ });
  await expect(dialog.getByText("This is for a child.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Client record" })).toHaveValue("new");
  await page.keyboard.press("Escape");
  await page.locator(".ka-request-row").filter({ hasText: "Nida Madeup" }).getByRole("button", { name: "Decline" }).click();
  await expect(page.getByRole("dialog", { name: /Decline Nida/ }).getByRole("textbox", { name: "Reason" })).toHaveAttribute("required", "");
});

test("the waitlist books from an entry", async ({ page }) => {
  await page.goto(preview("waitlist"));
  const row = page.locator(".ka-waitlist-row").filter({ hasText: "Kavya Mock" });
  await expect(row).toContainText("Mon, Wed · Evenings · Video");
  await row.getByRole("button", { name: "Book" }).click();
  const dialog = page.getByRole("dialog", { name: "Book from the waitlist" });
  await expect(dialog.getByRole("combobox", { name: "Client" })).toBeDisabled();
  await expect(dialog.getByRole("combobox", { name: "How" })).toHaveValue("video");
});

test("working hours can be edited and the booking link previewed", async ({ page }) => {
  await page.goto(preview("availability"));
  const saturday = page.locator(".ka-hours__day").filter({ hasText: "Saturday" });
  await expect(saturday).toContainText("Not available");
  await saturday.getByRole("button", { name: "Add hours" }).click();
  await expect(saturday.getByRole("group")).toHaveCount(1);
  await page.getByRole("textbox", { name: "Page link" }).fill("Mehr Example");
  await expect(page.getByText("/book/chinar-wellness-preview/mehr-example")).toBeVisible();
  await noSidewaysScroll(page);
});

test.describe("public booking", () => {
  test("the practice page lists clinicians", async ({ page }) => {
    await page.goto(preview("book-practice"));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Book a session at Chinar Wellness Clinic (preview)");
    await expect(page.getByRole("link", { name: /Rafiq Placeholder/ })).toHaveAttribute("href", "/book/chinar-wellness-preview/rafiq-placeholder");
    await noSidewaysScroll(page);
  });

  test("times are links, and earlier weeks before today aren't offered", async ({ page }) => {
    await page.goto(preview("book-clinician"));
    await expect(page.getByRole("link", { name: "Tuesday, 15 December, 10:00 am" })).toHaveAttribute("href", /slot=2026-12-15T04%3A30%3A00.000Z/);
    await expect(page.getByText("← Earlier")).toHaveAttribute("aria-disabled", "true");
    await noSidewaysScroll(page);
  });

  test("the details form asks only for contact details and an agreement", async ({ page }) => {
    await page.goto(preview("book-form"));
    const form = page.locator("form#details");
    await expect(form).toContainText("Tuesday, 15 December, 10:00 am");
    await expect(form.getByRole("textbox", { name: "Full name" })).toBeVisible();
    await expect(form.getByRole("textbox", { name: "Mobile number" })).toHaveAttribute("type", "tel");
    await expect(form.getByText("Please don't share health details here.", { exact: false })).toBeVisible();
    await form.getByText("My child (under 18)").click();
    await expect(form.getByText(/parent or guardian will be asked/)).toBeVisible();
    await expect(form.getByRole("button", { name: "Request this time" })).toBeVisible();
    await noSidewaysScroll(page);
  });
});
