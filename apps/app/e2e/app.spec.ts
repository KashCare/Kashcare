import { expect, test, type Page } from "@playwright/test";

import { CLINIC, mockServices, VALID_CODE } from "./mocks";

const signIn = async (page: Page, password = "a-fictional-password") => {
  await page.getByLabel("Email").fill("asha.fictional@example.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
};

test("signs in, lists practices, and opens a practice's clients through the API", async ({ page }) => {
  const seen = await mockServices(page);
  const errors: string[] = [];
  page.on("console", (message) => (message.type() === "error" || message.type() === "warning") && errors.push(message.text()));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("A Kashsam Data Solutions product")).toBeVisible();
  await signIn(page);

  await expect(page.getByRole("heading", { name: "Your practices" })).toBeVisible();
  await page.getByRole("link", { name: /Fictional Valley Clinic/ }).click();
  await expect(page.getByRole("heading", { name: "Clients" })).toBeVisible();
  await expect(page.getByText("2 clients")).toBeVisible();
  await expect(page).toHaveTitle("Clients · Fictional Valley Clinic | KashCare");

  await page.getByLabel("Search").fill("meera");
  await expect(page.getByText("1 client", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\?q=meera/);
  expect(seen.clientQueries.at(-1)).toBe("?search=meera&status=active");

  expect(seen.apiAuthHeaders.every((header) => /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(header))).toBe(true);
  expect(seen.external).toEqual([]);
  expect(errors).toEqual([]);

  // The session survives a reload.
  await page.reload();
  await expect(page.getByText("1 client", { exact: true })).toBeVisible();
});

test("switches practice from the switcher and keeps the same page", async ({ page }) => {
  await mockServices(page);
  await page.goto(`/p/${CLINIC.practiceId}/clients`);
  await signIn(page);
  await expect(page.getByText("2 clients")).toBeVisible();
  await page.getByRole("button", { name: /Practice: Fictional Valley Clinic/ }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: /Fictional Campus Wellbeing/ }).click();
  await expect(page.getByRole("heading", { name: "Students" })).toBeVisible();
  await expect(page.getByText("2 students")).toBeVisible();
});

test("a user with an authenticator app must enter a code before seeing anything", async ({ page }) => {
  const seen = await mockServices(page, { verifiedFactor: true, memberships: [CLINIC] });
  await page.goto("/");
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  expect(seen.apiAuthHeaders).toEqual([]);

  await page.getByLabel("Code").fill("654321");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("alert")).toContainText("That code didn't work.");

  await page.getByLabel("Code").fill(VALID_CODE);
  await page.getByRole("button", { name: "Continue" }).click();
  // One practice: straight to its clients.
  await expect(page.getByRole("heading", { name: "Clients" })).toBeVisible();
  await expect(page.getByText("2 clients")).toBeVisible();
});

test("sets up two-step verification from the account page", async ({ page }) => {
  await mockServices(page, { memberships: [CLINIC] });
  await page.goto("/account");
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
  await expect(page.getByText("Off", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Set up two-step verification" }).click();
  const qr = page.getByAltText("QR code for your authenticator app");
  await expect(qr).toBeVisible();
  // The image really decodes (a raw SVG data URI with "#" would not).
  await expect.poll(() => qr.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(page.getByText("FICTIONALSECRET234")).toBeVisible();
  await page.getByLabel("Code from the app").fill(VALID_CODE);
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("On", { exact: true })).toBeVisible();
});

test("explains a wrong password", async ({ page }) => {
  await mockServices(page);
  await page.goto("/sign-in");
  await signIn(page, "not-the-password");
  await expect(page.getByRole("alert")).toHaveText("That email and password don't match an account.");
  await expect(page.getByLabel("Password")).toHaveValue("");
});

test("signs out from the account page, and the app stays closed afterwards", async ({ page }) => {
  await mockServices(page, { memberships: [CLINIC] });
  await page.goto("/account");
  await signIn(page);
  await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.goto(`/p/${CLINIC.practiceId}/clients`);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Fictional Meera")).toHaveCount(0);
});

test("uses the KashCare type and colours", async ({ page }) => {
  await mockServices(page);
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCSS("font-family", /Outfit/);
  await expect(page.getByLabel("Email")).toHaveCSS("font-family", /IBM Plex Sans/);
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCSS("background-color", "rgb(11, 110, 98)");
});

test("navigation fits the screen: sidebar on desktop, bottom bar on phones", async ({ page }, info) => {
  await mockServices(page, { memberships: [CLINIC] });
  await page.goto("/");
  await signIn(page);
  await expect(page.getByText("2 clients")).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  await expect(nav).toHaveCount(1);
  const box = await nav.boundingBox();
  const viewport = page.viewportSize()!;
  if (info.project.name === "mobile") expect(box!.y + box!.height).toBeCloseTo(viewport.height, 0);
  else expect(box!.x).toBeLessThan(250);
  await expect(nav.getByRole("link", { name: "Clients" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Account" }).click();
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
});
