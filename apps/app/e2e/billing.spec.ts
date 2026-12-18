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

test("front desk sends a payment link, the client pays through the test gateway, then part is refunded and reported", async ({ page }) => {
  const seen = await mockServices(page, { memberships: [{ ...CLINIC, roles: ["front_desk"] }] });
  const errors = watchConsole(page);
  await page.goto(`/p/${CLINIC.practiceId}/clients/${CLIENT}`);
  await signIn(page);

  await page.getByRole("link", { name: "New invoice" }).click();
  await page.getByRole("button", { name: "Save as draft" }).click();
  await page.getByRole("button", { name: "Issue" }).click();
  await page.getByRole("button", { name: "Issue invoice" }).click();
  await expect(page.getByText("INV/26-27/00001")).toBeVisible();
  const invoiceUrl = page.url();

  await page.getByRole("button", { name: "Payment link" }).click();
  await expect(page.getByText(/No real money moves/)).toBeVisible();
  await page.getByRole("button", { name: "Make a link" }).click();
  const address = await page.getByLabel("Link", { exact: true }).inputValue();
  expect(address).toMatch(/^http:\/\/localhost:\d+\/pay#[0-9a-f]{64}$/);
  await page.getByRole("button", { name: "Done" }).click();

  // The client's side: no account, the secret leaves the address bar, no session token is sent.
  await page.goto(address);
  await expect(page.getByRole("heading", { name: "Pay Fictional Valley Clinic" })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByText("Fictional Meera")).toHaveCount(0);
  await page.getByRole("radio", { name: /UPI/ }).check();
  await page.getByRole("button", { name: "Continue to pay ₹2,000.00" }).click();
  await expect(page.getByRole("heading", { name: "Test payment gateway" })).toBeVisible();
  await page.getByRole("button", { name: "Pay ₹2,000.00 (test)" }).click();
  await expect(page.getByRole("heading", { name: "Paid. Thank you" })).toBeVisible();
  expect(seen.publicAuthHeaders.every((header) => header === "")).toBe(true);
  // Nothing wider than the screen on the client's page.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

  // Back at the practice: paid online, then ₹500 refunded with a reason.
  await page.goto(invoiceUrl);
  await expect(page.getByText(/₹2,000.00 · UPI · paid online/)).toBeVisible();
  await page.getByRole("button", { name: "Refund" }).click();
  await page.getByLabel("Amount (₹)").fill("500");
  await page.getByLabel("Reason").fill("Fictional shorter session");
  await page.getByRole("button", { name: "Refund", exact: true }).last().click();
  await expect(page.getByText(/Refund ₹500.00 · UPI/)).toBeVisible();
  await expect(page.getByText("To pay").locator("xpath=following-sibling::dd[1]")).toHaveText("₹500.00");
  expect(seen.posts.at(-1)?.body).toEqual({ amountPaise: 50000, reason: "Fictional shorter session", method: null });

  await page.getByRole("link", { name: "Billing" }).first().click();
  await page.getByRole("link", { name: "Reports" }).click();
  await expect(page.getByRole("table", { name: "By method" }).getByRole("row", { name: /UPI/ })).toContainText("₹1,500.00");
  await page.getByRole("button", { name: "Outstanding" }).click();
  await expect(page.getByRole("table", { name: "By age" }).getByRole("row", { name: /Not yet due/ })).toContainText("₹500.00");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(seen.external).toEqual([]);
  expect(errors).toEqual([]);
});
