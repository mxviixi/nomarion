#!/usr/bin/env node
import assert from "node:assert/strict";
import { chromium, expect, webkit } from "@playwright/test";
import { recoverInterruptedRuns } from "./smoke-cleanup.mjs";
import {
  projectRequest,
  readAccessToken,
  readServerEnv,
  readState,
  runSql,
} from "./infra-common.mjs";
import {
  allowedRequest,
  api,
  projectRef,
  withQaHousehold,
} from "./live-smoke.mjs";

const recurring = "/apps/finance/recurring";
const button = (scope, name) =>
  scope.getByRole("button", { name, exact: true });
const link = (scope, name) => scope.getByRole("link", { name, exact: true });
let stage = "configuration";
let interrupted = false;

async function verifyFinance(page, user, household, mobile) {
  const empty = page.getByText("Add a transaction to start your schedule.");
  await empty.waitFor();
  await expect(page.locator("button.rec-row")).toHaveCount(0);
  await expect(page.locator(".rec-summary strong")).toHaveText([
    "$0.00",
    "$0.00",
    "$0.00",
  ]);
  await expect(page.getByText(/Sample data/)).toHaveCount(0);
  for (const name of ["Mine", "Household"]) {
    const toggle = button(
      page.getByRole("group", { name: "Schedule scope" }),
      name,
    );
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await empty.waitFor();
  }
  await page.locator(".rec-compare summary").click();
  await expect(page.locator(".rec-compare")).toContainText(
    "0 of 2 profiles saved",
  );
  if (mobile) await page.locator(".rec-expand").click();
  const month = page.locator(".rec-calendar h2");
  const initial = await month.innerText();
  await button(page, "Next month").click();
  await expect(month).not.toHaveText(initial);
  await button(page, "Previous month").click();
  await expect(month).toHaveText(initial);

  stage = "interval options and cancellation";
  await button(page, "Add transaction").click();
  const dialog = page.getByRole("dialog", { name: "Add transaction" });
  const repeats = dialog.getByLabel("Repeats");
  for (const option of [
    "Daily",
    "Weekly",
    "Every 2 weeks",
    "Twice monthly",
    "Monthly",
    "Quarterly",
    "Every 6 months",
    "Yearly",
    "Custom",
  ]) {
    await repeats.selectOption({ label: option });
    assert((await repeats.inputValue()) === option);
  }
  await dialog.locator('select[name="unit"]').selectOption("weeks");
  if (mobile) await button(dialog, "Cancel").click();
  else await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });

  stage = "empty schedule refresh and reload";
  for (const action of [
    () => button(page, "Refresh").click(),
    () => page.reload(),
  ]) {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url() === api + "/rest/v1/rpc/recurring_finance_snapshot" &&
          r.request().method() === "POST",
      ),
      action(),
    ]);
    assert(response.ok());
    const snapshot = await response.json();
    assert(snapshot.viewerId === user.id && snapshot.householdId === household);
    assert(snapshot.items.length === 0 && snapshot.members.length === 2);
    await empty.waitFor();
  }
}

async function verifyUser({ admin, member, household }, mobile) {
  const origin = mobile ? "https://www.nomarion.com" : "https://nomarion.com";
  const user = mobile ? member : admin;
  const engine = mobile ? webkit : chromium;
  const browser = await engine.launch({
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  try {
    const context = await browser.newContext({
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1280, height: 900 },
      colorScheme: mobile ? "dark" : "light",
      isMobile: mobile,
      hasTouch: mobile,
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const failures = new Set();
    page.on("pageerror", () => failures.add("page exception"));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const text = message.text();
      if (
        text.includes("static.cloudflareinsights.com/beacon.min.js") &&
        /content security policy|violates.+script-src/i.test(text)
      )
        return;
      const kind = /content security policy/i.test(text)
        ? "CSP"
        : /failed to load resource/i.test(text)
          ? "resource load"
          : /access control|cors/i.test(text)
            ? "cross-origin request"
            : /cancelled|aborted/i.test(text)
              ? "cancelled request"
              : "console error";
      failures.add(`${kind} during ${stage}`);
    });
    page.on("response", (response) => {
      if (response.status() >= 400) {
        const url = new URL(response.url());
        const source = [
          "/api/ai/entitlements",
          "/api/ai/action-preference",
        ].includes(url.pathname)
          ? url.pathname
          : url.origin === api
            ? "backend"
            : "web";
        failures.add(`${source} HTTP ${response.status()}`);
      }
    });
    await context.route("**/*", (route) => {
      if (!interrupted && allowedRequest(route.request(), origin, household))
        return route.continue();
      failures.add("blocked request");
      return route.abort();
    });
    const start = origin + (mobile ? recurring : "/apps/finance");
    stage = "protected route and sign-in";
    await page.goto(start);
    await button(page, "Sign in").waitFor();
    assert(page.url() === origin + "/auth");
    await page.getByLabel("Email address").fill(user.email);
    await page.getByLabel("Password", { exact: true }).fill(user.password);
    await button(page, "Sign in").click();
    await page.waitForURL(start);
    if (!mobile) {
      stage = "desktop app navigation";
      for (const [group, names] of [
        ["Personal spaces", ["Fitness", "Health"]],
        ["Household spaces", ["Finance", "Home", "Notes", "Travel"]],
      ]) {
        const nav = page.getByRole("navigation", { name: group });
        for (const name of names) await link(nav, name).waitFor();
      }
      await page.getByRole("link", { name: /Recurring transactions/ }).click();
    }
    stage = "empty recurring schedule";
    await verifyFinance(page, user, household, mobile);

    stage = "household permissions and roster";
    const menu = page.locator(
      mobile ? ".mobile-more-dialog" : ".life-sidebar-footer",
    );
    if (mobile) {
      await button(page, "You").click();
      await expect(menu.getByLabel("Switch household")).toHaveValue(household);
      await expect(link(menu, "Household settings")).toHaveCount(0);
    } else {
      await link(menu, "Manage household").click();
      await page
        .getByRole("heading", { name: "Members", exact: true })
        .waitFor();
      const roster = page.locator(".member-list");
      for (const person of [admin, member])
        await expect(roster).toContainText(person.name);
    }
    stage = "account access";
    // The heading renders while account preferences are still loading. Let
    // those authenticated requests finish before revoking the session.
    const settings = await Promise.all([
      page.waitForResponse((r) => r.url() === origin + "/api/ai/entitlements"),
      page.waitForResponse((r) =>
        r.url().startsWith(origin + "/api/ai/action-preference?"),
      ),
      menu
        .getByRole("link", { name: /Settings & account|Account & settings/ })
        .click(),
    ]);
    for (const response of settings.slice(0, 2)) {
      if (!response.ok())
        stage = `account settings (${[...failures].join(", ")})`;
      assert(response.ok());
      await response.finished();
    }
    await page.getByRole("heading", { name: "Account & households" }).waitFor();
    await link(page, "Change password").waitFor();
    stage = "sign-out and route protection";
    if (mobile) await button(page, "You").click();
    const [logout] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().startsWith(api + "/auth/v1/logout") &&
          r.request().method() === "POST",
      ),
      button(menu, "Sign out").click(),
    ]);
    assert(logout.ok());
    await button(page, "Sign in").waitFor();
    await page.goto(origin + recurring);
    await button(page, "Sign in").waitFor();
    assert(page.url() === origin + "/auth");
    stage = `${engine.name()} browser and network checks (${[...failures].join(", ")})`;
    assert(!failures.size);
    console.log(
      mobile ? "Mobile member passed." : "Desktop administrator passed.",
    );
  } finally {
    await browser.close();
  }
}

async function main() {
  const state = readState(),
    server = readServerEnv(),
    token = readAccessToken();
  assert(state.project_ref === projectRef && state.project_name === "nomarion");
  assert(
    server.SUPABASE_PROJECT_REF === projectRef &&
      server.SUPABASE_URL === api &&
      server.SUPABASE_SERVICE_ROLE_KEY,
  );
  const stop = () => {
    interrupted = true;
    process.exitCode = 1;
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.on(signal, stop);
  const sql = (query) => runSql(token, projectRef, query);
  stage = "interrupted smoke run recovery";
  const { removed, skipped } = await recoverInterruptedRuns(sql);
  console.log(
    `Interrupted QA runs removed: ${removed}. Left for review: ${skipped}.`,
  );
  assert(!interrupted);
  stage = "temporary QA household setup";
  await withQaHousehold(
    {
      sql,
      createUser: (body) => {
        assert(!interrupted);
        return projectRequest(
          api,
          server.SUPABASE_SERVICE_ROLE_KEY,
          "POST",
          "/auth/v1/admin/users",
          body,
        );
      },
    },
    async (fixture) => {
      for (const mobile of [false, true]) {
        assert(!interrupted);
        stage = "browser launch";
        await verifyUser(fixture, mobile);
      }
    },
  );
  assert(!interrupted);
  console.log(
    "Production smoke passed. No transactions submitted. Temporary accounts, sessions and households removed.",
  );
}

if (process.argv.length !== 3 || process.argv[2] !== "--live") {
  console.error(
    "For an authorized production smoke run, use node tools/verify-live.mjs --live.",
  );
  process.exitCode = 1;
} else {
  try {
    await main();
  } catch (error) {
    // Provider and Playwright errors may include credentials or page content.
    console.error(
      error.message?.startsWith("Could not verify isolated QA cleanup.")
        ? error.message
        : `Production smoke failed during ${stage}. No further checks will run.`,
    );
    process.exitCode = 1;
  }
}
