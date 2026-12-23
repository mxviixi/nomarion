import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("never creates a backend client in the local demo, even with configured credentials", async () => {
  vi.stubEnv("MODE", "ios-demo");
  vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "fictional-public-key");
  vi.resetModules();
  const { supabase, isConfigured } = await import("./supabase");
  expect(isConfigured).toBe(false);
  expect(supabase).toBeNull();
});
