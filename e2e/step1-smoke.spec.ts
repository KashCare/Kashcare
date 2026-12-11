import { expect, test } from "@playwright/test";

/**
 * Step 1 smoke tests. These run against the app without a database: the demo
 * cookie stands in for a signed-in user. The full solo-practitioner flow
 * (client → episode → note → consent → booking → invoice) arrives in Step 7.
 */

async function signInToDemo(context: import("@playwright/test").BrowserContext, baseURL: string) {
  await context.addCookies([{ name: "kashcare_demo", value: "1", url: baseURL }]);
}

test.describe("protected routes", () => {
  for (const path of ["/dashboard", "/team", "/sessions", "/invite/0123abcd"]) {
    test(`${path} sends signed-out visitors to login and back`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login\?next=/);
      expect(decodeURIComponent(new URL(page.url()).searchParams.get("next") ?? "")).toBe(path);
    });
  }
});

test.describe("demo workspace", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    await signInToDemo(context, baseURL!);
  });

  test("every page, including Team, is reachable on desktop and phone", async ({ page, isMobile }) => {
    await page.goto("/dashboard");
    await expect(page.getByRole("main")).toBeVisible();
    if (isMobile) {
      await page.getByRole("button", { name: "More" }).click();
      const menu = page.getByRole("dialog", { name: "All pages" });
      await expect(menu.getByRole("link", { name: "Payments" })).toBeVisible();
      await menu.getByRole("link", { name: "Team" }).click();
    } else {
      await page.getByRole("link", { name: "Team" }).click();
    }
    await expect(page).toHaveURL(/\/team$/);
    await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
  });

  test("the Team page explains that it needs the practice database", async ({ page }) => {
    await page.goto("/team");
    await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
    await expect(page.getByText("Team management needs the practice database")).toBeVisible();
  });

  test("the skip link is the first thing keyboard users reach", async ({ page, isMobile }) => {
    test.skip(isMobile, "keyboard check runs on desktop");
    await page.goto("/team");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  });

  test("no page scrolls sideways", async ({ page }) => {
    for (const path of ["/dashboard", "/team"]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });
});
