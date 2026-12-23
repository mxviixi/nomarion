import { expect, test } from "@playwright/test";

test.beforeEach(async ({ context, page }) => {
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== "http://127.0.0.1:5197" ||
      url.pathname.startsWith("/api/")
    ) {
      await route.abort("blockedbyclient");
      throw new Error(
        `Protected capture attempted non-fixture traffic: ${url.origin}${url.pathname}`,
      );
    }
    await route.continue();
  });
  await page.goto("/tests/e2e/fixtures/protected-capture.html");
  await expect(
    page.getByRole("heading", { name: "Capture what matters" }),
  ).toBeVisible();
});

test("failed capture stays protected until explicit discard", async ({
  page,
}) => {
  const title = page.getByLabel("What do you want to remember?");
  await title.fill("Keep this exact capture");
  await page.getByRole("button", { name: "Save capture" }).click();
  await expect(
    page.getByRole("button", { name: "Retry same save" }),
  ).toBeFocused();

  await page.getByRole("link", { name: "Today" }).click();
  const guard = page.getByRole("dialog", {
    name: "Your changes haven’t saved yet",
  });
  await expect(guard).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => ({ ...window.protectedCaptureAudit })))
    .toEqual({
      attempts: 2,
      requestIds: [
        "11111111-1111-4111-8111-111111111111",
        "11111111-1111-4111-8111-111111111111",
      ],
      sameCommandReference: true,
    });

  await guard.getByRole("button", { name: "Stay here" }).click();
  await expect(guard).toBeHidden();
  await expect(title).toHaveValue("Keep this exact capture");
  await page.getByRole("link", { name: "Today" }).click();
  await expect(guard).toBeVisible();
  await guard.getByRole("button", { name: "Discard and leave" }).click();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
});

test("Cancel confirms and abandons a dirty draft explicitly", async ({
  page,
}) => {
  await page
    .getByLabel("What do you want to remember?")
    .fill("Cancel this capture");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.protectedCaptureAudit.attempts))
    .toBe(0);
});
