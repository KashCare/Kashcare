import { expect, test, type Page } from "@playwright/test";

import { CLINIC, mockServices } from "./mocks";

const CLIENT = "3e4d5c6b-7a8f-4c9d-8e1f-2a3b4c5d6e7f";

const signIn = async (page: Page) => {
  await page.getByLabel("Email").fill("asha.fictional@example.test");
  await page.getByLabel("Password").fill("a-fictional-password");
  await page.getByRole("button", { name: "Sign in" }).click();
};

const watchConsole = (page: Page) => {
  const errors: string[] = [];
  page.on("console", (message) => (message.type() === "error" || message.type() === "warning") && errors.push(message.text()));
  return errors;
};

test("browses the library and reads a scale's scoring and source", async ({ page }) => {
  const seen = await mockServices(page, { memberships: [CLINIC] });
  const errors = watchConsole(page);
  await page.goto(`/p/${CLINIC.practiceId}/assessments`);
  await signIn(page);

  await expect(page.getByRole("heading", { name: "Assessments", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: /Rosenberg/ }).click();
  await expect(page.getByRole("heading", { name: "Rosenberg Self-Esteem Scale" })).toBeVisible();
  await expect(page.getByText(/gives no cut-off scores, so KashCare shows the total only/)).toBeVisible();
  await expect(page.getByText("Licence not yet reviewed")).toBeVisible();
  await expect(page).toHaveTitle("Rosenberg · Assessments | KashCare");
  expect(seen.external).toEqual([]);
  expect(errors).toEqual([]);
});

test("records a PHQ-9 with the keyboard only, sees the flagged item, then removes it", async ({ page }) => {
  const seen = await mockServices(page, { memberships: [CLINIC] });
  const errors = watchConsole(page);
  await page.goto(`/p/${CLINIC.practiceId}/clients`);
  await signIn(page);

  await page.getByRole("link", { name: "Fictional Meera" }).first().click();
  await expect(page.getByRole("heading", { name: "Fictional Meera" })).toBeVisible();
  await expect(page.getByText("No results yet.")).toBeVisible();
  await page.getByRole("link", { name: "Record an assessment" }).click();
  await page.getByRole("button", { name: /PHQ-9/ }).click();
  await expect(page.getByText(/Over the last 2 weeks/)).toBeVisible();

  // Saving early names the missing items and sends nothing.
  await page.getByRole("button", { name: "Save result" }).click();
  await expect(page.getByText(/Items 1, 2, 3, 4, 5, 6, 7, 8, 9 are not answered yet/)).toBeVisible();
  expect(seen.posts).toEqual([]);

  // Keyboard: focus lands on item 1; arrow keys choose within a group, Tab moves on.
  for (let item = 1; item <= 9; item += 1) {
    const group = page.getByRole("group", { name: new RegExp(`^Item ${item}:`) });
    await group.getByRole("radio", { name: "Not at all" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(group.getByRole("radio", { name: "Several days" })).toBeChecked();
  }
  await page.getByRole("button", { name: "Save result" }).focus();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("heading", { name: "Result saved" })).toBeVisible();
  await expect(page.getByText("9 of 27")).toBeVisible();
  await expect(page.getByText("Mild", { exact: true })).toBeVisible();
  await expect(page.getByText(/Item 9 .* was answered “Several days”\./)).toBeVisible();
  expect(seen.posts[0].body).toEqual({ episodeId: expect.any(String), assessmentId: "00000000-0000-4000-8000-000000000009", answers: [1, 1, 1, 1, 1, 1, 1, 1, 1] });

  await page.getByRole("link", { name: "Back to the record" }).click();
  await expect(page.getByText("9 of 27")).toBeVisible();
  await expect(page.getByRole("group", { name: /PHQ-9 totals over time/ })).toBeVisible();

  await page.getByText("Answers", { exact: true }).click();
  await page.getByRole("button", { name: "Remove this result" }).click();
  await page.getByLabel("Reason").fill("Entered for the wrong client (fictional)");
  await page.getByRole("button", { name: "Remove result" }).click();
  await expect(page.getByText("No results yet.")).toBeVisible();
  expect(seen.posts.at(-1)?.body).toEqual({ reason: "Entered for the wrong client (fictional)" });
  expect(errors).toEqual([]);
});

test("records a result on a phone-sized screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockServices(page, { memberships: [CLINIC] });
  await page.goto(`/p/${CLINIC.practiceId}/clients/${CLIENT}/assessments/new`);
  await signIn(page);
  await page.getByRole("button", { name: /Rosenberg/ }).click();
  await expect(page.getByText(/Below is a list of statements/)).toBeVisible();
  await expect(page.getByRole("radio", { name: "Agree", exact: true })).toHaveCount(10);
  for (const radio of await page.getByRole("radio", { name: "Agree", exact: true }).all()) await radio.check();
  await page.getByRole("button", { name: "Save result" }).click();
  await expect(page.getByText("15 of 30")).toBeVisible();
  await expect(page.getByText(/the publisher gives no cut-off scores for this scale/)).toBeVisible();
  // Nothing wider than the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("sends a link, the client completes it without signing in, and the report prints", async ({ page }) => {
  const seen = await mockServices(page, { memberships: [CLINIC] });
  const errors = watchConsole(page);
  await page.goto(`/p/${CLINIC.practiceId}/clients/${CLIENT}`);
  await signIn(page);

  await page.getByRole("button", { name: "Send a link" }).click();
  await page.getByLabel("Scale").selectOption({ label: "Rosenberg · Rosenberg Self-Esteem Scale" });
  await page.getByRole("button", { name: "Make link" }).click();
  const address = await page.getByLabel("Link", { exact: true }).inputValue();
  expect(address).toMatch(/^http:\/\/localhost:\d+\/complete#[0-9a-f]{64}$/);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("Waiting")).toBeVisible();

  // The client's side: the secret leaves the address bar, and no session token is sent.
  await page.goto(address);
  await expect(page.getByRole("heading", { name: "Rosenberg Self-Esteem Scale" })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByText(/No one is watching as you answer/)).toBeVisible();
  await expect(page.getByRole("link", { name: /14416/ })).toBeVisible();
  for (const radio of await page.getByRole("radio", { name: "Agree", exact: true }).all()) await radio.check();
  await page.getByRole("button", { name: "Send my answers" }).click();
  await expect(page.getByRole("heading", { name: "Thank you" })).toBeVisible();
  await expect(page.getByText(/of 30/)).toHaveCount(0);
  expect(seen.publicAuthHeaders).toEqual(["", ""]);

  // Used once: opening it again (as a fresh page) is refused. The browser logs that 404 itself.
  expect(errors).toEqual([]);
  await page.goto("about:blank");
  await page.goto(address);
  await expect(page.getByRole("heading", { name: "This link can't be used" })).toBeVisible();
  expect(errors.splice(0)).toEqual([expect.stringContaining("status of 404")]);

  // Back on the record, the result is there and marked as the client's own.
  await page.goto(`/p/${CLINIC.practiceId}/clients/${CLIENT}`);
  await expect(page.getByText("15 of 30")).toBeVisible();
  await expect(page.getByText("Completed by the client")).toBeVisible();
  await expect(page.getByText("Completed", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Print report" }).click();
  await expect(page.getByRole("heading", { name: "Assessment report" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Completed by the client (link)" })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeHidden();
  await expect(page.getByRole("navigation").first()).toBeHidden();
  await expect(page.getByRole("heading", { name: "Assessment report" })).toBeVisible();
  expect(seen.external).toEqual([]);
  expect(errors).toEqual([]);
});

test("front desk bills a session, issues the invoice, records a payment and prints it", async ({ page }) => {
  const seen = await mockServices(page, { memberships: [{ ...CLINIC, roles: ["front_desk"] }] });
  const errors = watchConsole(page);
  await page.goto(`/p/${CLINIC.practiceId}/clients/${CLIENT}`);
  await signIn(page);

  await page.getByRole("link", { name: "New invoice" }).click();
  await expect(page.getByLabel("Line 1 (session)")).toHaveValue("Individual session, 10 Dec 2026");
  await page.getByRole("button", { name: "Save as draft" }).click();
  await expect(page.getByText(/This is a draft/)).toBeVisible();

  await page.getByRole("button", { name: "Issue" }).click();
  await page.getByRole("button", { name: "Issue invoice" }).click();
  await expect(page.getByText("INV/26-27/00001")).toBeVisible();

  await page.getByRole("button", { name: "Record a payment" }).click();
  await page.getByLabel("Paid by").selectOption("upi");
  await page.getByLabel("Reference (optional)").fill("FICTIONAL-UTR-9");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/₹2,000.00 · UPI · FICTIONAL-UTR-9/)).toBeVisible();
  await expect(page.getByText("To pay").locator("xpath=following-sibling::dd[1]")).toHaveText("₹0.00");
  expect(seen.posts.at(-1)?.body).toMatchObject({ amountPaise: 200000, method: "upi", reference: "FICTIONAL-UTR-9" });

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Print or save as PDF" })).toBeHidden();
  await expect(page.getByRole("heading", { name: "Invoice", exact: true })).toBeVisible();
  await page.emulateMedia({ media: "screen" });

  await page.getByRole("link", { name: "Billing" }).first().click();
  await page.getByRole("button", { name: "Paid", exact: true }).click();
  await expect(page.getByRole("link", { name: /Fictional Meera/ })).toBeVisible();
  // Nothing wider than the screen.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(seen.external).toEqual([]);
  expect(errors).toEqual([]);
});
