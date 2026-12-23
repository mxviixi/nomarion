import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 30_000,
  outputDir: ".agent-team/web-results",
  reporter: [
    ["list"],
    ["html", { outputFolder: ".agent-team/web-report", open: "never" }],
  ],
  use: {
    baseURL: "http://127.0.0.1:5197",
    timezoneId: "America/Chicago",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    ...(["light", "dark"] as const).flatMap((colorScheme) => [
      {
        name: `desktop-${colorScheme}`,
        // Full Chromium provides the speech capability binder absent from headless-shell.
        use: { ...devices["Desktop Chrome"], channel: "chromium", colorScheme },
      },
      {
        name: `mobile-${colorScheme}`,
        use: { ...devices["iPhone 13"], colorScheme },
      },
    ]),
  ],
  webServer: {
    command: "npm run dev:ios-demo -- --port 5197 --strictPort",
    url: "http://127.0.0.1:5197",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
