import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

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

async function activate(page: Page, target: Locator) {
  await target.focus();
  await page.keyboard.press("Enter");
}

async function undersizedTargets(page: Page) {
  return page
    .locator(
      'main :is(button, a[href], input:not([type="hidden"]), select, textarea, summary), nav[aria-label="Main navigation"] a[href]',
    )
    .evaluateAll((elements) =>
      elements.flatMap((element) => {
        const control = element as HTMLElement;
        const style = getComputedStyle(control);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          control.closest("[hidden]") ||
          (control instanceof HTMLButtonElement && control.disabled) ||
          (control instanceof HTMLInputElement && control.disabled)
        )
          return [];
        const measured =
          control instanceof HTMLInputElement &&
          (control.type === "checkbox" || control.type === "radio")
            ? (control.closest("label") ?? control)
            : control;
        const { width, height } = measured.getBoundingClientRect();
        if (width >= 44 && height >= 44) return [];
        const name =
          control.getAttribute("aria-label") ??
          control.textContent?.trim().replace(/\s+/g, " ").slice(0, 60) ??
          control.tagName.toLowerCase();
        return [
          `${control.tagName.toLowerCase()} "${name}" ${width}×${height}`,
        ];
      }),
    );
}

test("low-stimulation and reduced-motion layouts remain usable with large text", async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "24px";
  });

  const widths = isMobile ? [320, 390] : [1280];
  for (const width of widths) {
    await page.setViewportSize({ width, height: isMobile ? 740 : 900 });
    await activate(
      page,
      page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "You", exact: true }),
    );
    const preference = page.getByRole("switch", {
      name: /Low-stimulation view/,
    });
    await preference.focus();
    if (!(await preference.isChecked())) await page.keyboard.press("Space");
    await expect(page.locator(".local-demo-shell")).toHaveClass(
      /is-low-stimulation/,
    );
    await expect(preference).toBeFocused();
    expect(
      await preference.evaluate(
        (element) => getComputedStyle(element).outlineStyle,
      ),
    ).toBe("solid");
    const targetSize = await preference.locator("..").boundingBox();
    expect(targetSize?.height ?? 0).toBeGreaterThanOrEqual(44);

    await activate(
      page,
      page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name: "Today", exact: true }),
    );
    await expect(
      page.getByRole("heading", { name: "Your life today" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          matchMedia("(prefers-reduced-motion: reduce)").matches &&
          document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  }
});

test("keyboard-only planning reaches capture, recovery, routines, reminders and Luna", async ({
  page,
}) => {
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await activate(page, navigation.getByRole("link", { name: "Add" }));
  const title = page.getByLabel("What do you want to remember?");
  await title.focus();
  await page.keyboard.insertText("Keyboard Inbox item");
  await activate(
    page,
    page.getByRole("button", { name: "Save to personal Inbox" }),
  );
  await expect(page.getByRole("status")).toContainText("private Inbox");
  await activate(page, navigation.getByRole("link", { name: "Today" }));
  await expect(
    page
      .getByRole("region", { name: "Inbox" })
      .getByRole("article", { name: "Keyboard Inbox item" }),
  ).toBeVisible();

  await activate(page, navigation.getByRole("link", { name: "Add" }));
  await title.focus();
  await page.keyboard.insertText("Keyboard overdue item");
  await page.getByLabel(/When/).fill("2026-09-25");
  await page.getByLabel("Shared Home task").focus();
  await page.keyboard.press("Space");
  await activate(
    page,
    page.getByRole("button", { name: "Save shared Home task" }),
  );
  await activate(page, navigation.getByRole("link", { name: "Today" }));
  const recovery = page.getByRole("region", { name: "Reset overdue items" });
  await activate(page, recovery.getByRole("button", { name: "Keep today" }));
  await expect(recovery).toBeHidden();

  const routines = page.getByRole("region", { name: "Routines" });
  await activate(page, routines.getByText("Create a daily routine"));
  await routines.getByLabel("Routine name").fill("Keyboard routine");
  await routines.getByLabel(/Ordered steps/).fill("Keys\nWater");
  await activate(
    page,
    routines.getByRole("button", { name: "Create routine" }),
  );
  await activate(
    page,
    routines
      .getByRole("article", { name: "Keyboard routine" })
      .getByRole("button", { name: "Complete step" })
      .first(),
  );

  const reminders = page.getByRole("region", { name: "In-app reminders" });
  await reminders.getByLabel("Item").selectOption("demo-physical");
  await expect(reminders.getByLabel("Item")).toContainText(
    "Private Health reminder",
  );
  await expect(reminders.getByLabel("Item")).not.toContainText(
    "Annual physical",
  );
  await activate(
    page,
    reminders.getByRole("button", { name: /Remind me now/ }),
  );
  const reminder = reminders.getByRole("article", { name: "In-app reminder" });
  await expect(reminder).toContainText("Private Health reminder");
  await expect(reminder).not.toContainText("Annual physical");
  expect(page.url()).not.toContain("Annual%20physical");
  await activate(
    page,
    reminder.getByRole("button", { name: "Snooze 10 minutes" }),
  );
  await activate(page, reminder.getByRole("button", { name: "Clear" }));

  await activate(page, navigation.getByRole("link", { name: "Ask Luna" }));
  await activate(
    page,
    page.locator('summary[aria-label="Plan with Luna local planner"]'),
  );
  await page.getByLabel("Capture title").fill("Keyboard Luna item");
  await activate(
    page,
    page.getByRole("button", { name: "Draft personal Inbox capture" }),
  );
  const review = page.getByRole("region", { name: "Luna action review" });
  await review.getByLabel("I reviewed this exact local action").focus();
  await page.keyboard.press("Space");
  await activate(page, review.getByRole("button", { name: "Apply locally" }));
  await expect(page.getByRole("status")).toContainText(
    "Applied to this local demo session",
  );
});

test("the loaded fictional session remains usable after the browser goes offline", async ({
  context,
  page,
}) => {
  await expect(
    page.getByRole("heading", { name: "Your life today" }),
  ).toBeVisible();
  await context.setOffline(true);
  try {
    const navigation = page.getByRole("navigation", {
      name: "Main navigation",
    });
    await activate(page, navigation.getByRole("link", { name: "Add" }));
    await page
      .getByLabel("What do you want to remember?")
      .fill("Available while offline");
    await activate(
      page,
      page.getByRole("button", { name: "Save to personal Inbox" }),
    );
    await activate(page, navigation.getByRole("link", { name: "Today" }));
    await expect(
      page
        .getByRole("region", { name: "Inbox" })
        .getByRole("article", { name: "Available while offline" }),
    ).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test("core pages have no automated critical accessibility violations", async ({
  page,
}) => {
  for (const path of ["/", "/local/add", "/local/settings", "/local/ai"]) {
    await page.goto(path);
    await expect(page.getByRole("main")).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const critical = results.violations.filter(
      (violation) => violation.impact === "critical",
    );
    expect(
      critical,
      `${path}: ${critical
        .map(
          (violation) =>
            `${violation.id} (${violation.nodes.map((node) => node.target.join(" ")).join(", ")})`,
        )
        .join("; ")}`,
    ).toEqual([]);
  }
});

test("system appearance, tab order, and core touch targets are explicit", async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await activate(page, navigation.getByRole("link", { name: "Add" }));
  const title = page.getByLabel("What do you want to remember?");
  await title.fill("Keyboard order audit");
  if (!isMobile) {
    await title.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByLabel(/When/)).toBeFocused();
    const personalInbox = page.getByLabel("Personal Inbox · Only you");
    for (
      let index = 0;
      index < 4 &&
      !(await personalInbox.evaluate(
        (element) => element === document.activeElement,
      ));
      index += 1
    ) {
      await page.keyboard.press("Tab");
    }
    await expect(personalInbox).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByLabel("Shared Home task")).toBeFocused();
  } else {
    await page.getByLabel("Shared Home task").check();
  }

  expect(await undersizedTargets(page)).toEqual([]);
  await activate(page, navigation.getByRole("link", { name: "Today" }));
  expect(await undersizedTargets(page)).toEqual([]);
  await activate(
    page,
    navigation.getByRole("link", { name: "You", exact: true }),
  );
  expect(await undersizedTargets(page)).toEqual([]);
});
