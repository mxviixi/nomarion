import { expect, test } from "@playwright/test";

// Every test receives a fresh browser context; reload resets in-memory fixtures.
// Deny external traffic so a future regression cannot send fixture data remotely.
test.beforeEach(async ({ context, page }) => {
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== "http://127.0.0.1:5197" ||
      url.pathname.startsWith("/api/")
    ) {
      await route.abort("blockedbyclient");
      throw new Error(
        `Demo attempted non-fixture traffic: ${url.origin}${url.pathname}`,
      );
    }
    await route.continue();
  });
  await page.clock.setFixedTime(new Date("2026-09-27T18:00:00Z"));
  await page.goto("/");
});

test("new member can navigate with the keyboard and explore every available space", async ({
  page,
}, testInfo) => {
  await expect(
    page.getByRole("heading", { name: "Your life today" }),
  ).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme",
    testInfo.project.use.colorScheme!,
  );
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  const life = navigation.getByRole("link", { name: "Life", exact: true });
  await life.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/local\/life$/);
  for (const [name, path] of [
    ["Home", "home"],
    ["Notes", "notes"],
    ["Fitness", "fitness"],
    ["Health", "health"],
    ["Finance", "finance"],
  ]) {
    await page
      .getByRole("link", { name: new RegExp(name) })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/local/${path}`));
    await expect(
      navigation.getByRole("link", { name: "Ask Luna" }),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Record unavailable");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await life.click();
  }
});

test("organizer completes a Home task and saves a note across navigation", async ({
  page,
}) => {
  await page.locator('a[href^="/local/home/maintenance/"]').first().click();
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await page.getByRole("button", { name: "Confirm completion" }).click();
  await expect(
    page.getByText("Saved for this demo session.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Life", exact: true }).click();
  await page.getByRole("link", { name: /Notes/ }).click();
  await page.getByRole("link", { name: "New note" }).click();
  await page
    .getByLabel("New note content")
    .fill("Fictional daily review: bring snacks to the park.");
  await page.getByRole("button", { name: "Save now" }).click();
  await expect
    .poll(async () =>
      page
        .getByLabel("Paragraph", { exact: true })
        .evaluate((element) =>
          element instanceof HTMLTextAreaElement ||
          element instanceof HTMLInputElement
            ? element.value
            : element.textContent,
        ),
    )
    .toBe("Fictional daily review: bring snacks to the park.");
  const noteUrl = page.url();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await page.getByRole("link", { name: "Life", exact: true }).click();
  await page.getByRole("link", { name: /Notes/ }).click();
  await page
    .locator(`a[href="${new URL(noteUrl).pathname}"]`)
    .first()
    .click();
  await expect
    .poll(async () =>
      page
        .getByLabel("Paragraph", { exact: true })
        .evaluate((element) =>
          element instanceof HTMLTextAreaElement ||
          element instanceof HTMLInputElement
            ? element.value
            : element.textContent,
        ),
    )
    .toBe("Fictional daily review: bring snacks to the park.");
});

test("quick capture returns Inbox and overdue work to Today", async ({
  page,
}) => {
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await navigation.getByRole("link", { name: "Add", exact: true }).click();
  await page
    .getByLabel("What do you want to remember?")
    .fill("Return library book");
  await page.getByRole("button", { name: "Save to personal Inbox" }).click();
  await expect(page.getByRole("status")).toContainText("private Inbox");
  await navigation.getByRole("link", { name: "Today", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Inbox" })
      .getByRole("article", { name: "Return library book" }),
  ).toContainText("Only you");

  await navigation.getByRole("link", { name: "Add", exact: true }).click();
  await page.getByLabel("What do you want to remember?").fill("Send the form");
  await page.getByLabel(/When/).fill("2026-09-26");
  await page.getByLabel("Shared Home task").check();
  await expect(page.getByLabel("Destination review")).toContainText(
    "Everyone in this household can see this task.",
  );
  await page.getByRole("button", { name: "Save shared Home task" }).click();
  await navigation.getByRole("link", { name: "Today", exact: true }).click();
  const recovery = page.getByRole("region", { name: "Reset overdue items" });
  await expect(recovery).toContainText("No guilt, just a next step");
  await recovery.getByRole("button", { name: "Keep today" }).click();
  await expect(recovery).toBeHidden();
  await expect(page.getByRole("link", { name: /Send the form/ })).toContainText(
    "Due today",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});

test("local planning capacity, routines and reminders stay usable and resettable", async ({
  page,
  isMobile,
}) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await navigation.getByRole("link", { name: "You", exact: true }).click();
  await page.getByLabel("Focus items").fill("1");
  await page.getByLabel("Planned minutes").fill("20");
  await page.getByRole("button", { name: "Save capacity" }).click();
  await expect(page.getByRole("status")).toContainText("Daily capacity saved");

  await navigation.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByText("1-item · 20-minute limit")).toBeVisible();
  const routines = page.getByRole("region", { name: "Routines" });
  await routines.getByText("Create a daily routine").click();
  await routines.getByLabel("Routine name").fill("Leaving home");
  await routines.getByLabel(/Ordered steps/).fill("Keys\nWater bottle");
  await routines.getByRole("button", { name: "Create routine" }).click();
  const run = routines.getByRole("article", { name: "Leaving home" });
  await expect(run.getByRole("button", { name: "Complete step" })).toHaveCount(
    2,
  );
  await run.getByRole("button", { name: "Complete step" }).first().click();
  await expect(run).toContainText("Done");

  const reminders = page.getByRole("region", { name: "In-app reminders" });
  await expect(reminders).toContainText("do not send an OS");
  await reminders.getByRole("button", { name: /Remind me now/ }).click();
  const reminder = reminders.getByRole("article", { name: "In-app reminder" });
  await expect(reminder).toContainText("Due now in this demo");
  await reminder.getByRole("button", { name: "Snooze 10 minutes" }).click();
  await expect(reminder).toContainText("Snoozed in this demo");
  await reminder.getByRole("button", { name: "Clear" }).click();
  await expect(reminder).toBeHidden();

  await navigation.getByRole("link", { name: "You", exact: true }).click();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.getByRole("button", { name: "Reset now" }).click();
  await navigation.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByRole("article", { name: "Leaving home" })).toHaveCount(
    0,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});

test("Luna composer sends a fictional reply and remains reachable in a short viewport", async ({
  page,
  isMobile,
}) => {
  await page.getByRole("link", { name: "Ask Luna" }).click();
  if (isMobile) await page.setViewportSize({ width: 390, height: 440 });
  const message = page.getByRole("textbox", { name: "Message Luna" });
  await message.fill("Help me organize my day");
  await expect(
    page.getByRole("button", { name: "Send", exact: true }),
  ).toBeInViewport();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(
    page.getByText(/This is a local interface preview; no model was called/),
  ).toBeVisible();
  await expect(message).toHaveValue("");
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeInViewport();
});

test("reviewed local Luna capture appears on Today across keyboard and theme variants", async ({
  page,
  isMobile,
}, testInfo) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole("link", { name: "Ask Luna" }).click();
  const planner = page.locator(
    'summary[aria-label="Plan with Luna local planner"]',
  );
  await planner.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Review a local planning action" }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme",
    testInfo.project.use.colorScheme!,
  );

  await page.getByLabel("Capture title").fill("Pack for tomorrow");
  await page
    .getByRole("button", { name: "Draft personal Inbox capture" })
    .click();
  const review = page.getByRole("region", { name: "Luna action review" });
  await expect(review).toContainText("DestinationInbox");
  await expect(review).toContainText("Visibilitypersonal");
  await expect(review).toContainText("Revision1");
  await expect(
    review.getByRole("button", { name: "Apply locally" }),
  ).toBeDisabled();
  await review.getByLabel("I reviewed this exact local action").check();
  await review.getByRole("button", { name: "Apply locally" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Applied to this local demo session",
  );

  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Inbox" })
      .getByRole("article", { name: "Pack for tomorrow" }),
  ).toContainText("Only you");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});
