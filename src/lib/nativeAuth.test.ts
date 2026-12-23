import { afterEach, expect, it, vi } from "vitest";
import { handleNativeAppUrl } from "./nativeAuth";

afterEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

function authClient(error: Error | null = null) {
  return {
    auth: {
      exchangeCodeForSession: vi.fn().mockResolvedValue({ error }),
      setSession: vi.fn().mockResolvedValue({ error }),
    },
  };
}

it("accepts only canonical invitation links", async () => {
  const client = authClient();
  expect(
    await handleNativeAppUrl(
      "https://example.com/invite/private-token",
      client as never,
    ),
  ).toBe(false);
  expect(window.location.pathname).toBe("/");

  expect(
    await handleNativeAppUrl(
      "https://nomarion.com/invite/private-token",
      client as never,
    ),
  ).toBe(true);
  expect(window.location.pathname).toBe("/invite/private-token");
  expect(sessionStorage.getItem("nomarion-return-to")).toBe(
    "/invite/private-token",
  );
});

it("exchanges a recovery PKCE code and removes callback parameters", async () => {
  const client = authClient();
  expect(
    await handleNativeAppUrl(
      "https://nomarion.com/auth/update-password?code=private-code&type=recovery",
      client as never,
    ),
  ).toBe(true);
  expect(client.auth.exchangeCodeForSession).toHaveBeenCalledWith(
    "private-code",
  );
  expect(window.location.pathname).toBe("/auth/update-password");
  expect(window.location.search).toBe("");
  expect(window.location.hash).toBe("");
});

it("turns expired callbacks into a generic sign-in recovery", async () => {
  const client = authClient(new Error("provider detail"));
  expect(
    await handleNativeAppUrl(
      "https://nomarion.com/auth/callback?code=expired",
      client as never,
    ),
  ).toBe(true);
  expect(window.location.pathname).toBe("/auth");
  expect(sessionStorage.getItem("nomarion-auth-message")).toBe(
    "That sign-in link is invalid or has expired. Request a new one.",
  );
});
