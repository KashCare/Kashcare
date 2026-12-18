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

const noSideways = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("a clinician records a client's agreement to WhatsApp, then sends them an assessment link by WhatsApp", async ({ page }) => {
  const seen = await mockServices(page, { memberships: [CLINIC] });
  const errors = watchConsole(page);
  await page.goto(`/p/${CLINIC.practiceId}/clients/${CLIENT}`);
  await signIn(page);

  const messages = page.locator("section", { has: page.getByRole("heading", { name: "Messages" }) });
  await expect(messages.getByText(/Nothing recorded\./)).toBeVisible();
  await expect(messages.getByText(/Test mode: messages are recorded here but not delivered/)).toBeVisible();

  await messages.getByRole("button", { name: "Change" }).click();
  const dialog = page.getByRole("dialog", { name: "Messages to this client" });
  await dialog.getByRole("checkbox", { name: /WhatsApp to ••3210/ }).check();
  await dialog.getByLabel("How they agreed").selectOption("in_person");
  await noSideways(page);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(messages.getByText("Yes, to ••3210")).toBeVisible();
  expect(seen.posts).toContainEqual({ path: `/clients/${CLIENT}/contact-preferences`, body: { whatsapp: true, email: false, howAgreed: "in_person" } });

  await page.getByRole("button", { name: "Send a link" }).click();
  await page.getByLabel("Scale").selectOption({ label: "Rosenberg · Rosenberg Self-Esteem Scale" });
  await page.getByRole("button", { name: "Make link" }).click();
  const ready = page.getByRole("dialog", { name: "Link ready to share" });
  const address = await ready.getByLabel("Link", { exact: true }).inputValue();
  const token = new URL(address).hash.slice(1);
  await expect(ready.getByRole("button", { name: "Send by Email" })).toHaveCount(0);
  await ready.getByRole("button", { name: "Send by WhatsApp" }).click();
  await expect(ready.getByText("Recorded as sent by WhatsApp to ••3210 (test mode, not delivered).")).toBeVisible();
  await expect(ready.getByRole("button", { name: "Sent by WhatsApp" })).toBeDisabled();
  expect(seen.posts).toContainEqual({ path: `/clients/${CLIENT}/messages`, body: { kind: "assessment_link", token, channel: "whatsapp" } });
  await noSideways(page);
  await ready.getByRole("button", { name: "Done" }).click();

  // The history shows the message, without the link.
  await expect(messages.getByText("Assessment link · WhatsApp to ••3210")).toBeVisible();
  await expect(messages.getByText(/\[link\]/)).toBeVisible();
  await expect(messages.getByText(token)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("an owner turns on appointment reminders from the clients page", async ({ page }) => {
  const seen = await mockServices(page, { memberships: [{ ...CLINIC, roles: ["owner", "clinician"] }] });
  const errors = watchConsole(page);
  await page.goto(`/p/${CLINIC.practiceId}/clients`);
  await signIn(page);

  await page.getByRole("link", { name: "Appointment reminders" }).click();
  await expect(page.getByRole("heading", { name: "Appointment reminders" })).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Off/ })).toBeChecked();
  await expect(page.getByText(/Test mode/)).toBeVisible();
  await noSideways(page);
  await page.getByRole("radio", { name: /^24 hours before/ }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  expect(seen.posts).toContainEqual({ path: "/reminder-settings", body: { reminders: "24h" } });
  await page.reload();
  await expect(page.getByRole("radio", { name: /^24 hours before/ })).toBeChecked();
  expect(errors).toEqual([]);
});
