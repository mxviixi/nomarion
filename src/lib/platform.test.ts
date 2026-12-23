import { afterEach, expect, it, vi } from "vitest";
import { apiUrl, publicAppUrl } from "./platform";

const runtime = vi.hoisted(() => ({ platform: "web" }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => runtime.platform },
}));
afterEach(() => {
  runtime.platform = "web";
  vi.unstubAllEnvs();
});

it("preserves web same-origin API calls and web preview links", () => {
  expect(apiUrl("/conversations")).toBe("/api/conversations");
  expect(publicAppUrl("/invite/fictional-token")).toBe(
    `${location.origin}/invite/fictional-token`,
  );
});

it("uses canonical HTTPS invitation, recovery and API URLs on native", () => {
  runtime.platform = "ios";
  expect(publicAppUrl("/invite/fictional-token")).toBe(
    "https://nomarion.com/invite/fictional-token",
  );
  expect(publicAppUrl("/auth/update-password")).toBe(
    "https://nomarion.com/auth/update-password",
  );
  expect(apiUrl("/conversations?page=2")).toBe(
    "https://nomarion.com/api/conversations?page=2",
  );
});

it("does not let the isolated demo address the connected API", () => {
  vi.stubEnv("MODE", "ios-demo");
  expect(() => apiUrl("/conversations")).toThrow("local demo");
});

it("rejects absolute URLs and origin-changing paths", () => {
  for (const path of [
    "https://example.com",
    "//example.com",
    "/\\example.com",
    "/\n/example.com",
  ]) {
    expect(() => publicAppUrl(path)).toThrow();
    expect(() => apiUrl(path)).toThrow();
  }
});
