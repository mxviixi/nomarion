import { Capacitor } from "@capacitor/core";

/** Public link origins must never inherit capacitor://localhost on iOS. */
export const CANONICAL_APP_ORIGIN = "https://nomarion.com";

function localPath(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//") || /[\\\s]/.test(path)) {
    throw new Error("An application-relative path is required.");
  }
  return path;
}

export function publicAppUrl(path: string): string {
  const origin =
    Capacitor.getPlatform() === "web"
      ? window.location.origin
      : CANONICAL_APP_ORIGIN;
  return new URL(localPath(path), origin).href;
}

export function apiUrl(path: string): string {
  if (import.meta.env.MODE === "ios-demo") {
    throw new Error("The local demo cannot access the connected API.");
  }
  const relative = `/api${localPath(path)}`;
  return Capacitor.getPlatform() === "web"
    ? relative
    : `${CANONICAL_APP_ORIGIN}${relative}`;
}
