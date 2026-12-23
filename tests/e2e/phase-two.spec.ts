import { expect, test, type Locator, type Page } from "@playwright/test";

test.beforeEach(async ({ context, page }) => {
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin !== "http://127.0.0.1:5197" ||
      url.pathname.startsWith("/api/")
    ) {
      await route.abort("blockedbyclient");
      throw new Error(`Phase Two attempted external traffic: ${url.href}`);
    }
    await route.continue();
  });
  await page.clock.setFixedTime(new Date("2026-09-27T18:00:00Z"));
  await page.goto("/");
});

async function activate(page: Page, locator: Locator) {
  await locator.focus();
  await page.keyboard.press("Enter");
}

async function openAdd(page: Page) {
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Add", exact: true })
    .click();
}

test("1. Inbox capture clarifies date, appears on Today, and completes once", async ({
  page,
}) => {
  await openAdd(page);
  await page
    .getByLabel("What do you want to remember?")
    .fill("Inbox source mutation");
  await page.getByRole("button", { name: "Save to personal Inbox" }).click();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const inbox = page.getByRole("region", { name: "Inbox" });
  await inbox.getByText("Schedule", { exact: true }).click();
  await inbox.getByLabel("Date").fill("2026-09-27");
  await inbox.getByRole("button", { name: "Save date" }).click();
  const item = page.getByRole("link", { name: /Inbox source mutation/ });
  await expect(item).toBeVisible();
  await item.locator("..").getByRole("button", { name: "Complete" }).click();
  await expect(item).toBeHidden();
  await expect(page.getByLabel("Item")).not.toContainText(
    "Inbox source mutation",
  );
});

test("2. Add creates a shared recurring Home task and uncertain retry makes one successor", async ({
  page,
}) => {
  await openAdd(page);
  await page
    .getByLabel("What do you want to remember?")
    .fill("Daily kitchen reset");
  await page.getByLabel(/When/).fill("2026-09-27");
  await page.getByLabel("Shared Home task").check();
  await page.getByLabel("Repeat daily after completion").check();
  await page.getByRole("button", { name: "Save shared Home task" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Saved as a task shared with Maple household",
  );
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Daily kitchen reset/ }),
  ).toHaveCount(1);

  await page.getByRole("link", { name: "You", exact: true }).click();
  await page.getByText("Local resilience review").click();
  await page.getByRole("button", { name: "Fail next Home save once" }).click();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await page.getByRole("link", { name: /Daily kitchen reset/ }).click();
  await page.getByRole("button", { name: "Complete", exact: true }).click();
  await page.getByRole("button", { name: "Confirm completion" }).click();
  await expect(page.getByRole("alert")).toContainText("response was lost");
  await page.getByRole("button", { name: "Retry confirm completion" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Saved for this demo session",
  );
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const successor = page.getByRole("link", { name: /Daily kitchen reset/ });
  await expect(successor).toHaveCount(1);
  await expect(successor).toContainText("Due tomorrow");
});

test("3. one failed source leaves the remaining agenda visible and partial", async ({
  page,
}) => {
  await page.getByRole("link", { name: "You", exact: true }).click();
  await page.getByText("Local resilience review").click();
  await page
    .getByRole("button", { name: "Omit Travel from Today once" })
    .click();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const partial = page.getByRole("status").filter({
    hasText: "Some spaces are not included",
  });
  await expect(partial).toContainText("Travel could not be included right now");
  await expect(
    page.getByRole("link", { name: /Strength workout/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Annual physical/ }),
  ).toBeVisible();
  await expect(page.getByText("You’re all caught up for today.")).toHaveCount(
    0,
  );
});

test("4. mixed recovery shows partial failure and resumes only failed work", async ({
  page,
}) => {
  await openAdd(page);
  await page
    .getByLabel("What do you want to remember?")
    .fill("Mixed Inbox work");
  await page.getByLabel(/When/).fill("2026-09-25");
  await page.getByRole("button", { name: "Save to personal Inbox" }).click();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const routines = page.getByRole("region", { name: "Routines" });
  await routines.getByText("Create a daily routine").click();
  await routines.getByLabel("Routine name").fill("Mixed reset routine");
  await routines.getByLabel(/Ordered steps/).fill("Pause\nChoose");
  await routines.getByRole("button", { name: "Create routine" }).click();
  const mixed = page.getByRole("region", { name: "Mixed-source reset plan" });
  await mixed.getByLabel(/Simulate one Home failure/).check();
  await mixed.getByRole("button", { name: "Run mixed reset plan" }).click();
  await expect(mixed.getByRole("status")).toContainText(
    "Some steps need another try",
  );
  await expect(mixed.getByRole("status")).toContainText("failed · 1 attempt");
  await expect(mixed.getByRole("status")).toContainText(
    "confirmed · 1 attempt",
  );
  await expect(mixed.getByRole("status")).toContainText(
    "unsupported · 1 attempt",
  );
  await mixed.getByRole("button", { name: "Retry failed steps" }).click();
  await expect(mixed.getByRole("status")).toContainText("Reset plan finished");
  await expect(mixed.getByRole("status")).toContainText(
    "confirmed · 2 attempts",
  );
  await expect(mixed.getByRole("status")).toContainText(
    "confirmed · 1 attempt",
  );
});

test("5. completed routine survives page reload with one daily run", async ({
  page,
}) => {
  const routines = page.getByRole("region", { name: "Routines" });
  await routines.getByText("Create a daily routine").click();
  await routines.getByLabel("Routine name").fill("One daily run");
  await routines.getByLabel(/Ordered steps/).fill("First\nSecond");
  await routines.getByRole("button", { name: "Create routine" }).click();
  const run = routines.getByRole("article", { name: "One daily run" });
  await run.getByRole("button", { name: "Complete whole run" }).click();
  await expect(run).toContainText("Complete today");
  await page.reload();
  await expect(
    page.getByRole("article", { name: "One daily run" }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("article", { name: "One daily run" }),
  ).toContainText("Complete today");
  await expect(routines.getByText("Run history")).toBeVisible();
  await expect(routines.getByText("1 saved local run")).toBeVisible();
  await routines.getByText("Edit or archive One daily run").click();
  await routines.getByLabel("Template name").fill("Edited daily run");
  await routines.getByRole("button", { name: "Save template edit" }).click();
  await expect(run).toContainText("One daily run");
  await routines.getByRole("button", { name: "Archive template" }).click();
  await expect(run).toBeVisible();
});

test("6. reminders schedule, reschedule, snooze, cancel, and invalidate", async ({
  page,
}) => {
  await openAdd(page);
  await page
    .getByLabel("What do you want to remember?")
    .fill("Reminder source");
  await page.getByLabel(/When/).fill("2026-09-27");
  await page.getByRole("button", { name: "Save to personal Inbox" }).click();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  const reminders = page.getByRole("region", { name: "In-app reminders" });
  await reminders.getByLabel("Item").selectOption({ label: "Reminder source" });
  await reminders
    .getByRole("button", { name: "Schedule future reminder" })
    .click();
  let reminder = reminders.getByRole("article", { name: "In-app reminder" });
  await reminder.getByText("Edit time").click();
  await reminder.getByLabel("New reminder time").fill("2026-09-27T16:30");
  await reminder.getByRole("button", { name: "Reschedule reminder" }).click();
  await expect(reminder).toContainText("Snoozed in this demo");
  await reminder.getByRole("button", { name: "Snooze 10 minutes" }).click();
  await reminder.getByRole("button", { name: "Clear" }).click();
  await expect(reminder).toBeHidden();

  await reminders.getByRole("button", { name: /Remind me now/ }).click();
  reminder = reminders.getByRole("article", { name: "In-app reminder" });
  const item = page.getByRole("link", { name: /Reminder source/ });
  await item.locator("..").getByRole("button", { name: "Complete" }).click();
  await expect(reminder).toBeHidden();
});

test("7. distinct account and household switches clear prior content while loading", async ({
  page,
}) => {
  await openAdd(page);
  await page
    .getByLabel("What do you want to remember?")
    .fill("Private old context");
  await page.getByRole("button", { name: "Save to personal Inbox" }).click();
  await page.getByRole("link", { name: "You", exact: true }).click();
  await page.getByText("Local resilience review").click();
  await page
    .getByRole("button", { name: "Switch fictional account while loading" })
    .click();
  await expect(page.getByText(/as Jordan/)).toBeVisible();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByText("Gathering your update…")).toBeVisible();
  await expect(page.getByText("Private old context")).toHaveCount(0);
  await expect(page.getByText("Gathering your update…")).toBeHidden();

  await openAdd(page);
  await page
    .getByLabel("What do you want to remember?")
    .fill("New account private item");
  await page.getByRole("button", { name: "Save to personal Inbox" }).click();
  await page.getByRole("link", { name: "You", exact: true }).click();
  await page.getByText("Local resilience review").click();
  await page
    .getByRole("button", { name: "Switch fictional household while loading" })
    .click();
  await expect(page.getByText("Cedar household")).toBeVisible();
  await page.getByRole("link", { name: "Today", exact: true }).click();
  await expect(page.getByText("Gathering your update…")).toBeVisible();
  await expect(page.getByText("New account private item")).toHaveCount(0);
  await expect(page.getByText("Gathering your update…")).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Your life today" }),
  ).toBeVisible();
});

test("8. Luna proposals can be edited, rejected, reviewed, and applied locally", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Ask Luna" }).click();
  await page.getByText("Plan with Luna").click();
  await page.getByLabel("Capture title").fill("Initial proposal");
  await page
    .getByRole("button", { name: "Draft personal Inbox capture" })
    .click();
  let review = page.getByRole("region", { name: "Luna action review" });
  await page.getByLabel("Capture title").fill("Edited proposal");
  await review.getByRole("button", { name: "Save edited proposal" }).click();
  await expect(review).toContainText("Edited proposal");
  await review.getByRole("button", { name: "Reject proposal" }).click();
  await expect(review).toBeHidden();
  await expect(page.getByRole("status")).toContainText("Nothing changed");

  await page
    .getByRole("button", { name: "Draft personal Inbox capture" })
    .click();
  review = page.getByRole("region", { name: "Luna action review" });
  await review.getByLabel("I reviewed this exact local action").check();
  await review.getByRole("button", { name: "Apply locally" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Applied to this local demo",
  );
});

test("9. critical capture and recovery loop remains keyboard-operable in every layout/theme", async ({
  page,
  isMobile,
}, testInfo) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1280, height: 740 });
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme",
    testInfo.project.use.colorScheme!,
  );
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await activate(page, navigation.getByRole("link", { name: "Add" }));
  await page.getByLabel("What do you want to remember?").focus();
  await page.keyboard.insertText("Keyboard phase two item");
  await activate(
    page,
    page.getByRole("button", { name: "Save to personal Inbox" }),
  );
  await activate(page, navigation.getByRole("link", { name: "Today" }));
  await expect(
    page.getByRole("article", { name: "Keyboard phase two item" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
});
