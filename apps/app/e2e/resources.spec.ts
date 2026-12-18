import { expect, test, type Page } from "@playwright/test";

import { CLINIC, mockServices } from "./mocks";

const CLIENT = "3e4d5c6b-7a8f-4c9d-8e1f-2a3b4c5d6e7f";
const PDF = Buffer.from("%PDF-1.4\nFictional sleep diary for browser tests\n%%EOF");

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

test("a clinician adds a worksheet and a link, shares the worksheet with a client, who downloads it without an account", async ({ page }) => {
  const seen = await mockServices(page, { memberships: [CLINIC] });
  const errors = watchConsole(page);
  await page.goto(`/p/${CLINIC.practiceId}/resources`);
  await signIn(page);

  await expect(page.getByRole("heading", { name: "No resources yet" })).toBeVisible();
  await noSideways(page);

  // A file: the title starts as the file's name.
  await page.getByRole("button", { name: "Add a resource" }).click();
  await page.getByLabel("File", { exact: true }).setInputFiles({ name: "Fictional sleep diary.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(page.getByLabel("Title")).toHaveValue("Fictional sleep diary");
  await page.getByLabel("Rights").selectOption("own_work");
  await page.getByRole("button", { name: "Add resource" }).click();
  await expect(page.getByRole("heading", { name: "Fictional sleep diary" })).toBeVisible();
  expect(seen.posts).toContainEqual({ path: "/resources/files", body: expect.objectContaining({ kind: "file", title: "Fictional sleep diary", rights: "own_work", fileName: "Fictional sleep diary.pdf", size: PDF.length }) });

  // A link, kept for practitioners only.
  await page.getByRole("button", { name: "Add a resource" }).click();
  await page.getByLabel("A link").check();
  await page.getByLabel("Address").fill("https://example.test/fictional-reference");
  await page.getByLabel("Title").fill("Fictional clinician reference");
  await page.getByLabel("Rights").selectOption("practitioner_only");
  await page.getByRole("button", { name: "Add resource" }).click();
  await expect(page.getByRole("heading", { name: "Fictional clinician reference" })).toBeVisible();
  await expect(page.getByText("For practitioners only")).toBeVisible();

  // Staff download keeps the file's name and bytes.
  const [staffDownload] = await Promise.all([
    page.waitForEvent("download"),
    // The link has "Open link" instead, so this is the file's button.
    page.getByRole("button", { name: "Download" }).click(),
  ]);
  expect(staffDownload.suggestedFilename()).toBe("Fictional sleep diary.pdf");

  // Share from the client's page: only shareable resources are offered.
  await page.goto(`/p/${CLINIC.practiceId}/clients/${CLIENT}`);
  await page.getByRole("button", { name: "Share a resource" }).click();
  const resource = page.getByLabel("Resource", { exact: true });
  await expect(resource.locator("option")).toHaveText(["Choose a resource", "Fictional sleep diary · file"]);
  await resource.selectOption({ label: "Fictional sleep diary · file" });
  await page.getByRole("button", { name: "Make link" }).click();
  const address = await page.getByLabel("Link", { exact: true }).inputValue();
  expect(address).toMatch(/^http:\/\/localhost:\d+\/resource#[0-9a-f]{64}$/);
  await page.getByRole("button", { name: "Done" }).click();
  const shared = page.getByRole("region", { name: "Resources shared" });
  await expect(shared.getByText("Fictional sleep diary")).toBeVisible();
  await expect(shared.getByText(/not opened yet/)).toBeVisible();

  // The client's side: no account, the secret leaves the address bar, no session token is sent.
  await page.goto(address);
  await expect(page.getByRole("heading", { name: "Fictional sleep diary" })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  await expect(page.getByText("Shared with you by Fictional Valley Clinic.")).toBeVisible();
  await expect(page.getByText("Fictional Meera")).toHaveCount(0);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
  expect(download.suggestedFilename()).toBe("Fictional sleep diary.pdf");
  const saved = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of saved) chunks.push(chunk as Buffer);
  expect(Buffer.concat(chunks).equals(PDF)).toBe(true);
  expect(seen.publicAuthHeaders.length).toBeGreaterThan(0);
  expect(seen.publicAuthHeaders.every((header) => header === "")).toBe(true);
  await noSideways(page);

  // Back at the practice: the open is counted, then the link is cancelled and stops working.
  await page.goto(`/p/${CLINIC.practiceId}/clients/${CLIENT}`);
  await expect(shared.getByText(/opened once/)).toBeVisible();
  await shared.getByRole("button", { name: "Cancel link" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel link" }).click();
  await expect(shared.getByText("Cancelled")).toBeVisible();
  expect(errors).toEqual([]);

  // The browser logs the API's expected 404 for the cancelled link; the page explains it.
  await page.goto(address);
  await expect(page.getByRole("heading", { name: "This link can't be used" })).toBeVisible();
});
