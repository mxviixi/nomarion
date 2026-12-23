import type { SupabaseClient } from "@supabase/supabase-js";
import { CANONICAL_APP_ORIGIN } from "./platform";
import { isConnectedNativeBuild, nativeRuntime } from "./nativeRuntime";

const allowedAuthPaths = new Set(["/auth/callback", "/auth/update-password"]);

function navigate(path: string) {
  window.history.replaceState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export async function handleNativeAppUrl(
  rawUrl: string,
  client: Pick<SupabaseClient, "auth">,
) {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.origin !== CANONICAL_APP_ORIGIN) return false;

  const invitation = url.pathname.match(/^\/invite\/([^/]+)$/);
  if (invitation) {
    const path = url.pathname;
    sessionStorage.setItem("nomarion-return-to", path);
    navigate(path);
    return true;
  }
  if (!allowedAuthPaths.has(url.pathname)) return false;

  const code = url.searchParams.get("code");
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ""));
  const accessToken = fragment.get("access_token");
  const refreshToken = fragment.get("refresh_token");
  const callbackType = url.searchParams.get("type") ?? fragment.get("type");
  const result = code
    ? await client.auth.exchangeCodeForSession(code)
    : accessToken && refreshToken
      ? await client.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        })
      : { error: new Error("The sign-in link is incomplete.") };

  if (result.error) {
    sessionStorage.setItem(
      "nomarion-auth-message",
      "That sign-in link is invalid or has expired. Request a new one.",
    );
    navigate("/auth");
    return true;
  }
  navigate(
    callbackType === "recovery" || url.pathname === "/auth/update-password"
      ? "/auth/update-password"
      : sessionStorage.getItem("nomarion-return-to") ?? "/",
  );
  return true;
}

async function refreshIfNeeded(client: SupabaseClient) {
  client.auth.startAutoRefresh();
  const { data } = await client.auth.getSession();
  const expiresAt = data.session?.expires_at;
  if (expiresAt && expiresAt * 1000 - Date.now() < 60_000) {
    await client.auth.refreshSession();
  }
}

export function installNativeAuthBridge(client: SupabaseClient) {
  if (!isConnectedNativeBuild) return () => {};
  let disposed = false;
  const handles: Array<Promise<{ remove: () => Promise<void> }>> = [];
  void refreshIfNeeded(client);
  handles.push(
    nativeRuntime.addListener("appStateChange", ({ isActive }) => {
      if (disposed) return;
      if (isActive) void refreshIfNeeded(client);
      else client.auth.stopAutoRefresh();
    }),
    nativeRuntime.addListener("appUrlOpen", ({ url }) => {
      if (!disposed) void handleNativeAppUrl(url, client);
    }),
  );
  void nativeRuntime.getLaunchUrl().then(({ url }) => {
    if (!disposed && url) void handleNativeAppUrl(url, client);
  });
  return () => {
    disposed = true;
    client.auth.stopAutoRefresh();
    for (const handle of handles) void handle.then((item) => item.remove());
  };
}
