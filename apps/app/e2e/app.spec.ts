import { expect, test } from "@playwright/test";

import { mockServices } from "./mocks";

test("signs in with Supabase Auth, then reads practices through the API", async ({ page }) => {
  const seen = await mockServices(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("A Kashsam Data Solutions product")).toBeVisible();

  await page.getByLabel("Email").fill("asha.fictional@example.test");
  await page.getByLabel("Password").fill("a-fictional-password");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("heading", { name: "Your practices" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Fictional Valley Clinic" })).toBeVisible();
  await expect(page.getByText("Campus counselling · Demo practice (fictional data)")).toBeVisible();
  expect(seen.apiAuthHeaders.length).toBeGreaterThan(0);
  expect(seen.apiAuthHeaders.every((header) => /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(header))).toBe(true);
  expect(seen.external).toEqual([]);

  // The session survives a reload.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Fictional Valley Clinic" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("explains a wrong password", async ({ page }) => {
  await mockServices(page);
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill("asha.fictional@example.test");
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("That email and password don't match an account.");
  await expect(page.getByLabel("Password")).toHaveValue("");
});

test("uses the KashCare type and colours", async ({ page }) => {
  await mockServices(page);
  await page.goto("/sign-in");
  const heading = page.getByRole("heading", { name: "Sign in" });
  await expect(heading).toHaveCSS("font-family", /Outfit/);
  await expect(page.getByLabel("Email")).toHaveCSS("font-family", /IBM Plex Sans/);
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCSS("background-color", "rgb(11, 110, 98)");
});
