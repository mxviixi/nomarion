import { expect, test } from "@playwright/test";

test.beforeEach(async ({ context, page }) => {
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== "http://127.0.0.1:5197" ||
      url.pathname.startsWith("/api/")
    )
      return route.abort();
    return route.continue();
  });
  await page.clock.setFixedTime(new Date("2026-09-27T18:00:00Z"));
  await page.goto("/local/travel");
});

test("active trip opens today; bookings and packing work across navigation", async ({
  page,
}, testInfo) => {
  await expect(
    page.getByRole("heading", { name: "Lisbon", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Today", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("heading", { name: "Check in at Casa do Jardim" }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("travel-today.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Essentials", exact: true }).click();
  await page.getByText("Booking details", { exact: true }).first().click();
  await expect(page.getByText(/Booking reference: SAMPLE/)).toBeVisible();
  await page.getByLabel("Phone charger", { exact: true }).check();
  await expect(page.getByRole("status")).toContainText("Trip saved");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Life", exact: true })
    .click();
  await page
    .getByRole("link", { name: /Travel Trips and itineraries/ })
    .click();
  await page.getByRole("button", { name: "Essentials", exact: true }).click();
  await expect(page.getByLabel("Phone charger", { exact: true })).toBeChecked();
  await page.getByRole("button", { name: "Plan", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Full itinerary" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Plan", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("travel-plan.png"),
    fullPage: true,
  });
});

test("planning retains a failed save and defaults to the trip list when no trip is active", async ({
  page,
}, testInfo) => {
  await page.getByRole("button", { name: "Edit trip", exact: true }).click();
  await page.getByLabel("Archive trip", { exact: true }).check();
  await page.getByRole("button", { name: "Save trip", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Where would you like to go?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Plan a trip", exact: true }).click();
  await page
    .getByLabel("Trip name", { exact: true })
    .fill("Copenhagen weekend");
  await page.getByLabel("Departure", { exact: true }).fill("2026-11-12");
  await page.getByLabel("Return", { exact: true }).fill("2026-11-15");
  await page
    .getByLabel("Trip time zone", { exact: true })
    .fill("Europe/Copenhagen");
  await page.getByText("Fictional travel preview", { exact: true }).click();
  await page
    .getByRole("button", { name: "Fail next save", exact: true })
    .click();
  await page.getByRole("button", { name: "Save trip", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Your changes are still here",
  );
  await expect(page.getByLabel("Trip name", { exact: true })).toHaveValue(
    "Copenhagen weekend",
  );
  await page.getByRole("button", { name: "Save trip", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Copenhagen weekend", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Life", exact: true })
    .click();
  await page
    .getByRole("link", { name: /Travel Trips and itineraries/ })
    .click();
  await expect(
    page.getByRole("heading", { name: "Travel", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /UPCOMING Copenhagen weekend/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("travel-upcoming.png"),
    fullPage: true,
  });
});

test("an empty active itinerary stays in today and unsaved navigation requires a choice", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Edit trip", exact: true }).click();
  for (let count = 0; count < 3; count++)
    await page
      .getByRole("button", { name: "Remove entry 1", exact: true })
      .click();
  await page.getByRole("button", { name: "Save trip", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "A little room to explore" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit trip", exact: true }).click();
  await page.getByLabel("Trip name", { exact: true }).fill("Unsaved name");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Life", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Stay here", exact: true }).click();
  await expect(page.getByLabel("Trip name", { exact: true })).toHaveValue(
    "Unsaved name",
  );
});
